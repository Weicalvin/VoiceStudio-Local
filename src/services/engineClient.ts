import type {
  ConnectionState,
  ConnectionTestResult,
  EndpointCheckDetail,
  EngineSettings,
  InferenceProgress,
  SrtSegment,
  SttLanguage,
  VoiceProfile,
} from '../types/studio';
import { BRIDGE_METHOD_NAMES, buildEndpointUrl } from '../lib/constants';
import { decodeAudioMetadata, synthesizeCadenceWav } from '../lib/audio';
import { base64ToBlob, blobToBase64 } from '../lib/download';
import { generateId } from '../lib/format';

export interface TranscribeRequest {
  audioBlob: Blob;
  fileName: string;
  language: SttLanguage;
  timestamps: boolean;
  durationSec: number;
  settings: EngineSettings;
  onProgress?: (progress: InferenceProgress) => void;
  signal?: AbortSignal;
}

export interface TranscribeResponse {
  segments: SrtSegment[];
  detectedLanguage: SttLanguage;
  durationSec: number;
  engineUsed: 'http' | 'bridge' | 'mock';
  fallbackReason?: string;
}

export interface SynthesizeRequest {
  text: string;
  voice: VoiceProfile;
  referenceAudioBlob?: Blob;
  speed: number;
  pitch: number;
  settings: EngineSettings;
  onProgress?: (progress: InferenceProgress) => void;
  signal?: AbortSignal;
}

export interface SynthesizeResponse {
  audioBlob: Blob;
  mimeType: string;
  durationSec: number;
  peaks: number[];
  engineUsed: 'http' | 'bridge' | 'mock';
  fallbackReason?: string;
}

/**
 * Inspect whether Android WebView injected `window.AndroidBridge`.
 */
export function inspectAndroidBridge(): {
  available: boolean;
  version?: string;
  methods: string[];
} {
  if (typeof window === 'undefined' || !window.AndroidBridge) {
    return { available: false, methods: [] };
  }
  const bridge = window.AndroidBridge;
  const methods = BRIDGE_METHOD_NAMES.filter(
    (name) => typeof (bridge as Record<string, unknown>)[name] === 'function'
  );
  let version: string | undefined;
  try {
    if (typeof bridge.getVersion === 'function') {
      version = String(bridge.getVersion());
    }
  } catch {
    // Ignore bridge version error
  }
  return {
    available: methods.length > 0,
    version,
    methods: [...methods],
  };
}

/**
 * Detect whether probing a plain HTTP loopback address from an HTTPS remote preview
 * would be blocked by browser mixed-content security rules (so we avoid noisy console errors
 * during initial auto-boot on remote HTTPS hosts, while still letting Android WebView / localhost / HTTP run real fetch).
 */
export function isRemoteHttpsToLocalHttp(targetUrl: string): boolean {
  if (typeof window === 'undefined') return false;
  const pageProto = window.location.protocol;
  const pageHost = window.location.hostname;
  const isLocalOrWebView =
    pageProto === 'file:' ||
    pageProto === 'capacitor:' ||
    pageHost === 'localhost' ||
    pageHost === '127.0.0.1' ||
    pageHost === '::1' ||
    pageHost === 'appassets.androidplatform.net' ||
    pageHost.endsWith('.local') ||
    Boolean(window.AndroidBridge);
  if (pageProto === 'https:' && !isLocalOrWebView && targetUrl.startsWith('http://')) {
    return true;
  }
  return false;
}

export function getSttBaseUrl(settings: EngineSettings): { host: string; port: string } {
  if (settings.splitEndpoints) {
    return { host: settings.sttHost, port: settings.sttPort };
  }
  return { host: settings.unifiedHost, port: settings.unifiedPort };
}

export function getTtsBaseUrl(settings: EngineSettings): { host: string; port: string } {
  if (settings.splitEndpoints) {
    return { host: settings.ttsHost, port: settings.ttsPort };
  }
  return { host: settings.unifiedHost, port: settings.unifiedPort };
}

