import type { EngineSettings, ModelOption, SttLanguage, VoiceProfile } from '../types/studio';

export const STT_LANGUAGES: Array<{ value: SttLanguage; label: string; shortLabel: string; code: string }> = [
  { value: 'zh-TW', label: '繁體中文', shortLabel: '繁中', code: 'ZH-TW' },
  { value: 'en', label: '英文', shortLabel: '英文', code: 'EN' },
  { value: 'ja', label: '日文', shortLabel: '日文', code: 'JA' },
  { value: 'auto', label: '自動偵測', shortLabel: '自動', code: 'AUTO' },
];

export const STT_MODELS: ModelOption[] = [
  {
    id: 'whisper-large-v3-turbo-q4',
    name: 'whisper-large-v3-turbo-q4',
    shortName: 'Whisper v3 Turbo',
    type: 'stt',
    sizeLabel: '547 MB',
    ramLabel: '1.4 GB RAM',
    quantization: 'Q4_K_M',
    languages: '99 語言（繁中優化）',
    defaultPath: '/sdcard/VoiceStudio/models/stt/ggml-large-v3-turbo-q4_k.bin',
  },
  {
    id: 'sensevoice-small-int8',
    name: 'sensevoice-small-int8',
    shortName: 'SenseVoice Small',
    type: 'stt',
    sizeLabel: '228 MB',
    ramLabel: '780 MB RAM',
    quantization: 'INT8 ONNX',
    languages: '中 / 英 / 日 / 韓 / 粵',
    defaultPath: '/sdcard/VoiceStudio/models/stt/sensevoice-small-int8.onnx',
  },
  {
    id: 'faster-whisper-medium-int8',
    name: 'faster-whisper-medium-int8',
    shortName: 'Whisper Medium',
    type: 'stt',
    sizeLabel: '764 MB',
    ramLabel: '1.8 GB RAM',
    quantization: 'INT8 CTranslate2',
    languages: '99 語言',
    defaultPath: '/sdcard/VoiceStudio/models/stt/faster-whisper-medium-int8/',
  },
  {
    id: 'whisper-base-q5',
    name: 'whisper-base-q5',
    shortName: 'Whisper Base',
    type: 'stt',
    sizeLabel: '59 MB',
    ramLabel: '320 MB RAM',
    quantization: 'Q5_0',
    languages: '極速輕量 / 低功耗',
    defaultPath: '/sdcard/VoiceStudio/models/stt/ggml-base-q5_0.bin',
  },
];

export const TTS_MODELS: ModelOption[] = [
  {
    id: 'kokoro-82m-zh-v1.1',
    name: 'kokoro-82m-zh-v1.1',
    shortName: 'Kokoro-82M v1.1',
    type: 'tts',
    sizeLabel: '169 MB',
    ramLabel: '520 MB RAM',
    quantization: 'FP16 / INT8',
    languages: '中 / 英 / 日',
    defaultPath: '/sdcard/VoiceStudio/models/tts/kokoro-v1.1-zh.onnx',
  },
  {
    id: 'cosyvoice2-0.5b-q8',
    name: 'cosyvoice2-0.5b-q8',
    shortName: 'CosyVoice2 0.5B',
    type: 'tts',
    sizeLabel: '612 MB',
    ramLabel: '1.9 GB RAM',
    quantization: 'Q8_0 (支援克隆)',
    languages: '中 / 英 / 日 / 台灣腔',
    defaultPath: '/sdcard/VoiceStudio/models/tts/cosyvoice2-0.5b-q8/',
  },
  {
    id: 'gpt-sovits-v2-mobile',
    name: 'gpt-sovits-v2-mobile',
    shortName: 'GPT-SoVITS v2',
    type: 'tts',
    sizeLabel: '435 MB',
    ramLabel: '1.5 GB RAM',
    quantization: 'ONNX Mobile',
    languages: '零樣本聲音克隆',
    defaultPath: '/sdcard/VoiceStudio/models/tts/gpt-sovits-v2-mobile/',
  },
  {
    id: 'piper-zh-tw-huayan',
    name: 'piper-zh-tw-huayan',
    shortName: 'Piper zh-TW',
    type: 'tts',
    sizeLabel: '63 MB',
    ramLabel: '180 MB RAM',
    quantization: 'ONNX CPU 即時',
    languages: '繁體中文極速版',
    defaultPath: '/sdcard/VoiceStudio/models/tts/zh_TW-huayan-medium.onnx',
  },
];

