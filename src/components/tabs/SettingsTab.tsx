import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Cpu,
  Database,
  FolderCog,
  Loader2,
  Mic,
  PlugZap,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Terminal,
  Trash2,
  Volume2,
} from 'lucide-react';
import type { EngineMode } from '../../types/studio';
import { useStudioStore } from '../../hooks/useStudioStore';
import {
  BRIDGE_METHOD_NAMES,
  STT_MODELS,
  TERMUX_START_COMMAND,
  TTS_MODELS,
  buildEndpointUrl,
} from '../../lib/constants';
import { copyTextToClipboard, formatBytes, formatRelativeTime } from '../../lib/format';
import { inspectAndroidBridge } from '../../services/engineClient';
import { BottomSheet } from '../BottomSheet';

const MODE_OPTIONS: Array<{ id: EngineMode; label: string; desc: string }> = [
  { id: 'auto', label: '自動偵測', desc: 'Bridge → HTTP → 模擬' },
  { id: 'http', label: '本地 HTTP', desc: 'Termux FastAPI 服務' },
  { id: 'bridge', label: 'WebView Bridge', desc: 'Android 原生接口' },
  { id: 'mock', label: '離線模擬', desc: '免啟動後端直接測試' },
];

const KOTLIN_BRIDGE_SNIPPET = `class VoiceStudioBridge(private val context: Context) {
  @JavascriptInterface
  fun getVersion(): String = "1.0.0"

  @JavascriptInterface
  fun getStatus(): String =
    """{"connected":true,"device":"android-local"}"""

  @JavascriptInterface
  fun transcribe(payloadJson: String): String {
    // payload: { audioBase64, mimeType, fileName, language, timestamps, model }
    // return:  { language, duration, segments: [{ start, end, text }] }
    return localWhisperEngine.run(payloadJson)
  }

  @JavascriptInterface
  fun synthesize(payloadJson: String): String {
    // payload: { text, voiceId, speed, pitch, model, referenceAudioBase64? }
    // return:  { audioBase64, mimeType: "audio/wav" }
    return localTtsEngine.run(payloadJson)
  }

  @JavascriptInterface
  fun saveFile(fileName: String, mimeType: String, contentBase64: String): Boolean {
    return saveToDownloads(context, fileName, mimeType, contentBase64)
  }
}

// 掛載至 WebView：
webView.addJavascriptInterface(VoiceStudioBridge(this), "AndroidBridge")`;