async function probeHttpEndpoint(url: string, timeoutMs: number): Promise<EndpointCheckDetail> {
  const started = performance.now();

  if (isRemoteHttpsToLocalHttp(url)) {
    return {
      url,
      ok: false,
      latencyMs: 0,
      mixedContentBlocked: true,
      message: '目前為遠端 HTTPS 預覽環境，瀏覽器阻擋連線至本機 HTTP（封裝為 Android WebView 或於本機開啟時即可直連 Termux）',
    };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), Math.max(800, timeoutMs));

  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    const latencyMs = Math.round(performance.now() - started);
    if (res.ok) {
      return {
        url,
        ok: true,
        latencyMs,
        statusCode: res.status,
        message: `連線正常（HTTP ${res.status} · ${latencyMs} ms）`,
      };
    }
    return {
      url,
      ok: false,
      latencyMs,
      statusCode: res.status,
      message: `服務回應異常（HTTP ${res.status}）`,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - started);
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      url,
      ok: false,
      latencyMs,
      message: isAbort
        ? `連線逾時（超過 ${timeoutMs} ms），請確認 Termux 服務已啟動`
        : '無法連線至本地服務，已自動保持離線模擬可用狀態',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

async function tryFetchRemoteModels(
  baseUrl: { host: string; port: string },
  modelsPath: string,
  timeoutMs: number
): Promise<{ stt?: string[]; tts?: string[] }> {
  const url = buildEndpointUrl(baseUrl.host, baseUrl.port, modelsPath);
  if (isRemoteHttpsToLocalHttp(url)) return {};
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), Math.min(2500, timeoutMs));
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return {};
    const data = (await res.json()) as {
      stt?: string[];
      tts?: string[];
      data?: Array<{ id: string; type?: string }>;
    };
    if (Array.isArray(data.stt) || Array.isArray(data.tts)) {
      return { stt: data.stt, tts: data.tts };
    }
    if (Array.isArray(data.data)) {
      const stt = data.data
        .filter((m) => m.type === 'stt' || /whisper|sensevoice|paraformer/i.test(m.id))
        .map((m) => m.id);
      const tts = data.data
        .filter((m) => m.type === 'tts' || /kokoro|cosy|sovits|piper|tts|fish/i.test(m.id))
        .map((m) => m.id);
      return {
        stt: stt.length ? stt : undefined,
        tts: tts.length ? tts : undefined,
      };
    }
    return {};
  } catch {
    return {};
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Full connection diagnostic respecting user mode (auto / http / bridge / mock).
 */
export async function testEngineConnection(
  settings: EngineSettings,
  options?: { silentBoot?: boolean }
): Promise<ConnectionTestResult> {
  const testedAt = Date.now();
  const bridge = inspectAndroidBridge();

  if (settings.mode === 'mock') {
    return {
      testedAt,
      resolvedState: 'mock',
      bridgeAvailable: bridge.available,
      bridgeVersion: bridge.version,
      bridgeMethods: bridge.methods,
      summary: '已設定為「內建離線模擬模式」，所有轉錄與合成皆於本機即時模擬運作。',
    };
  }

  if (settings.mode === 'bridge') {
    if (bridge.available) {
      return {
        testedAt,
        resolvedState: 'connected-bridge',
        bridgeAvailable: true,
        bridgeVersion: bridge.version,
        bridgeMethods: bridge.methods,
        summary: `已透過 Android WebView Bridge 連線${bridge.version ? ` (v${bridge.version})` : ''}，偵測到 ${bridge.methods.length} 個原生接口。`,
      };
    }
    return {
      testedAt,
      resolvedState: 'mock',
      bridgeAvailable: false,
      bridgeMethods: [],
      summary: '未偵測到 window.AndroidBridge，已安全降級為離線模擬模式。',
    };
  }

  // Auto mode prioritizes native AndroidBridge if injected
  if (settings.mode === 'auto' && bridge.available) {
    return {
      testedAt,
      resolvedState: 'connected-bridge',
      bridgeAvailable: true,
      bridgeVersion: bridge.version,
      bridgeMethods: bridge.methods,
      summary: `已自動掛載 Android WebView Bridge${bridge.version ? ` (v${bridge.version})` : ''}。`,
    };
  }

  const sttBase = getSttBaseUrl(settings);
  const ttsBase = getTtsBaseUrl(settings);
  const sttHealthUrl = buildEndpointUrl(sttBase.host, sttBase.port, settings.healthPath);
  const ttsHealthUrl = buildEndpointUrl(ttsBase.host, ttsBase.port, settings.healthPath);

  // On silent initial boot, avoid triggering cross-origin mixed-content or slow loopback waits
  if (options?.silentBoot && isRemoteHttpsToLocalHttp(sttHealthUrl)) {
    return {
      testedAt,
      resolvedState: 'mock',
      bridgeAvailable: bridge.available,
      bridgeMethods: bridge.methods,
      sttEndpoint: {
        url: sttHealthUrl,
        ok: false,
        latencyMs: 0,
        mixedContentBlocked: true,
        message: '遠端預覽環境自動啟用離線模擬模式',
      },
      summary: '離線模擬模式就緒（打包至 Android WebView 或本機啟動 Termux 後即可直連本地引擎）。',
    };
  }

  const probeTimeout = options?.silentBoot ? Math.min(1200, settings.requestTimeoutMs) : settings.requestTimeoutMs;

  if (!settings.splitEndpoints) {
    const check = await probeHttpEndpoint(sttHealthUrl, probeTimeout);
    if (check.ok) {
      const models = await tryFetchRemoteModels(sttBase, settings.modelsPath, probeTimeout);
      return {
        testedAt,
        resolvedState: 'connected-http',
        bridgeAvailable: bridge.available,
        bridgeVersion: bridge.version,
        bridgeMethods: bridge.methods,
        sttEndpoint: check,
        ttsEndpoint: check,
        remoteSttModels: models.stt,
        remoteTtsModels: models.tts,
        summary: `已連線至本地 Termux API（${check.latencyMs} ms）。`,
      };
    }

    const fallbackState: ConnectionState = settings.mode === 'http' ? 'offline' : 'mock';
    return {
      testedAt,
      resolvedState: fallbackState,
      bridgeAvailable: bridge.available,
      bridgeVersion: bridge.version,
      bridgeMethods: bridge.methods,
      sttEndpoint: check,
      ttsEndpoint: check,
      summary: check.mixedContentBlocked
        ? '目前處於 HTTPS 遠端預覽，已切換離線模擬模式；於 Android APK / Termux 本機環境即可直接連線。'
        : settings.mode === 'http'
          ? `無法連線至 ${sttHealthUrl}，請啟動本地服務或切換至「自動偵測 / 模擬模式」。`
          : `本地服務 ${sttHealthUrl} 尚未啟動，已自動切換為離線模擬模式。`,
    };
  }

  // Split STT & TTS endpoints
  const [sttCheck, ttsCheck] = await Promise.all([
    probeHttpEndpoint(sttHealthUrl, probeTimeout),
    probeHttpEndpoint(ttsHealthUrl, probeTimeout),
  ]);

  if (sttCheck.ok || ttsCheck.ok) {
    const state: ConnectionState = 'connected-http';
    const summary =
      sttCheck.ok && ttsCheck.ok
        ? `STT (${sttCheck.latencyMs} ms) 與 TTS (${ttsCheck.latencyMs} ms) 雙端點皆已連線。`
        : sttCheck.ok
          ? `STT 已連線 (${sttCheck.latencyMs} ms)；TTS 未回應，合成時將暫用模擬模式。`
          : `TTS 已連線 (${ttsCheck.latencyMs} ms)；STT 未回應，轉錄時將暫用模擬模式。`;
    return {
      testedAt,
      resolvedState: state,
      bridgeAvailable: bridge.available,
      bridgeVersion: bridge.version,
      bridgeMethods: bridge.methods,
      sttEndpoint: sttCheck,
      ttsEndpoint: ttsCheck,
      summary,
    };
  }

  return {
    testedAt,
    resolvedState: settings.mode === 'http' ? 'offline' : 'mock',
    bridgeAvailable: bridge.available,
    bridgeVersion: bridge.version,
    bridgeMethods: bridge.methods,
    sttEndpoint: sttCheck,
    ttsEndpoint: ttsCheck,
    summary:
      sttCheck.mixedContentBlocked || ttsCheck.mixedContentBlocked
        ? '遠端 HTTPS 預覽阻擋 HTTP 本機連線，已安全使用離線模擬模式。'
        : 'STT 與 TTS 本地端點皆尚未啟動，已自動切換為離線模擬模式。',
  };
}

// ---------- Helpers for cancellable staged simulation ----------

async function waitStep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    throw new DOMException('已取消處理', 'AbortError');
  }
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException('已取消處理', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function generateSimulatedSegments(
  language: SttLanguage,
  durationSec: number,
  fileName: string
): { segments: SrtSegment[]; detectedLanguage: SttLanguage } {
  const effectiveLang: 'zh-TW' | 'en' | 'ja' = language === 'auto' ? 'zh-TW' : language;
  const cleanName = fileName.replace(/\.[^.]+$/, '');
  const isMic = /mic|record|錄音/i.test(fileName);

  const banks: Record<'zh-TW' | 'en' | 'ja', string[]> = {
    'zh-TW': isMic
      ? [
          '這是一段透過手機麥克風直接錄製的本地端語音轉錄測試。',
          '系統會先執行 VAD 語音活動偵測，再交由 Whisper 量化模型切分精準時間軸。',
          '您可以點擊任一句字幕卡片跳轉播放，或直接點選文字修改錯別字。',
          '編輯完成後，所有修改會即時寫入本機 IndexedDB，並可一鍵匯出 SRT 與 TXT。',
        ]
      : [
          `已載入本機檔案「${cleanName}」，開始進行離線語音辨識與斷句對齊。`,
          '在純本地端架構下，所有音訊與逐字稿都保留在您的 Android 裝置中，無須上傳雲端。',
          '透過時間軸微調按鈕，單手也能以 0.1 秒為單位精準修正字幕進出場時間。',
          '若需連接真實 Whisper 模型，請於「引擎設定」啟動 Termux Port 8000 本地 API。',
          '最後可一鍵匯出標準 UTF-8 SRT 字幕檔，直接匯入剪輯軟體使用。',
        ],
    en: [
      `Loaded local media "${cleanName}" for fully offline speech recognition.`,
      'VoiceStudio Local processes audio directly on your Android device with zero cloud upload.',
      'Tap any subtitle card below to seek immediately, or edit the transcript inline.',
      'Export standard .srt and .txt files anytime with automatic IndexedDB persistence.',
    ],
    ja: [
      `ローカルファイル「${cleanName}」のオフライン文字起こしを実行しました。`,
      'すべての音声データと字幕は端末内の IndexedDB に安全に保存されます。',
      '各フレーズをタップすると該当箇所へジャンプし、そのまま誤字修正が可能です。',
      '編集後はワンタップで SRT 字幕やテキストファイルとして書き出せます。',
    ],
  };

  const lines = banks[effectiveLang];
  const totalDur = Math.max(4.0, durationSec || 14.0);
  const segCount = totalDur < 7 ? Math.min(2, lines.length) : totalDur < 12 ? Math.min(3, lines.length) : lines.length;
  const chosen = lines.slice(0, segCount);
  const gap = 0.22;
  const usable = Math.max(2.0, totalDur - gap * (chosen.length - 1) - 0.2);
  const weightSum = chosen.reduce((s, l) => s + l.length, 0);

  let cursor = 0.1;
  const segments: SrtSegment[] = chosen.map((text, idx) => {
    const share = (text.length / weightSum) * usable;
    const start = Math.round(cursor * 100) / 100;
    const end = Math.round(Math.min(totalDur, cursor + share) * 100) / 100;
    cursor = end + gap;
    return {
      id: generateId('seg'),
      start,
      end: Math.max(start + 0.5, end),
      text,
      confidence: Number((0.93 + ((idx * 17) % 6) * 0.01).toFixed(2)),
    };
  });

  return { segments, detectedLanguage: effectiveLang };
}

/**
 * Unified STT inference: AndroidBridge -> Termux HTTP API -> Offline Simulation fallback.
 */
export async function runTranscription(req: TranscribeRequest): Promise<TranscribeResponse> {
  const { settings, onProgress, signal } = req;
  const bridge = inspectAndroidBridge();

  // 1. Android WebView Bridge path
  if (
    (settings.mode === 'bridge' || settings.mode === 'auto') &&
    bridge.available &&
    typeof window.AndroidBridge?.transcribe === 'function'
  ) {
    try {
      onProgress?.({ stage: 'Android Bridge 傳輸中', detail: '正在將音訊傳遞至原生離線引擎…', percent: 25 });
      const audioBase64 = await blobToBase64(req.audioBlob);
      onProgress?.({ stage: '原生模型推論中', detail: `模型：${settings.activeSttModel}`, percent: 62 });
      const raw = await Promise.resolve(
        window.AndroidBridge.transcribe(
          JSON.stringify({
            audioBase64,
            mimeType: req.audioBlob.type || 'audio/wav',
            fileName: req.fileName,
            language: req.language,
            timestamps: req.timestamps,
            model: settings.activeSttModel,
          })
        )
      );
      const parsed = JSON.parse(raw) as {
        segments?: Array<{ start: number; end: number; text: string; speaker?: string }>;
        text?: string;
        language?: SttLanguage;
        duration?: number;
      };
      onProgress?.({ stage: '整理時間軸', detail: '正在建立可編輯字幕…', percent: 94 });
      const segments: SrtSegment[] =
        parsed.segments && parsed.segments.length > 0
          ? parsed.segments.map((s) => ({
              id: generateId('seg'),
              start: Number(s.start) || 0,
              end: Number(s.end) || (Number(s.start) || 0) + 1,
              text: String(s.text ?? '').trim(),
              speaker: s.speaker,
            }))
          : [
              {
                id: generateId('seg'),
                start: 0,
                end: Math.max(1, parsed.duration ?? req.durationSec),
                text: String(parsed.text ?? '').trim() || '（無辨識文字）',
              },
            ];
      onProgress?.({ stage: '轉錄完成', detail: '透過 AndroidBridge 完成推論', percent: 100 });
      return {
        segments,
        detectedLanguage: parsed.language ?? (req.language === 'auto' ? 'zh-TW' : req.language),
        durationSec: parsed.duration ?? req.durationSec,
        engineUsed: 'bridge',
      };
    } catch (err) {
      if (settings.mode === 'bridge') {
        // Graceful fallback with explicit note so UI remains testable
        const fallback = await runSimulatedTranscription(req, `AndroidBridge 呼叫失敗（${String(err)}），已切換模擬結果`);
        return fallback;
      }
    }
  }

  // 2. Local HTTP API (OpenAI-compatible / Termux FastAPI multipart form)
  if (settings.mode === 'http' || settings.mode === 'auto') {
    const base = getSttBaseUrl(settings);
    const url = buildEndpointUrl(base.host, base.port, settings.sttPath);

    if (!isRemoteHttpsToLocalHttp(url)) {
      try {
        onProgress?.({ stage: '連線本地 STT 服務', detail: url, percent: 18 });
        const form = new FormData();
        form.append('file', req.audioBlob, req.fileName);
        form.append('model', settings.activeSttModel);
        if (req.language !== 'auto') {
          form.append('language', req.language);
        }
        form.append('response_format', 'verbose_json');
        form.append('timestamp_granularities[]', req.timestamps ? 'segment' : 'none');

        const timeoutCtrl = new AbortController();
        const timer = window.setTimeout(() => timeoutCtrl.abort(), Math.max(8000, settings.requestTimeoutMs * 4));
        const onUserAbort = () => timeoutCtrl.abort();
        signal?.addEventListener('abort', onUserAbort, { once: true });

        onProgress?.({ stage: 'Whisper 推論中', detail: `模型：${settings.activeSttModel}`, percent: 55 });

        try {
          const res = await fetch(url, {
            method: 'POST',
            body: form,
            signal: timeoutCtrl.signal,
          });
          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }
          const data = (await res.json()) as {
            text?: string;
            language?: string;
            duration?: number;
            segments?: Array<{ start: number; end: number; text: string; speaker?: string }>;
          };
          onProgress?.({ stage: '時間軸對齊完成', detail: '正在儲存至本機 IndexedDB…', percent: 95 });
          const segments: SrtSegment[] =
            Array.isArray(data.segments) && data.segments.length > 0
              ? data.segments.map((s) => ({
                  id: generateId('seg'),
                  start: Math.round((Number(s.start) || 0) * 100) / 100,
                  end: Math.round((Number(s.end) || 0) * 100) / 100,
                  text: String(s.text ?? '').trim(),
                  speaker: s.speaker,
                }))
              : [
                  {
                    id: generateId('seg'),
                    start: 0,
                    end: Math.max(1, data.duration ?? req.durationSec),
                    text: String(data.text ?? '').trim() || '（無辨識文字）',
                  },
                ];
          const normLang = normalizeLanguageTag(data.language, req.language);
          onProgress?.({ stage: '轉錄完成', detail: '已由本地 HTTP 引擎完成辨識', percent: 100 });
          return {
            segments,
            detectedLanguage: normLang,
            durationSec: data.duration ?? req.durationSec,
            engineUsed: 'http',
          };
        } finally {
          window.clearTimeout(timer);
          signal?.removeEventListener('abort', onUserAbort);
        }
      } catch (err) {
        if (signal?.aborted) {
          throw new DOMException('已取消轉錄', 'AbortError');
        }
        const reason =
          settings.mode === 'http'
            ? `無法連線至本地 STT API（${err instanceof Error ? err.message : '網路錯誤'}），已改用離線模擬模式完成`
            : '本地 STT 服務未啟動，已使用離線模擬模式產生示範字幕';
        return runSimulatedTranscription(req, reason);
      }
    }
  }

  // 3. Built-in offline simulation mode
  return runSimulatedTranscription(
    req,
    settings.mode === 'mock' ? undefined : '離線模擬模式運作中（可於引擎設定連接 Termux API）'
  );
}

