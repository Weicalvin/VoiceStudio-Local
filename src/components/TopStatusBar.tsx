import React from 'react';
import { AudioWaveform, Check, Loader2, Mic, ShieldCheck, Volume2 } from 'lucide-react';
import { useStudioStore } from '../hooks/useStudioStore';
import { getShortModelName } from '../lib/constants';
import { BrandIcon } from './BrandIcon';

export const TopStatusBar: React.FC = () => {
  const { connectionState, settings, setActiveTab, runConnectionTest, lastSavedAt } = useStudioStore();
  const [recentlySaved, setRecentlySaved] = React.useState(false);

  React.useEffect(() => {
    if (!lastSavedAt) return;
    setRecentlySaved(true);
    const t = window.setTimeout(() => setRecentlySaved(false), 1800);
    return () => window.clearTimeout(t);
  }, [lastSavedAt]);

  const statusMeta = (() => {
    switch (connectionState) {
      case 'connected-http':
        return {
          label: '已連線',
          dotClass: 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]',
          pillClass: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
          title: '本地 Termux HTTP API 已連線',
        };
      case 'connected-bridge':
        return {
          label: 'Bridge 已連線',
          dotClass: 'bg-teal-400 shadow-[0_0_8px_rgba(45,212,191,0.75)]',
          pillClass: 'border-teal-400/30 bg-teal-400/10 text-teal-200',
          title: 'Android WebView Bridge 已連線',
        };
      case 'checking':
        return {
          label: '偵測中',
          dotClass: 'bg-sky-400',
          pillClass: 'border-sky-400/25 bg-sky-400/10 text-sky-300',
          title: '正在偵測本地語音引擎…',
        };
      case 'offline':
        return {
          label: '未連線',
          dotClass: 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.65)]',
          pillClass: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
          title: '本地 HTTP 服務未回應，點擊重測',
        };
      case 'mock':
      default:
        return {
          label: '模擬模式',
          dotClass: 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.65)]',
          pillClass: 'border-amber-400/30 bg-amber-400/10 text-amber-200',
          title: '內建離線模擬模式（可完整操作測試 UI）',
        };
    }
  })();

  const sttShort = getShortModelName(settings.activeSttModel, 'stt');
  const ttsShort = getShortModelName(settings.activeTtsModel, 'tts');

  return (
    <header className="sticky top-0 z-30 pt-safe bg-[#0D1017]/92 backdrop-blur-xl border-b border-white/[0.07]">
      {/* Primary row: Brand + Live engine status lamp */}
      <div className="flex items-center justify-between gap-2 px-4 h-[52px]">
        <div className="flex items-center gap-2.5 min-w-0">
          <BrandIcon className="w-7 h-7 shrink-0" />
          <div className="min-w-0 flex items-center gap-1.5">
            <span className="font-semibold tracking-tight text-[15px] text-slate-100 truncate">
              VoiceStudio
            </span>
            <span className="text-[10px] font-mono font-medium uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-white/[0.06] text-slate-400 border border-white/[0.06] shrink-0">
              Local
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {recentlySaved ? (
            <span
              className="inline-flex items-center gap-1 text-[11px] text-teal-300/90 px-2 py-0.5 rounded-full bg-teal-400/10 border border-teal-400/20 transition-opacity"
              aria-live="polite"
            >
              <Check className="w-3 h-3" />
              已存本機
            </span>
          ) : (
            <span
              className="hidden min-[380px]:inline-flex items-center gap-1 text-[11px] text-slate-400"
              title="純本地端運行，資料僅存於本機瀏覽器/裝置"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-slate-500" />
              <span>離線隱私</span>
            </span>
          )}

          <button
            type="button"
            onClick={() => void runConnectionTest(false)}
            title={statusMeta.title}
            aria-label={`本地引擎狀態：${statusMeta.label}，點擊測試連線`}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-medium border transition active:scale-95 ${statusMeta.pillClass}`}
          >
            {connectionState === 'checking' ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <span className={`w-2 h-2 rounded-full ${statusMeta.dotClass}`} />
            )}
            <span>{statusMeta.label}</span>
          </button>
        </div>
      </div>

      {/* Compact active models telemetry bar */}
      <button
        type="button"
        onClick={() => setActiveTab('settings')}
        className="w-full flex items-center justify-between gap-2 px-4 py-1.5 bg-[#0A0D13]/90 border-t border-white/[0.04] text-[11px] hover:bg-white/[0.03] transition text-left"
        title="點擊前往引擎設定切換 STT / TTS 模型"
      >
        <div className="flex items-center gap-2 min-w-0 overflow-x-auto no-scrollbar">
          <span className="inline-flex items-center gap-1 text-slate-300 shrink-0">
            <Mic className="w-3 h-3 text-teal-400 shrink-0" />
            <span className="text-slate-500 font-mono text-[10px]">STT</span>
            <span className="font-mono text-[10.5px] text-slate-200 truncate max-w-[125px]">
              {sttShort}
            </span>
          </span>

          <span className="text-slate-700 shrink-0">|</span>

          <span className="inline-flex items-center gap-1 text-slate-300 shrink-0">
            <Volume2 className="w-3 h-3 text-sky-400 shrink-0" />
            <span className="text-slate-500 font-mono text-[10px]">TTS</span>
            <span className="font-mono text-[10.5px] text-slate-200 truncate max-w-[125px]">
              {ttsShort}
            </span>
          </span>
        </div>

        <span className="inline-flex items-center gap-0.5 text-[10px] font-mono text-slate-500 shrink-0">
          <AudioWaveform className="w-3 h-3 text-slate-600" />
          {settings.splitEndpoints
            ? `${settings.sttPort}/${settings.ttsPort}`
            : `:${settings.unifiedPort}`}
        </span>
      </button>
    </header>
  );
};