export const BUILTIN_VOICES: VoiceProfile[] = [
  {
    id: 'zh-tw-chenxi',
    name: '晨曦',
    label: '台灣女聲 · 自然親切',
    language: 'zh-TW',
    gender: 'female',
    style: '日常導覽',
    description: '清亮自然的台灣口音，適合 App 導覽、教學簡報與生活旁白。',
    basePitchHz: 248,
  },
  {
    id: 'zh-tw-boyu',
    name: '柏宇',
    label: '台灣男聲 · 沉穩磁性',
    language: 'zh-TW',
    gender: 'male',
    style: 'Podcast 主播',
    description: '低沉穩重的廣播質感，適合科技評測、Podcast 與紀錄片。',
    basePitchHz: 132,
  },
  {
    id: 'zh-tw-shuhan',
    name: '舒涵',
    label: '台灣女聲 · 溫潤敘事',
    language: 'zh-TW',
    gender: 'female',
    style: '有聲書',
    description: '柔和舒緩、斷句流暢，長時間聆聽不疲勞。',
    basePitchHz: 215,
  },
  {
    id: 'zh-tw-zihao',
    name: '子豪',
    label: '台灣男聲 · 明快俐落',
    language: 'zh-TW',
    gender: 'male',
    style: '新聞快報',
    description: '咬字精準、節奏明快，適合新聞摘要與系統語音提示。',
    basePitchHz: 158,
  },
  {
    id: 'ja-yui',
    name: '結衣 Yui',
    label: '日語女聲 · 輕快柔和',
    language: 'ja',
    gender: 'female',
    style: '標準東京腔',
    description: '清晰的日語發音與自然語調，適合雙語教材與短影音。',
    basePitchHz: 268,
  },
  {
    id: 'en-claire',
    name: 'Claire',
    label: '美式英語 · 專業清晰',
    language: 'en',
    gender: 'female',
    style: 'Studio Neutral',
    description: 'Clean studio cadence suited for product demos and narrations.',
    basePitchHz: 224,
  },
];

export const TTS_SAMPLE_PROMPTS: Array<{ label: string; lang: 'zh-TW' | 'en' | 'ja'; text: string }> = [
  {
    label: '產品導覽',
    lang: 'zh-TW',
    text: '歡迎使用 VoiceStudio Local。所有語音轉錄與聲音合成皆在您的手機本機完成，無須登入帳號，也不會將任何音訊上傳至雲端伺服器。',
  },
  {
    label: 'Podcast 開場',
    lang: 'zh-TW',
    text: '哈囉大家好，歡迎回到本週的邊緣運算實驗室！今天我們要實測如何在 Android 手機的 Termux 環境中，離線驅動量化後的 Whisper 與 Kokoro 語音模型。',
  },
  {
    label: '提醒通知',
    lang: 'zh-TW',
    text: '提醒您，下午兩點半的產品設計評審會議即將在十分鐘後開始，請提前確認簡報與語音測試檔案。',
  },
  {
    label: '英文示範',
    lang: 'en',
    text: 'VoiceStudio Local brings studio-grade transcription and neural speech synthesis directly to your phone, with zero cloud dependency.',
  },
];

export const DEFAULT_ENGINE_SETTINGS: EngineSettings = {
  mode: 'auto',
  splitEndpoints: false,
  unifiedHost: 'http://127.0.0.1',
  unifiedPort: '8000',
  sttHost: 'http://127.0.0.1',
  sttPort: '8001',
  ttsHost: 'http://127.0.0.1',
  ttsPort: '8002',
  healthPath: '/health',
  sttPath: '/v1/audio/transcriptions',
  ttsPath: '/v1/audio/speech',
  modelsPath: '/v1/models',
  activeSttModel: 'whisper-large-v3-turbo-q4',
  activeTtsModel: 'kokoro-82m-zh-v1.1',
  sttModelDir: '/sdcard/VoiceStudio/models/stt/',
  ttsModelDir: '/sdcard/VoiceStudio/models/tts/',
  requestTimeoutMs: 4500,
  useSystemSpeechPreviewInMock: true,
  autoSaveEdits: true,
  hapticFeedback: true,
};

export function getShortModelName(id: string, type: 'stt' | 'tts'): string {
  const pool = type === 'stt' ? STT_MODELS : TTS_MODELS;
  const found = pool.find((m) => m.id === id || m.name === id);
  if (found) return found.shortName;
  return id.length > 20 ? `${id.slice(0, 18)}…` : id;
}

export function getLanguageLabel(lang: SttLanguage): string {
  return STT_LANGUAGES.find((l) => l.value === lang)?.label ?? lang;
}

export function buildEndpointUrl(host: string, port: string, path = ''): string {
  const cleanHost = host.trim().replace(/\/+$/, '') || 'http://127.0.0.1';
  const withScheme = /^https?:\/\//i.test(cleanHost) ? cleanHost : `http://${cleanHost}`;
  const cleanPort = port.trim().replace(/^:/, '');
  const cleanPath = path ? (path.startsWith('/') ? path : `/${path}`) : '';

  try {
    const parsed = new URL(withScheme);
    if (cleanPort) {
      parsed.port = cleanPort;
    }
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return `${withScheme}${cleanPort ? `:${cleanPort}` : ''}${cleanPath}`;
  }
}

export const ACCEPTED_AUDIO_EXTENSIONS = '.wav,.mp3,.m4a,.mp4,.ogg,.webm,.aac,.flac';

export const BRIDGE_METHOD_NAMES = [
  'getVersion',
  'getStatus',
  'getModels',
  'transcribe',
  'synthesize',
  'saveFile',
  'pickAudioFile',
  'vibrate',
] as const;

export const TERMUX_START_COMMAND = `pkg install python ffmpeg -y && pip install fastapi uvicorn python-multipart
python ~/voicestudio/termux_server.py --host 127.0.0.1 --port 8000 \\
  --stt-dir /sdcard/VoiceStudio/models/stt \\
  --tts-dir /sdcard/VoiceStudio/models/tts`;