async function runSimulatedTranscription(
  req: TranscribeRequest,
  fallbackReason?: string
): Promise<TranscribeResponse> {
  const { onProgress, signal, settings } = req;

  onProgress?.({ stage: '解碼音訊串流', detail: `讀取 ${req.fileName}（16 kHz Mono PCM）`, percent: 18 });
  await waitStep(260, signal);

  onProgress?.({ stage: 'VAD 語音活動偵測', detail: '濾除靜音區間與背景底噪…', percent: 44 });
  await waitStep(300, signal);

  onProgress?.({
    stage: '本地模型推論（模擬）',
    detail: `${settings.activeSttModel} · 語言：${req.language === 'auto' ? '自動偵測' : req.language}`,
    percent: 76,
  });
  await waitStep(360, signal);

  onProgress?.({ stage: 'SRT 時間軸對齊', detail: '建立可互動逐字稿與段落信心度…', percent: 94 });
  await waitStep(220, signal);

  const generated = generateSimulatedSegments(req.language, req.durationSec, req.fileName);
  onProgress?.({ stage: '轉錄完成', detail: `共產出 ${generated.segments.length} 段字幕`, percent: 100 });

  return {
    segments: generated.segments,
    detectedLanguage: generated.detectedLanguage,
    durationSec: Math.max(req.durationSec, generated.segments[generated.segments.length - 1]?.end ?? 4),
    engineUsed: 'mock',
    fallbackReason,
  };
}