export const SettingsTab: React.FC = () => {
  const {
    settings,
    updateSettings,
    resetSettings,
    connectionState,
    lastConnectionTest,
    runConnectionTest,
    storageStats,
    restoreDemoData,
    wipeAllData,
    pushToast,
    haptic,
  } = useStudioStore();

  const [showAdvancedPaths, setShowAdvancedPaths] = useState(false);
  const [bridgeSheetOpen, setBridgeSheetOpen] = useState(false);
  const [wipeConfirmOpen, setWipeConfirmOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [customSttInput, setCustomSttInput] = useState('');
  const [customTtsInput, setCustomTtsInput] = useState('');

  const bridgeInfo = inspectAndroidBridge();
  const isChecking = connectionState === 'checking';

  const handleCopy = async (key: string, value: string, label: string) => {
    const ok = await copyTextToClipboard(value);
    if (ok) {
      setCopiedKey(key);
      haptic(8);
      window.setTimeout(() => setCopiedKey(null), 1600);
      pushToast({ tone: 'success', message: `已複製${label}` });
    }
  };

  const sttPreviewUrl = settings.splitEndpoints
    ? buildEndpointUrl(settings.sttHost, settings.sttPort, settings.sttPath)
    : buildEndpointUrl(settings.unifiedHost, settings.unifiedPort, settings.sttPath);

  const ttsPreviewUrl = settings.splitEndpoints
    ? buildEndpointUrl(settings.ttsHost, settings.ttsPort, settings.ttsPath)
    : buildEndpointUrl(settings.unifiedHost, settings.unifiedPort, settings.ttsPath);

  const remoteStt = lastConnectionTest?.remoteSttModels ?? [];
  const remoteTts = lastConnectionTest?.remoteTtsModels ?? [];

  return (
    <div className="px-4 pt-3.5 pb-6 space-y-4">
      {/* Section 1: Engine Connection Mode & One-Click Test */}
      <section className="rounded-2xl bg-[#141822] border border-white/[0.07] p-3.5 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-[14.5px] font-semibold text-slate-100 flex items-center gap-1.5">
              <PlugZap className="w-4 h-4 text-teal-400" />
              本地引擎連線設定
            </h1>
            <p className="text-[11px] text-slate-400 mt-0.5">
              支援 Termux HTTP API、Android WebView Bridge 與離線模擬
            </p>
          </div>
          <button
            type="button"
            onClick={resetSettings}
            title="還原預設連線設定"
            className="p-2 rounded-xl bg-white/[0.05] text-slate-400 hover:text-slate-100 hover:bg-white/[0.10] active:scale-95 transition"
            aria-label="還原預設連線設定"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Mode Grid */}
        <div className="grid grid-cols-2 gap-2">
          {MODE_OPTIONS.map((opt) => {
            const active = settings.mode === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  updateSettings({ mode: opt.id });
                  haptic(8);
                }}
                className={`p-2.5 rounded-xl border text-left transition active:scale-[0.98] ${
                  active
                    ? 'bg-teal-400/12 border-teal-400/40'
                    : 'bg-[#191F2D] border-white/[0.06] hover:border-white/[0.13]'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span
                    className={`text-[12.5px] font-semibold ${
                      active ? 'text-teal-200' : 'text-slate-200'
                    }`}
                  >
                    {opt.label}
                  </span>
                  {active && <Check className="w-3.5 h-3.5 text-teal-300 shrink-0" />}
                </div>
                <p className="text-[10.5px] text-slate-400 mt-0.5">{opt.desc}</p>
              </button>
            );
          })}
        </div>

        {/* Split STT / TTS Ports Toggle */}
        <div className="flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl bg-[#0D1119] border border-white/[0.06]">
          <div className="min-w-0">
            <p className="text-[12.5px] font-medium text-slate-200">STT / TTS 分離獨立埠號</p>
            <p className="text-[11px] text-slate-500">
              分別連接 whisper.cpp server 與 Kokoro / CosyVoice 服務
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.splitEndpoints}
            onClick={() => {
              updateSettings({ splitEndpoints: !settings.splitEndpoints });
              haptic(8);
            }}
            className={`relative inline-flex w-10 h-5.5 rounded-full shrink-0 transition-colors ${
              settings.splitEndpoints ? 'bg-teal-400' : 'bg-slate-700'
            }`}
          >
            <span
              className={`absolute top-[3px] w-4 h-4 rounded-full bg-[#091114] shadow transition-transform ${
                settings.splitEndpoints ? 'translate-x-[21px]' : 'translate-x-[3px]'
              }`}
            />
          </button>
        </div>

        {/* Unified OR Split Host & Port Inputs */}
        {!settings.splitEndpoints ? (
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-2">
              <div className="col-span-2 space-y-1">
                <label htmlFor="unified-host" className="text-[11px] text-slate-400">
                  本地 API 位址（Host）
                </label>
                <input
                  id="unified-host"
                  type="text"
                  value={settings.unifiedHost}
                  onChange={(e) => updateSettings({ unifiedHost: e.target.value })}
                  placeholder="http://127.0.0.1"
                  className="w-full h-10 px-3 rounded-xl bg-[#0C1018] border border-white/[0.10] font-mono text-[12.5px] text-slate-100 focus:outline-none focus:border-teal-400/60"
                />
              </div>
              <div className="col-span-1 space-y-1">
                <label htmlFor="unified-port" className="text-[11px] text-slate-400">
                  埠號（Port）
                </label>
                <input
                  id="unified-port"
                  type="text"
                  inputMode="numeric"
                  value={settings.unifiedPort}
                  onChange={(e) => updateSettings({ unifiedPort: e.target.value.replace(/[^\d]/g, '') })}
                  placeholder="8000"
                  className="w-full h-10 px-3 rounded-xl bg-[#0C1018] border border-white/[0.10] font-mono text-[12.5px] text-slate-100 focus:outline-none focus:border-teal-400/60"
                />
              </div>
            </div>
            <p className="text-[10.5px] font-mono text-slate-500 px-0.5 truncate">
              端點：{buildEndpointUrl(settings.unifiedHost, settings.unifiedPort)}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {/* STT Endpoint */}
            <div className="p-2.5 rounded-xl bg-[#0D1119] border border-teal-400/18 space-y-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-300">
                <Mic className="w-3 h-3" />
                STT 語音轉錄服務端點
              </span>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  aria-label="STT Host"
                  value={settings.sttHost}
                  onChange={(e) => updateSettings({ sttHost: e.target.value })}
                  placeholder="http://127.0.0.1"
                  className="col-span-2 h-9 px-2.5 rounded-lg bg-[#141925] border border-white/[0.10] font-mono text-[12px] text-slate-100 focus:outline-none focus:border-teal-400/60"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="STT Port"
                  value={settings.sttPort}
                  onChange={(e) => updateSettings({ sttPort: e.target.value.replace(/[^\d]/g, '') })}
                  placeholder="8001"
                  className="col-span-1 h-9 px-2.5 rounded-lg bg-[#141925] border border-white/[0.10] font-mono text-[12px] text-slate-100 focus:outline-none focus:border-teal-400/60"
                />
              </div>
              <p className="text-[10px] font-mono text-slate-500 truncate">{sttPreviewUrl}</p>
            </div>

            {/* TTS Endpoint */}
            <div className="p-2.5 rounded-xl bg-[#0D1119] border border-sky-400/18 space-y-2">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-300">
                <Volume2 className="w-3 h-3" />
                TTS 語音合成服務端點
              </span>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  aria-label="TTS Host"
                  value={settings.ttsHost}
                  onChange={(e) => updateSettings({ ttsHost: e.target.value })}
                  placeholder="http://127.0.0.1"
                  className="col-span-2 h-9 px-2.5 rounded-lg bg-[#141925] border border-white/[0.10] font-mono text-[12px] text-slate-100 focus:outline-none focus:border-sky-400/60"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="TTS Port"
                  value={settings.ttsPort}
                  onChange={(e) => updateSettings({ ttsPort: e.target.value.replace(/[^\d]/g, '') })}
                  placeholder="8002"
                  className="col-span-1 h-9 px-2.5 rounded-lg bg-[#141925] border border-white/[0.10] font-mono text-[12px] text-slate-100 focus:outline-none focus:border-sky-400/60"
                />
              </div>
              <p className="text-[10px] font-mono text-slate-500 truncate">{ttsPreviewUrl}</p>
            </div>
          </div>
        )}

        {/* Collapsible Advanced API Paths */}
        <div>
          <button
            type="button"
            onClick={() => setShowAdvancedPaths((v) => !v)}
            className="inline-flex items-center gap-1 text-[11.5px] text-slate-400 hover:text-slate-200 transition"
          >
            {showAdvancedPaths ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
            進階 API 路由與逾時設定（OpenAI 相容）
          </button>

          {showAdvancedPaths && (
            <div className="grid grid-cols-2 gap-2 mt-2.5 p-2.5 rounded-xl bg-[#0C1018] border border-white/[0.06]">
              <div className="space-y-1">
                <label className="text-[10px] font-mono text-slate-500">Health Path</label>
                <input
                  type="text"
                  value={settings.healthPath}
                  onChange={(e) => updateSettings({ healthPath: e.target.value })}
                  className="w-full h-8 px-2 rounded-lg bg-[#141925] border border-white/[0.08] font-mono text-[11px] text-slate-200"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-mono text-slate-500">Timeout (ms)</label>
                <input
                  type="number"
                  min={1000}
                  max={60000}
                  step={500}
                  value={settings.requestTimeoutMs}
                  onChange={(e) =>
                    updateSettings({ requestTimeoutMs: Math.max(1000, Number(e.target.value) || 4500) })
                  }
                  className="w-full h-8 px-2 rounded-lg bg-[#141925] border border-white/[0.08] font-mono text-[11px] text-slate-200"
                />
              </div>
              <div className="col-span-2 space-y-1">
                <label className="text-[10px] font-mono text-slate-500">STT Endpoint Path</label>
                <input
                  type="text"
                  value={settings.sttPath}
                  onChange={(e) => updateSettings({ sttPath: e.target.value })}
                  className="w-full h-8 px-2 rounded-lg bg-[#141925] border border-white/[0.08] font-mono text-[11px] text-slate-200"
                />
              </div>
              <div className="col-span-2 space-y-1">
                <label className="text-[10px] font-mono text-slate-500">TTS Endpoint Path</label>
                <input
                  type="text"
                  value={settings.ttsPath}
                  onChange={(e) => updateSettings({ ttsPath: e.target.value })}
                  className="w-full h-8 px-2 rounded-lg bg-[#141925] border border-white/[0.08] font-mono text-[11px] text-slate-200"
                />
              </div>
            </div>
          )}
        </div>

        {/* One-Click Connection Test Button */}
        <button
          type="button"
          onClick={() => void runConnectionTest(false)}
          disabled={isChecking}
          className="w-full h-11 rounded-xl bg-teal-400 text-[#051414] font-semibold text-[13.5px] flex items-center justify-center gap-2 shadow-[0_6px_18px_rgba(45,212,191,0.24)] hover:bg-teal-300 active:scale-[0.98] transition disabled:opacity-60"
        >
          {isChecking ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Activity className="w-4 h-4" />
          )}
          {isChecking ? '正在測試本地連線…' : '一鍵測試本地引擎連線'}
        </button>

        {/* Diagnostic Output Box */}
        {lastConnectionTest && (
          <div className="rounded-xl bg-[#0C1018] border border-white/[0.07] p-3 space-y-2 text-[11.5px]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-slate-200">最近診斷結果</span>
              <span className="font-mono text-[10px] text-slate-500">
                {formatRelativeTime(lastConnectionTest.testedAt)}
              </span>
            </div>
            <p className="text-slate-300 leading-relaxed">{lastConnectionTest.summary}</p>
            {lastConnectionTest.sttEndpoint && (
              <div className="pt-1 border-t border-white/[0.05] space-y-1 font-mono text-[10.5px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-400 truncate">
                    {settings.splitEndpoints ? 'STT: ' : 'API: '}
                    {lastConnectionTest.sttEndpoint.url}
                  </span>
                  <span
                    className={
                      lastConnectionTest.sttEndpoint.ok
                        ? 'text-emerald-400 shrink-0'
                        : 'text-amber-300 shrink-0'
                    }
                  >
                    {lastConnectionTest.sttEndpoint.ok
                      ? `${lastConnectionTest.sttEndpoint.latencyMs}ms`
                      : lastConnectionTest.sttEndpoint.mixedContentBlocked
                        ? 'HTTPS 預覽'
                        : '未回應'}
                  </span>
                </div>
                {settings.splitEndpoints && lastConnectionTest.ttsEndpoint && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400 truncate">
                      TTS: {lastConnectionTest.ttsEndpoint.url}
                    </span>
                    <span
                      className={
                        lastConnectionTest.ttsEndpoint.ok
                          ? 'text-emerald-400 shrink-0'
                          : 'text-amber-300 shrink-0'
                      }
                    >
                      {lastConnectionTest.ttsEndpoint.ok
                        ? `${lastConnectionTest.ttsEndpoint.latencyMs}ms`
                        : lastConnectionTest.ttsEndpoint.mixedContentBlocked
                          ? 'HTTPS 預覽'
                          : '未回應'}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Section 2: Active Models Selection */}
      <section className="rounded-2xl bg-[#141822] border border-white/[0.07] p-3.5 space-y-3.5">
        <div className="flex items-center gap-1.5">
          <Cpu className="w-4 h-4 text-sky-400" />
          <h2 className="text-[14px] font-semibold text-slate-100">本機載入模型選擇</h2>
        </div>

        {/* STT Models */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11.5px]">
            <span className="inline-flex items-center gap-1 font-medium text-teal-300">
              <Mic className="w-3.5 h-3.5" />
              STT 語音轉錄模型
            </span>
            <span className="font-mono text-[10.5px] text-slate-500">同步至頂部狀態列</span>
          </div>

          <div className="space-y-1.5">
            {STT_MODELS.map((m) => {
              const selected = settings.activeSttModel === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    updateSettings({ activeSttModel: m.id });
                    haptic(6);
                    pushToast({ tone: 'info', message: `已切換 STT 模型：${m.shortName}`, durationMs: 1800 });
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border transition active:scale-[0.99] ${
                    selected
                      ? 'bg-teal-400/10 border-teal-400/40'
                      : 'bg-[#191F2D] border-white/[0.06] hover:border-white/[0.13]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-slate-100">{m.shortName}</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300">
                        {m.quantization}
                      </span>
                      {selected && <Check className="w-3.5 h-3.5 text-teal-300" />}
                    </div>
                  </div>
                  <p className="text-[10.5px] font-mono text-slate-400 mt-0.5">
                    {m.sizeLabel} · {m.ramLabel} · <span className="font-sans">{m.languages}</span>
                  </p>
                </button>
              );
            })}

            {remoteStt.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => updateSettings({ activeSttModel: id })}
                className={`w-full text-left px-3 py-2 rounded-xl border font-mono text-[12px] ${
                  settings.activeSttModel === id
                    ? 'bg-teal-400/12 border-teal-400/40 text-teal-200'
                    : 'bg-[#191F2D] border-white/[0.06] text-slate-300'
                }`}
              >
                {id} <span className="text-[10px] text-emerald-400">(Termux)</span>
              </button>
            ))}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!customSttInput.trim()) return;
                updateSettings({ activeSttModel: customSttInput.trim() });
                pushToast({ tone: 'success', message: `已套用自訂 STT 模型：${customSttInput.trim()}` });
                setCustomSttInput('');
              }}
              className="flex gap-1.5 pt-0.5"
            >
              <input
                type="text"
                value={customSttInput}
                onChange={(e) => setCustomSttInput(e.target.value)}
                placeholder="自訂 STT 模型名稱（如 ggml-small.bin）"
                className="flex-1 h-9 px-2.5 rounded-lg bg-[#0C1018] border border-white/[0.08] font-mono text-[11.5px] text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-teal-400/50"
              />
              <button
                type="submit"
                disabled={!customSttInput.trim()}
                className="px-3 h-9 rounded-lg bg-white/[0.07] text-[11.5px] font-medium text-slate-200 disabled:opacity-40"
              >
                套用
              </button>
            </form>
          </div>
        </div>

        {/* TTS Models */}
        <div className="space-y-2 pt-2 border-t border-white/[0.06]">
          <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-sky-300">
            <Volume2 className="w-3.5 h-3.5" />
            TTS 語音合成模型
          </span>

          <div className="space-y-1.5">
            {TTS_MODELS.map((m) => {
              const selected = settings.activeTtsModel === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    updateSettings({ activeTtsModel: m.id });
                    haptic(6);
                    pushToast({ tone: 'info', message: `已切換 TTS 模型：${m.shortName}`, durationMs: 1800 });
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border transition active:scale-[0.99] ${
                    selected
                      ? 'bg-sky-400/10 border-sky-400/40'
                      : 'bg-[#191F2D] border-white/[0.06] hover:border-white/[0.13]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-slate-100">{m.shortName}</span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-300">
                        {m.quantization}
                      </span>
                      {selected && <Check className="w-3.5 h-3.5 text-sky-300" />}
                    </div>
                  </div>
                  <p className="text-[10.5px] font-mono text-slate-400 mt-0.5">
                    {m.sizeLabel} · {m.ramLabel} · <span className="font-sans">{m.languages}</span>
                  </p>
                </button>
              );
            })}

            {remoteTts.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => updateSettings({ activeTtsModel: id })}
                className={`w-full text-left px-3 py-2 rounded-xl border font-mono text-[12px] ${
                  settings.activeTtsModel === id
                    ? 'bg-sky-400/12 border-sky-400/40 text-sky-200'
                    : 'bg-[#191F2D] border-white/[0.06] text-slate-300'
                }`}
              >
                {id} <span className="text-[10px] text-emerald-400">(Termux)</span>
              </button>
            ))}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!customTtsInput.trim()) return;
                updateSettings({ activeTtsModel: customTtsInput.trim() });
                pushToast({ tone: 'success', message: `已套用自訂 TTS 模型：${customTtsInput.trim()}` });
                setCustomTtsInput('');
              }}
              className="flex gap-1.5 pt-0.5"
            >
              <input
                type="text"
                value={customTtsInput}
                onChange={(e) => setCustomTtsInput(e.target.value)}
                placeholder="自訂 TTS 模型名稱（如 fish-speech-1.5）"
                className="flex-1 h-9 px-2.5 rounded-lg bg-[#0C1018] border border-white/[0.08] font-mono text-[11.5px] text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-sky-400/50"
              />
              <button
                type="submit"
                disabled={!customTtsInput.trim()}
                className="px-3 h-9 rounded-lg bg-white/[0.07] text-[11.5px] font-medium text-slate-200 disabled:opacity-40"
              >
                套用
              </button>
            </form>
          </div>
        </div>
      </section>

      {/* Section 3: Model Storage Path Hints & Termux Command */}
      <section className="rounded-2xl bg-[#141822] border border-white/[0.07] p-3.5 space-y-3">
        <div className="flex items-center gap-1.5">
          <FolderCog className="w-4 h-4 text-amber-300" />
          <h2 className="text-[14px] font-semibold text-slate-100">Android 模型存放路徑提示</h2>
        </div>

        <div className="space-y-2.5">
          <div className="space-y-1">
            <label className="text-[11px] text-slate-400">STT 模型目錄（Whisper / SenseVoice）</label>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={settings.sttModelDir}
                onChange={(e) => updateSettings({ sttModelDir: e.target.value })}
                className="flex-1 h-9 px-2.5 rounded-lg bg-[#0C1018] border border-white/[0.09] font-mono text-[11.5px] text-slate-200 focus:outline-none focus:border-teal-400/50"
              />
              <button
                type="button"
                onClick={() => void handleCopy('sttDir', settings.sttModelDir, 'STT 模型路徑')}
                aria-label="複製 STT 模型路徑"
                className="w-9 h-9 rounded-lg bg-white/[0.06] flex items-center justify-center text-slate-300 hover:bg-white/[0.12] shrink-0"
              >
                {copiedKey === 'sttDir' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] text-slate-400">TTS 模型目錄（Kokoro / CosyVoice / Piper）</label>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={settings.ttsModelDir}
                onChange={(e) => updateSettings({ ttsModelDir: e.target.value })}
                className="flex-1 h-9 px-2.5 rounded-lg bg-[#0C1018] border border-white/[0.09] font-mono text-[11.5px] text-slate-200 focus:outline-none focus:border-sky-400/50"
              />
              <button
                type="button"
                onClick={() => void handleCopy('ttsDir', settings.ttsModelDir, 'TTS 模型路徑')}
                aria-label="複製 TTS 模型路徑"
                className="w-9 h-9 rounded-lg bg-white/[0.06] flex items-center justify-center text-slate-300 hover:bg-white/[0.12] shrink-0"
              >
                {copiedKey === 'ttsDir' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          </div>

          {/* Termux quick-start command */}
          <div className="rounded-xl bg-[#0A0E15] border border-white/[0.07] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-300">
                <Terminal className="w-3.5 h-3.5 text-teal-400" />
                Termux 本地服務快速啟動指令
              </span>
              <button
                type="button"
                onClick={() => void handleCopy('termux', TERMUX_START_COMMAND, 'Termux 啟動指令')}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/[0.07] text-[10.5px] text-slate-200 hover:bg-white/[0.14]"
              >
                {copiedKey === 'termux' ? (
                  <Check className="w-3 h-3 text-emerald-400" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                複製
              </button>
            </div>
            <pre className="text-[10.5px] font-mono text-teal-200/85 overflow-x-auto leading-relaxed whitespace-pre">
              {TERMUX_START_COMMAND}
            </pre>
            <p className="text-[10.5px] text-slate-500">
              提示：需先在 Termux 執行 <code className="font-mono text-slate-400">termux-setup-storage</code>{' '}
              授權存取 <code className="font-mono text-slate-400">/sdcard/VoiceStudio/</code>，範本腳本位於專案{' '}
              <code className="font-mono text-slate-400">scripts/termux_server.py</code>。
            </p>
          </div>
        </div>
      </section>

      {/* Section 4: Android WebView Bridge Inspector */}
      <section className="rounded-2xl bg-[#141822] border border-white/[0.07] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Smartphone className="w-4 h-4 text-teal-300" />
            <h2 className="text-[14px] font-semibold text-slate-100">AndroidBridge 接口</h2>
          </div>
          <span
            className={`text-[10.5px] font-mono px-2 py-0.5 rounded-full border ${
              bridgeInfo.available
                ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30'
                : 'bg-white/[0.05] text-slate-400 border-white/[0.08]'
            }`}
          >
            {bridgeInfo.available
              ? `已掛載 ${bridgeInfo.version ? `v${bridgeInfo.version}` : ''}`
              : '未注入（瀏覽器模式）'}
          </span>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {BRIDGE_METHOD_NAMES.map((fn) => {
            const exists = bridgeInfo.methods.includes(fn);
            return (
              <span
                key={fn}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-mono text-[10.5px] border ${
                  exists
                    ? 'bg-emerald-500/10 border-emerald-400/25 text-emerald-200'
                    : 'bg-[#0C1018] border-white/[0.06] text-slate-500'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${exists ? 'bg-emerald-400' : 'bg-slate-600'}`}
                />
                {fn}()
              </span>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => setBridgeSheetOpen(true)}
          className="w-full h-9 rounded-xl bg-white/[0.05] border border-white/[0.09] text-[12px] font-medium text-slate-200 flex items-center justify-center gap-1.5 hover:bg-white/[0.10] transition"
        >
          <Code2 className="w-3.5 h-3.5 text-teal-300" />
          檢視 Kotlin WebView 封裝接口規格
        </button>
      </section>

      {/* Section 5: Preferences & IndexedDB Data Management */}
      <section className="rounded-2xl bg-[#141822] border border-white/[0.07] p-3.5 space-y-3">
        <div className="flex items-center gap-1.5">
          <Database className="w-4 h-4 text-slate-300" />
          <h2 className="text-[14px] font-semibold text-slate-100">本機儲存與操作偏好</h2>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3 py-1">
            <div>
              <p className="text-[12.5px] text-slate-200">模擬模式顯示「系統語音朗讀」按鈕</p>
              <p className="text-[11px] text-slate-500">輔助使用裝置內建 Web Speech 朗讀 TTS 文字</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.useSystemSpeechPreviewInMock}
              onClick={() =>
                updateSettings({
                  useSystemSpeechPreviewInMock: !settings.useSystemSpeechPreviewInMock,
                })
              }
              className={`relative inline-flex w-10 h-5.5 rounded-full shrink-0 transition-colors ${
                settings.useSystemSpeechPreviewInMock ? 'bg-sky-400' : 'bg-slate-700'
              }`}
            >
              <span
                className={`absolute top-[3px] w-4 h-4 rounded-full bg-[#091114] shadow transition-transform ${
                  settings.useSystemSpeechPreviewInMock ? 'translate-x-[21px]' : 'translate-x-[3px]'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 py-1 border-t border-white/[0.05]">
            <div>
              <p className="text-[12.5px] text-slate-200">觸控震動回饋（Haptics）</p>
              <p className="text-[11px] text-slate-500">優先透過 AndroidBridge.vibrate() 觸發微震</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.hapticFeedback}
              onClick={() => updateSettings({ hapticFeedback: !settings.hapticFeedback })}
              className={`relative inline-flex w-10 h-5.5 rounded-full shrink-0 transition-colors ${
                settings.hapticFeedback ? 'bg-teal-400' : 'bg-slate-700'
              }`}
            >
              <span
                className={`absolute top-[3px] w-4 h-4 rounded-full bg-[#091114] shadow transition-transform ${
                  settings.hapticFeedback ? 'translate-x-[21px]' : 'translate-x-[3px]'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Storage Metrics */}
        <div className="grid grid-cols-3 gap-2 pt-1">
          <div className="rounded-xl bg-[#0C1018] border border-white/[0.06] p-2.5 text-center">
            <p className="font-mono text-[15px] font-semibold text-teal-300">
              {storageStats.sttCount}
            </p>
            <p className="text-[10.5px] text-slate-500 mt-0.5">轉錄專案</p>
          </div>
          <div className="rounded-xl bg-[#0C1018] border border-white/[0.06] p-2.5 text-center">
            <p className="font-mono text-[15px] font-semibold text-sky-300">
              {storageStats.ttsCount}
            </p>
            <p className="text-[10.5px] text-slate-500 mt-0.5">合成專案</p>
          </div>
          <div className="rounded-xl bg-[#0C1018] border border-white/[0.06] p-2.5 text-center">
            <p className="font-mono text-[15px] font-semibold text-slate-100">
              {formatBytes(storageStats.estimatedBytes)}
            </p>
            <p className="text-[10.5px] text-slate-500 mt-0.5">
              {storageStats.clonedVoiceCount} 克隆音色
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={() => void restoreDemoData()}
            className="h-10 rounded-xl bg-white/[0.06] border border-white/[0.09] text-slate-200 text-[12px] font-medium inline-flex items-center justify-center gap-1.5 hover:bg-white/[0.11] active:scale-[0.98] transition"
          >
            <RotateCcw className="w-3.5 h-3.5 text-teal-300" />
            還原示範數據
          </button>
          <button
            type="button"
            onClick={() => setWipeConfirmOpen(true)}
            className="h-10 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-300 text-[12px] font-medium inline-flex items-center justify-center gap-1.5 hover:bg-rose-500/18 active:scale-[0.98] transition"
          >
            <Trash2 className="w-3.5 h-3.5" />
            清除全部資料
          </button>
        </div>
      </section>

      {/* Local-First Privacy Footer */}
      <footer className="rounded-2xl bg-[#0F141D] border border-white/[0.05] px-4 py-3 flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
        <div className="text-[11px] text-slate-400 leading-relaxed">
          <p className="font-medium text-slate-300">VoiceStudio Local · 純本地端架構</p>
          <p className="mt-0.5">
            免登入、免註冊、無雲端 API Key。所有音訊、SRT 字幕、克隆參考樣本與設定值均完整保存在您裝置的 IndexedDB / LocalStorage 中。
          </p>
        </div>
      </footer>

      {/* Kotlin Bridge Specification Sheet */}
      <BottomSheet
        open={bridgeSheetOpen}
        onClose={() => setBridgeSheetOpen(false)}
        title="window.AndroidBridge 規格"
        subtitle="供 Android APK WebView 封裝對接（Kotlin 範例）"
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11.5px] text-slate-400">
              完整文件請見 <code className="font-mono text-teal-300">docs/ANDROID_INTEGRATION.md</code>
            </span>
            <button
              type="button"
              onClick={() => void handleCopy('kotlin', KOTLIN_BRIDGE_SNIPPET, 'Kotlin Bridge 範本')}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.08] text-[11px] text-slate-100"
            >
              {copiedKey === 'kotlin' ? (
                <Check className="w-3 h-3 text-emerald-400" />
              ) : (
                <Copy className="w-3 h-3" />
              )}
              複製程式碼
            </button>
          </div>
          <pre className="p-3 rounded-xl bg-[#0A0E15] border border-white/[0.08] font-mono text-[10.5px] leading-relaxed text-slate-200 overflow-x-auto">
            {KOTLIN_BRIDGE_SNIPPET}
          </pre>
        </div>
      </BottomSheet>

      {/* Confirm Wipe Local Data Sheet */}
      <BottomSheet
        open={wipeConfirmOpen}
        onClose={() => setWipeConfirmOpen(false)}
        title="確定要清除所有本機資料？"
        subtitle="此操作無法復原，建議先於「專案紀錄」備份 JSON"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-[12px] text-rose-200">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              將會刪除本機 IndexedDB 中的 {storageStats.totalProjects} 筆專案紀錄、
              {storageStats.audioBlobCount} 份音訊檔案與 {storageStats.clonedVoiceCount} 組自訂克隆音色。引擎連線設定會保留。
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setWipeConfirmOpen(false)}
              className="h-11 rounded-xl bg-white/[0.07] text-slate-200 text-[13px] font-medium"
            >
              取消
            </button>
            <button
              type="button"
              onClick={async () => {
                await wipeAllData();
                setWipeConfirmOpen(false);
              }}
              className="h-11 rounded-xl bg-rose-500 text-white text-[13px] font-semibold hover:bg-rose-400 transition"
            >
              確認全部清除
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
};