/**
 * Unified TTS inference: AndroidBridge -> Termux HTTP API -> Offline Simulation fallback.
 */
export async function runSynthesis(req: SynthesizeRequest): Promise<SynthesizeResponse> {
  const { settings, onProgress, signal } = req;
  const bridge = inspectAndroidBridge();

  // 1. Android WebView Bridge path
  if (
    (settings.mode === 'bridge' || settings.mode === 'auto') &&
    bridge.available &&
    typeof window.AndroidBridge?.synthesize === 'function'
  ) {
    try {
      onProgress?.({ stage: 'Android Bridge 合成中', detail: `音色：${req.voice.name}`, percent: 35 });
      const refBase64 = req.referenceAudioBlob ? await blobToBase64(req.referenceAudioBlob) : undefined;
      const raw = await Promise.resolve(
        window.AndroidBridge.synthesize(
          JSON.stringify({
            text: req.text,
            voiceId: req.voice.id,
            speed: req.speed,
            pitch: req.pitch,
            model: settings.activeTtsModel,
            referenceAudioBase64: refBase64,
          })
        )
      );
      const parsed = JSON.parse(raw) as { audioBase64: string; mimeType?: string };
      const mimeType = parsed.mimeType || 'audio/wav';
      const audioBlob = base64ToBlob(parsed.audioBase64, mimeType);
      const meta = await decodeAudioMetadata(audioBlob);
      onProgress?.({ stage: '合成完成', detail: '透過 AndroidBridge 產出音訊', percent: 100 });
      return {
        audioBlob,
        mimeType,
        durationSec: meta.durationSec,
        peaks: meta.peaks,
        engineUsed: 'bridge',
      };
    } catch {
      // Fallback safely below
    }
  }

  // 2. Local HTTP API (OpenAI-compatible /v1/audio/speech + optional reference voice clone)
  if (settings.mode === 'http' || settings.mode === 'auto') {
    const base = getTtsBaseUrl(settings);
    const url = buildEndpointUrl(base.host, base.port, settings.ttsPath);

    if (!isRemoteHttpsToLocalHttp(url)) {
      try {
        onProgress?.({ stage: '連線本地 TTS 服務', detail: url, percent: 22 });
        const timeoutCtrl = new AbortController();
        const timer = window.setTimeout(() => timeoutCtrl.abort(), Math.max(8000, settings.requestTimeoutMs * 4));
        const onUserAbort = () => timeoutCtrl.abort();
        signal?.addEventListener('abort', onUserAbort, { once: true });

        const refBase64 = req.referenceAudioBlob ? await blobToBase64(req.referenceAudioBlob) : undefined;

        onProgress?.({ stage: '聲學模型推論中', detail: `${settings.activeTtsModel} · ${req.voice.name}`, percent: 58 });

        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: timeoutCtrl.signal,
            body: JSON.stringify({
              model: settings.activeTtsModel,
              input: req.text,
              voice: req.voice.id,
              speed: req.speed,
              pitch: req.pitch,
              response_format: 'wav',
              reference_audio_base64: refBase64,
            }),
          });
          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }
          const audioBlob = await res.blob();
          const mimeType = audioBlob.type || 'audio/wav';
          onProgress?.({ stage: '解析音訊波形', detail: '準備波形播放器…', percent: 92 });
          const meta = await decodeAudioMetadata(audioBlob);
          onProgress?.({ stage: '合成完成', detail: '已由本地 HTTP 引擎生成', percent: 100 });
          return {
            audioBlob,
            mimeType,
            durationSec: meta.durationSec,
            peaks: meta.peaks,
            engineUsed: 'http',
          };
        } finally {
          window.clearTimeout(timer);
          signal?.removeEventListener('abort', onUserAbort);
        }
      } catch (err) {
        if (signal?.aborted) {
          throw new DOMException('已取消合成', 'AbortError');
        }
        const reason =
          settings.mode === 'http'
            ? `無法連線至本地 TTS API（${err instanceof Error ? err.message : '網路錯誤'}），已改用離線模擬合成`
            : '本地 TTS 服務未啟動，已使用離線模擬波形合成';
        return runSimulatedSynthesis(req, reason);
      }
    }
  }

  // 3. Offline simulation synthesis (genuine PCM WAV matching text length, speed & pitch)
  return runSimulatedSynthesis(
    req,
    settings.mode === 'mock' ? undefined : '離線模擬模式合成（可匯出真實 WAV / MP3）'
  );
}

async function runSimulatedSynthesis(
  req: SynthesizeRequest,
  fallbackReason?: string
): Promise<SynthesizeResponse> {
  const { onProgress, signal, settings, voice, speed, pitch, text } = req;

  onProgress?.({ stage: '文本正規化與分詞', detail: `處理 ${text.trim().length} 字元與標點停頓…`, percent: 20 });
  await waitStep(210, signal);

  onProgress?.({
    stage: voice.isCustomClone ? '提取參考聲紋向量' : '音素與韻律預測',
    detail: `音色：${voice.name} · 語速 ${speed.toFixed(2)}x · 音調 ${pitch >= 0 ? `+${pitch}` : pitch} st`,
    percent: 52,
  });
  await waitStep(260, signal);

  onProgress?.({ stage: 'Vocoder 聲碼器合成（模擬）', detail: `模型：${settings.activeTtsModel}`, percent: 84 });
  const synth = synthesizeCadenceWav({
    text,
    basePitchHz: voice.basePitchHz,
    speed,
    pitchSemitones: pitch,
  });
  await waitStep(220, signal);

  onProgress?.({ stage: '合成完成', detail: `時長 ${synth.durationSec.toFixed(1)} 秒`, percent: 100 });
  return {
    audioBlob: synth.blob,
    mimeType: 'audio/wav',
    durationSec: synth.durationSec,
    peaks: synth.peaks,
    engineUsed: 'mock',
    fallbackReason,
  };
}

function normalizeLanguageTag(raw: string | undefined, requested: SttLanguage): SttLanguage {
  if (!raw) return requested === 'auto' ? 'zh-TW' : requested;
  const low = raw.toLowerCase();
  if (low.startsWith('zh')) return 'zh-TW';
  if (low.startsWith('en')) return 'en';
  if (low.startsWith('ja') || low.startsWith('jp')) return 'ja';
  return requested === 'auto' ? 'zh-TW' : requested;
}
