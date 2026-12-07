import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eraser,
  FileAudio,
  Loader2,
  Mic,
  Plus,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Upload,
  UserCheck,
  Volume2,
  Wand2,
} from 'lucide-react';
import type { InferenceProgress, TtsProjectRecord, VoiceProfile } from '../../types/studio';
import { useStudioStore } from '../../hooks/useStudioStore';
import { useAudioRecorder } from '../../hooks/useAudioRecorder';
import {
  ACCEPTED_AUDIO_EXTENSIONS,
  TTS_SAMPLE_PROMPTS,
  getShortModelName,
} from '../../lib/constants';
import {
  convertAudioBlobToFormat,
  decodeAudioMetadata,
  estimateSpeechDuration,
  synthesizeCadenceWav,
} from '../../lib/audio';
import {
  copyTextToClipboard,
  formatBytes,
  formatDuration,
  formatRelativeTime,
  generateId,
  sanitizeFileName,
} from '../../lib/format';
import { exportBlobFile } from '../../lib/download';
import { runSynthesis } from '../../services/engineClient';
import { WaveformPlayer } from '../WaveformPlayer';
import { TtsWaveformSkeleton } from '../SkeletonLoaders';
import { BottomSheet } from '../BottomSheet';

const MAX_TTS_CHARS = 1200;

export const TtsTab: React.FC = () => {
  const {
    projects,
    activeTtsId,
    setActiveTtsId,
    allVoices,
    addCustomVoice,
    deleteCustomVoice,
    settings,
    saveTtsProject,
    loadAudioBlob,
    pushToast,
    haptic,
  } = useStudioStore();

  const ttsProjects = useMemo(
    () => projects.filter((p): p is TtsProjectRecord => p.kind === 'tts'),
    [projects]
  );

  const activeRecord = useMemo(
    () => ttsProjects.find((p) => p.id === activeTtsId) ?? ttsProjects[0] ?? null,
    [ttsProjects, activeTtsId]
  );

  // Composer state
  const [text, setText] = useState<string>(TTS_SAMPLE_PROMPTS[0].text);
  const [selectedVoiceId, setSelectedVoiceId] = useState<string>('zh-tw-chenxi');
  const [speed, setSpeed] = useState<number>(1.0);
  const [pitch, setPitch] = useState<number>(0);

  // Inference state
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState<InferenceProgress | null>(null);
  const [exportingFmt, setExportingFmt] = useState<'wav' | 'mp3' | null>(null);
  const [previewingVoiceId, setPreviewingVoiceId] = useState<string | null>(null);
  const [isSpeakingSystem, setIsSpeakingSystem] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  // Active generated audio blob
  const [activeAudioBlob, setActiveAudioBlob] = useState<Blob | null>(null);

  // Voice cloning modal state
  const [cloneSheetOpen, setCloneSheetOpen] = useState(false);
  const [cloneName, setCloneName] = useState('');
  const [cloneLang, setCloneLang] = useState<'zh-TW' | 'en' | 'ja'>('zh-TW');
  const [cloneRef, setCloneRef] = useState<{
    blob: Blob;
    fileName: string;
    durationSec: number;
    peaks: number[];
  } | null>(null);
  const cloneFileInputRef = useRef<HTMLInputElement | null>(null);
  const cloneRecorder = useAudioRecorder();

  const selectedVoice = useMemo(
    () => allVoices.find((v) => v.id === selectedVoiceId) ?? allVoices[0],
    [allVoices, selectedVoiceId]
  );

  // Sync audio blob & composer values when switching active TTS record (e.g. opened from ProjectsTab)
  const lastSyncedTtsIdRef = useRef<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (!activeRecord) {
      setActiveAudioBlob(null);
      return;
    }
    if (lastSyncedTtsIdRef.current !== activeRecord.id) {
      lastSyncedTtsIdRef.current = activeRecord.id;
      setText(activeRecord.text);
      if (allVoices.some((v) => v.id === activeRecord.voiceId)) {
        setSelectedVoiceId(activeRecord.voiceId);
      }
      setSpeed(activeRecord.speed);
      setPitch(activeRecord.pitch);
    }
    if (!activeRecord.audioId) {
      setActiveAudioBlob(null);
      return;
    }
    void loadAudioBlob(activeRecord.audioId).then((blob) => {
      if (alive) setActiveAudioBlob(blob);
    });
    return () => {
      alive = false;
    };
  }, [activeRecord, allVoices, loadAudioBlob]);

  // Cleanup Web Speech & preview audio on unmount
  useEffect(() => {
    return () => {
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const estimatedSec = useMemo(() => estimateSpeechDuration(text, speed), [text, speed]);

  const handleLoadRecordIntoComposer = useCallback(
    (rec: TtsProjectRecord) => {
      setActiveTtsId(rec.id);
      setText(rec.text);
      if (allVoices.some((v) => v.id === rec.voiceId)) {
        setSelectedVoiceId(rec.voiceId);
      }
      setSpeed(rec.speed);
      setPitch(rec.pitch);
      haptic(8);
    },
    [allVoices, setActiveTtsId, haptic]
  );

  const handlePreviewVoice = useCallback(
    async (voice: VoiceProfile, e: React.MouseEvent) => {
      e.stopPropagation();
      haptic(8);

      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
        previewAudioRef.current = null;
      }
      if (previewingVoiceId === voice.id) {
        setPreviewingVoiceId(null);
        return;
      }

      setPreviewingVoiceId(voice.id);
      let blob: Blob | null = null;
      if (voice.isCustomClone && voice.refAudioId) {
        blob = await loadAudioBlob(voice.refAudioId);
      }
      if (!blob) {
        const sample = synthesizeCadenceWav({
          text: `你好，我是${voice.name}。`,
          durationSec: 1.8,
          basePitchHz: voice.basePitchHz,
          speed: 1.0,
        });
        blob = sample.blob;
      }

      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      previewAudioRef.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setPreviewingVoiceId((cur) => (cur === voice.id ? null : cur));
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        setPreviewingVoiceId((cur) => (cur === voice.id ? null : cur));
      };
      void audio.play().catch(() => {
        URL.revokeObjectURL(url);
        setPreviewingVoiceId(null);
      });
    },
    [haptic, loadAudioBlob, previewingVoiceId]
  );

  const handleToggleSystemSpeech = useCallback(
    (content: string, lang: 'zh-TW' | 'en' | 'ja', rate: number, semitones: number) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        pushToast({ tone: 'warning', message: '目前瀏覽器不支援系統語音朗讀 API' });
        return;
      }
      const synth = window.speechSynthesis;
      if (isSpeakingSystem) {
        synth.cancel();
        setIsSpeakingSystem(false);
        return;
      }
      synth.cancel();
      const utter = new SpeechSynthesisUtterance(content);
      utter.lang = lang === 'en' ? 'en-US' : lang === 'ja' ? 'ja-JP' : 'zh-TW';
      utter.rate = Math.max(0.5, Math.min(2.0, rate));
      utter.pitch = Math.max(0.5, Math.min(2.0, 1 + semitones / 16));
      utter.onstart = () => setIsSpeakingSystem(true);
      utter.onend = () => setIsSpeakingSystem(false);
      utter.onerror = () => setIsSpeakingSystem(false);
      synth.speak(utter);
      haptic(8);
    },
    [isSpeakingSystem, pushToast, haptic]
  );

  const handleGenerate = useCallback(async () => {
    const trimmed = text.trim();
    if (!trimmed) {
      pushToast({ tone: 'warning', message: '請先輸入欲轉換為語音的文字內容' });
      return;
    }
    if (!selectedVoice || isGenerating) return;

    haptic(14);
    const controller = new AbortController();
    abortRef.current = controller;
    setIsGenerating(true);
    setProgress({ stage: '初始化 TTS 引擎', detail: selectedVoice.name, percent: 10 });

    try {
      const refBlob =
        selectedVoice.isCustomClone && selectedVoice.refAudioId
          ? (await loadAudioBlob(selectedVoice.refAudioId)) ?? undefined
          : undefined;

      const res = await runSynthesis({
        text: trimmed,
        voice: selectedVoice,
        referenceAudioBlob: refBlob,
        speed,
        pitch,
        settings,
        onProgress: setProgress,
        signal: controller.signal,
      });

      const now = Date.now();
      const shortPreview = trimmed.replace(/\s+/g, ' ').slice(0, 18);
      const title = `${selectedVoice.name} · ${shortPreview}${trimmed.length > 18 ? '…' : ''}`;
      const audioId = generateId('aud_tts');

      const record: TtsProjectRecord = {
        id: generateId('tts'),
        kind: 'tts',
        title,
        createdAt: now,
        updatedAt: now,
        modelName: settings.activeTtsModel,
        voiceId: selectedVoice.id,
        voiceName: selectedVoice.name,
        isClonedVoice: selectedVoice.isCustomClone,
        language: selectedVoice.language,
        text: trimmed,
        speed,
        pitch,
        durationSec: res.durationSec,
        audioId,
        audioMimeType: res.mimeType,
        audioSizeBytes: res.audioBlob.size,
        peaks: res.peaks,
        engineUsed: res.engineUsed,
      };

      await saveTtsProject(record, res.audioBlob);
      setActiveAudioBlob(res.audioBlob);

      pushToast({
        tone: 'success',
        message: res.fallbackReason
          ? `語音已合成（${res.durationSec.toFixed(1)}s）· ${res.fallbackReason}`
          : `語音合成完成（${res.durationSec.toFixed(1)}s）並已儲存至本機`,
        durationMs: 3600,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        pushToast({ tone: 'info', message: '已取消語音合成' });
      } else {
        pushToast({
          tone: 'error',
          message: `合成失敗：${err instanceof Error ? err.message : '未知錯誤'}`,
        });
      }
    } finally {
      setIsGenerating(false);
      setProgress(null);
      abortRef.current = null;
    }
  }, [text, selectedVoice, isGenerating, haptic, loadAudioBlob, speed, pitch, settings, saveTtsProject, pushToast]);

  const handleExportAudio = useCallback(
    async (format: 'wav' | 'mp3') => {
      if (!activeRecord || !activeAudioBlob || exportingFmt) return;
      setExportingFmt(format);
      haptic(12);

      try {
        const converted = await convertAudioBlobToFormat(activeAudioBlob, format);
        const fileName = `${sanitizeFileName(activeRecord.title, 'voicestudio_tts')}.${format}`;
        const res = await exportBlobFile(converted, fileName);
        pushToast({
          tone: 'success',
          message:
            res.via === 'android-bridge'
              ? `已透過 Android 原生介面匯出 ${res.fileName}`
              : `已匯出音訊檔 ${res.fileName}（${formatBytes(converted.size)}）`,
        });
      } catch (err) {
        pushToast({
          tone: 'error',
          message: `匯出 ${format.toUpperCase()} 失敗：${err instanceof Error ? err.message : '編碼錯誤'}`,
        });
      } finally {
        setExportingFmt(null);
      }
    },
    [activeRecord, activeAudioBlob, exportingFmt, haptic, pushToast]
  );

  // Voice clone sheet handlers
  const handlePickCloneFile = useCallback(
    async (file: File | null | undefined) => {
      if (!file) return;
      const meta = await decodeAudioMetadata(file);
      setCloneRef({
        blob: file,
        fileName: file.name,
        durationSec: meta.durationSec,
        peaks: meta.peaks,
      });
      if (!cloneName.trim()) {
        setCloneName(file.name.replace(/\.[^.]+$/, '').slice(0, 18));
      }
      haptic(10);
    },
    [cloneName, haptic]
  );

  const handleSaveCloneVoice = useCallback(async () => {
    if (!cloneName.trim() || !cloneRef) {
      pushToast({ tone: 'warning', message: '請輸入音色名稱並上傳或錄製參考音訊' });
      return;
    }
    const now = Date.now();
    const refAudioId = generateId('ref_aud');
    const newVoice: VoiceProfile = {
      id: generateId('clone'),
      name: cloneName.trim(),
      label: `克隆音色 · 參考樣本 ${cloneRef.durationSec.toFixed(1)}s`,
      language: cloneLang,
      gender: 'neutral',
      style: '零樣本克隆',
      description: `參考檔案：${cloneRef.fileName}`,
      basePitchHz: 168 + (cloneName.trim().charCodeAt(0) % 70),
      isCustomClone: true,
      refAudioId,
      refFileName: cloneRef.fileName,
      refDurationSec: cloneRef.durationSec,
      createdAt: now,
    };

    await addCustomVoice(newVoice, cloneRef.blob);
    setSelectedVoiceId(newVoice.id);
    setCloneSheetOpen(false);
    setCloneName('');
    setCloneRef(null);
    cloneRecorder.cancelRecording();
  }, [cloneName, cloneRef, cloneLang, addCustomVoice, pushToast, cloneRecorder]);

  const speedPct = ((speed - 0.5) / 1.5) * 100;
  const pitchPct = ((pitch + 12) / 24) * 100;
  const systemSpeechSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;

  return (
    <div className="px-4 pt-3.5 pb-6 space-y-4">
      {/* Hidden input for voice cloning reference audio */}
      <input
        ref={cloneFileInputRef}
        type="file"
        accept={ACCEPTED_AUDIO_EXTENSIONS}
        className="hidden"
        onChange={(e) => {
          void handlePickCloneFile(e.target.files?.[0]);
          e.currentTarget.value = '';
        }}
      />

      {/* Section 1: Script Input Card */}
      <section
        aria-label="語音合成文字輸入"
        className="rounded-2xl bg-[#141822] border border-white/[0.07] p-3.5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-[14.5px] font-semibold text-slate-100 flex items-center gap-1.5">
            <span>文字轉語音</span>
            <span className="text-[10.5px] font-mono text-sky-300/90 bg-sky-400/10 border border-sky-400/20 px-1.5 py-0.5 rounded-md">
              TTS
            </span>
          </h1>
          <span className="text-[11px] font-mono text-slate-500 truncate max-w-[165px]">
            {getShortModelName(settings.activeTtsModel, 'tts')}
          </span>
        </div>

        {/* Sample Prompt Chips */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <span className="text-[10.5px] text-slate-500 shrink-0">範例：</span>
          {TTS_SAMPLE_PROMPTS.map((sample) => (
            <button
              key={sample.label}
              type="button"
              onClick={() => {
                setText(sample.text);
                haptic(6);
              }}
              className="px-2.5 py-1 rounded-full text-[11px] bg-[#1A202E] border border-white/[0.07] text-slate-300 hover:border-sky-400/40 hover:text-sky-200 active:scale-95 transition shrink-0"
            >
              {sample.label}
            </button>
          ))}
        </div>

        {/* Textarea */}
        <div className="relative">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, MAX_TTS_CHARS))}
            placeholder="請輸入欲合成的繁體中文、英文或日文內容…"
            rows={4}
            aria-label="語音合成文字輸入框"
            className="w-full rounded-xl bg-[#0C1018] border border-white/[0.08] p-3 text-[13.5px] leading-relaxed text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-sky-400/55 transition resize-y"
          />
          <div className="flex items-center justify-between mt-1.5 px-0.5 text-[11px] text-slate-500 font-mono">
            <span>預估時長 ~{estimatedSec.toFixed(1)}s</span>
            <div className="flex items-center gap-2.5">
              <span>
                {text.length} / {MAX_TTS_CHARS}
              </span>
              {text.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setText('');
                    haptic(6);
                  }}
                  className="inline-flex items-center gap-1 font-sans text-slate-400 hover:text-slate-200 transition"
                >
                  <Eraser className="w-3 h-3" />
                  清除
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Voice Selector & Voice Cloning */}
      <section
        aria-label="語音角色與聲音克隆"
        className="rounded-2xl bg-[#141822] border border-white/[0.07] p-3.5 space-y-3"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[13px] font-semibold text-slate-200">音色角色 / 聲音克隆</h2>
          <button
            type="button"
            onClick={() => {
              setCloneSheetOpen(true);
              haptic(8);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-sky-400/14 border border-sky-400/30 text-sky-200 text-[11.5px] font-medium hover:bg-sky-400/22 active:scale-95 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            克隆音色
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {allVoices.map((voice) => {
            const isSelected = selectedVoice?.id === voice.id;
            const isPreviewing = previewingVoiceId === voice.id;
            return (
              <div
                key={voice.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  setSelectedVoiceId(voice.id);
                  haptic(6);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedVoiceId(voice.id);
                  }
                }}
                className={`relative rounded-xl p-2.5 border text-left cursor-pointer transition active:scale-[0.98] ${
                  isSelected
                    ? 'bg-[#12202E] border-sky-400/50 shadow-[0_0_0_1px_rgba(56,189,248,0.14)]'
                    : 'bg-[#191F2D] border-white/[0.06] hover:border-white/[0.14]'
                }`}
              >
                <div className="flex items-start justify-between gap-1.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1">
                      <span className="text-[13px] font-semibold text-slate-100 truncate">
                        {voice.name}
                      </span>
                      {voice.isCustomClone && (
                        <span className="text-[9.5px] px-1 py-[1px] rounded bg-teal-400/16 text-teal-200 border border-teal-400/25 shrink-0">
                          克隆
                        </span>
                      )}
                    </div>
                    <p className="text-[10.5px] text-slate-400 truncate mt-0.5">{voice.style}</p>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={(e) => void handlePreviewVoice(voice, e)}
                      aria-label={`試聽音色 ${voice.name}`}
                      className={`w-6 h-6 rounded-full flex items-center justify-center transition ${
                        isPreviewing
                          ? 'bg-sky-400 text-[#05121B]'
                          : 'bg-white/[0.07] text-slate-300 hover:bg-sky-400/20 hover:text-sky-200'
                      }`}
                    >
                      {isPreviewing ? (
                        <Square className="w-2.5 h-2.5 fill-current" />
                      ) : (
                        <Volume2 className="w-3 h-3" />
                      )}
                    </button>
                    {voice.isCustomClone && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteCustomVoice(voice.id);
                          if (selectedVoiceId === voice.id) {
                            setSelectedVoiceId('zh-tw-chenxi');
                          }
                        }}
                        aria-label={`刪除克隆音色 ${voice.name}`}
                        className="w-6 h-6 rounded-full flex items-center justify-center text-slate-500 hover:text-rose-300 hover:bg-rose-500/10 transition"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between mt-2 text-[10px] font-mono text-slate-500">
                  <span>{voice.language}</span>
                  <span>
                    {voice.isCustomClone
                      ? `${voice.refDurationSec?.toFixed(1) ?? '6.0'}s 樣本`
                      : voice.gender === 'female'
                        ? '女聲'
                        : '男聲'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Section 3: Speed & Pitch Sliders + Generate CTA */}
      <section
        aria-label="語速與音調調節"
        className="rounded-2xl bg-[#141822] border border-white/[0.07] p-3.5 space-y-3"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[13px] font-semibold text-slate-200">聲學參數微調</h2>
          {(speed !== 1.0 || pitch !== 0) && (
            <button
              type="button"
              onClick={() => {
                setSpeed(1.0);
                setPitch(0);
                haptic(6);
              }}
              className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-sky-200 transition"
            >
              <RotateCcw className="w-3 h-3" />
              重設預設
            </button>
          )}
        </div>

        {/* Speed slider (0.5x ~ 2.0x) */}
        <div className="space-y-0.5">
          <div className="flex items-center justify-between text-[12px]">
            <label htmlFor="tts-speed-slider" className="text-slate-300">
              語速（Speed）
            </label>
            <span className="font-mono tabular-nums text-[12px] font-semibold text-sky-300 bg-sky-400/10 px-2 py-0.5 rounded-md border border-sky-400/20">
              {speed.toFixed(2)}x
            </span>
          </div>
          <input
            id="tts-speed-slider"
            type="range"
            min={0.5}
            max={2.0}
            step={0.05}
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            className="studio-slider"
            style={
              {
                '--slider-pct': `${speedPct}%`,
                '--slider-color': '#38BDF8',
              } as React.CSSProperties
            }
          />
          <div className="flex justify-between text-[10px] font-mono text-slate-500 -mt-1">
            <span>0.5x 慢速</span>
            <span>1.0x 標準</span>
            <span>2.0x 快速</span>
          </div>
        </div>

        {/* Pitch slider (-12 ~ +12 semitones) */}
        <div className="space-y-0.5 pt-1">
          <div className="flex items-center justify-between text-[12px]">
            <label htmlFor="tts-pitch-slider" className="text-slate-300">
              音調（Pitch）
            </label>
            <span className="font-mono tabular-nums text-[12px] font-semibold text-sky-300 bg-sky-400/10 px-2 py-0.5 rounded-md border border-sky-400/20">
              {pitch > 0 ? `+${pitch}` : pitch} st
            </span>
          </div>
          <input
            id="tts-pitch-slider"
            type="range"
            min={-12}
            max={12}
            step={1}
            value={pitch}
            onChange={(e) => setPitch(Number(e.target.value))}
            className="studio-slider"
            style={
              {
                '--slider-pct': `${pitchPct}%`,
                '--slider-color': '#38BDF8',
              } as React.CSSProperties
            }
          />
          <div className="flex justify-between text-[10px] font-mono text-slate-500 -mt-1">
            <span>-12 低沉</span>
            <span>0 原調</span>
            <span>+12 明亮</span>
          </div>
        </div>

        {/* Progress bar or Generate button */}
        {isGenerating && progress ? (
          <div
            className="rounded-xl bg-[#0F1724] border border-sky-400/30 p-3 space-y-2 mt-1"
            role="status"
            aria-live="polite"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[12.5px] font-medium text-sky-200 truncate">{progress.stage}</p>
                <p className="text-[11px] text-slate-400 truncate">{progress.detail}</p>
              </div>
              <span className="font-mono tabular-nums text-[12.5px] font-semibold text-sky-300 shrink-0">
                {progress.percent}%
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-sky-500 to-teal-300 transition-[width] duration-200"
                style={{ width: `${Math.max(8, progress.percent)}%` }}
              />
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="text-[11.5px] text-slate-400 hover:text-rose-300 px-2 py-0.5 rounded"
              >
                取消合成
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={!text.trim()}
            className="w-full h-11 rounded-xl bg-sky-400 text-[#05121B] font-semibold text-[13.5px] flex items-center justify-center gap-2 shadow-[0_6px_20px_rgba(56,189,248,0.28)] hover:bg-sky-300 active:scale-[0.98] transition disabled:opacity-40 disabled:cursor-not-allowed mt-1"
          >
            <Wand2 className="w-4 h-4" />
            生成本地語音（{selectedVoice?.name}）
          </button>
        )}
      </section>

      {/* Section 4: Generated Output Waveform Player & WAV/MP3 Export */}
      {isGenerating ? (
        <TtsWaveformSkeleton />
      ) : activeRecord ? (
        <section
          aria-label="語音合成播放器與匯出"
          className="rounded-2xl bg-[#141822] border border-sky-400/22 p-3.5 space-y-3"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[13.5px] font-semibold text-slate-100 truncate">
                  {activeRecord.title}
                </span>
                {activeRecord.isClonedVoice && (
                  <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-teal-400/14 text-teal-200 border border-teal-400/25">
                    <UserCheck className="w-2.5 h-2.5" />
                    克隆
                  </span>
                )}
                {activeRecord.isDemo && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-400/12 text-amber-300 border border-amber-400/20">
                    示範
                  </span>
                )}
              </div>
              <p className="text-[11px] font-mono text-slate-400 mt-0.5">
                {activeRecord.voiceName} · {activeRecord.speed.toFixed(2)}x ·{' '}
                {activeRecord.pitch >= 0 ? `+${activeRecord.pitch}` : activeRecord.pitch} st ·{' '}
                {formatBytes(activeRecord.audioSizeBytes)}
              </p>
            </div>

            <button
              type="button"
              onClick={async () => {
                const ok = await copyTextToClipboard(activeRecord.text);
                if (ok) {
                  setCopiedId(activeRecord.id);
                  haptic(8);
                  window.setTimeout(() => setCopiedId(null), 1500);
                  pushToast({ tone: 'success', message: '已複製合成文本' });
                }
              }}
              aria-label="複製合成文本"
              className="p-1.5 rounded-lg bg-white/[0.05] text-slate-400 hover:text-slate-100 hover:bg-white/[0.10] transition shrink-0"
            >
              {copiedId === activeRecord.id ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          <WaveformPlayer
            audioBlob={activeAudioBlob}
            peaks={activeRecord.peaks}
            durationHint={activeRecord.durationSec}
            accent="sky"
            showSpeedControl
            label={activeRecord.engineUsed === 'mock' ? '合成音訊波形（離線模擬聲波）' : '本地引擎合成音訊'}
            sublabel={`模型：${getShortModelName(activeRecord.modelName, 'tts')}`}
          />

          <p className="text-[12px] text-slate-400 leading-relaxed bg-[#0E121A] rounded-xl px-3 py-2 border border-white/[0.05]">
            {activeRecord.text}
          </p>

          {/* Optional device system speech read-aloud for mock preview */}
          {activeRecord.engineUsed === 'mock' &&
            settings.useSystemSpeechPreviewInMock &&
            systemSpeechSupported && (
              <button
                type="button"
                onClick={() =>
                  handleToggleSystemSpeech(
                    activeRecord.text,
                    activeRecord.language,
                    activeRecord.speed,
                    activeRecord.pitch
                  )
                }
                className={`w-full h-9 rounded-xl border text-[12px] font-medium flex items-center justify-center gap-1.5 transition active:scale-[0.98] ${
                  isSpeakingSystem
                    ? 'bg-amber-400/18 border-amber-400/35 text-amber-200'
                    : 'bg-white/[0.04] border-white/[0.08] text-slate-300 hover:bg-white/[0.08]'
                }`}
              >
                {isSpeakingSystem ? (
                  <>
                    <Square className="w-3 h-3 fill-current" />
                    停止裝置系統朗讀
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    以裝置內建語音朗讀此句（模擬模式輔助）
                  </>
                )}
              </button>
            )}

          {/* One-tap WAV & MP3 export */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => void handleExportAudio('wav')}
              disabled={!activeAudioBlob || exportingFmt !== null}
              className="h-10 rounded-xl bg-sky-400/14 border border-sky-400/30 text-sky-200 text-[12.5px] font-semibold font-mono flex items-center justify-center gap-1.5 hover:bg-sky-400/24 active:scale-[0.98] transition disabled:opacity-40"
            >
              {exportingFmt === 'wav' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              匯出 .wav
            </button>
            <button
              type="button"
              onClick={() => void handleExportAudio('mp3')}
              disabled={!activeAudioBlob || exportingFmt !== null}
              className="h-10 rounded-xl bg-white/[0.07] border border-white/[0.11] text-slate-100 text-[12.5px] font-semibold font-mono flex items-center justify-center gap-1.5 hover:bg-white/[0.13] active:scale-[0.98] transition disabled:opacity-40"
            >
              {exportingFmt === 'mp3' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5 text-slate-300" />
              )}
              {exportingFmt === 'mp3' ? '編碼中…' : '匯出 .mp3'}
            </button>
          </div>
        </section>
      ) : (
        <section className="rounded-2xl bg-[#141822] border border-dashed border-white/[0.10] p-6 text-center space-y-2">
          <div className="w-10 h-10 mx-auto rounded-xl bg-sky-400/10 border border-sky-400/20 flex items-center justify-center text-sky-300">
            <Volume2 className="w-5 h-5" />
          </div>
          <p className="text-[13.5px] font-medium text-slate-200">尚未生成語音檔案</p>
          <p className="text-[12px] text-slate-500">
            選擇上方音色並點擊「生成本地語音」，即可於此試聽波形並匯出 WAV / MP3。
          </p>
        </section>
      )}

      {/* Section 5: Recent TTS History Quick Strip */}
      {ttsProjects.length > 0 && (
        <section className="space-y-2" aria-label="近期合成紀錄">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-[12px] font-medium text-slate-400">
              近期合成紀錄（{ttsProjects.length}）
            </h3>
            <span className="text-[11px] text-slate-500">點擊切換試聽</span>
          </div>
          <div className="space-y-1.5">
            {ttsProjects.slice(0, 4).map((rec) => {
              const isCurrent = rec.id === activeRecord?.id;
              return (
                <button
                  key={rec.id}
                  type="button"
                  onClick={() => handleLoadRecordIntoComposer(rec)}
                  className={`w-full text-left flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl border transition active:scale-[0.99] ${
                    isCurrent
                      ? 'bg-[#121E2A] border-sky-400/40'
                      : 'bg-[#141822] border-white/[0.06] hover:border-white/[0.12]'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-[12.5px] font-medium text-slate-100 truncate">{rec.title}</p>
                    <p className="text-[10.5px] font-mono text-slate-500 mt-0.5">
                      {rec.voiceName} · {formatDuration(rec.durationSec)} ·{' '}
                      {formatRelativeTime(rec.createdAt)}
                    </p>
                  </div>
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      isCurrent ? 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.7)]' : 'bg-slate-700'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Voice Cloning Bottom Sheet */}
      <BottomSheet
        open={cloneSheetOpen}
        onClose={() => {
          setCloneSheetOpen(false);
          cloneRecorder.cancelRecording();
        }}
        title="新增零樣本克隆音色"
        subtitle="上傳或錄製 5–30 秒清晰人聲作為本機參考音訊（僅存於 IndexedDB）"
      >
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-[12px] font-medium text-slate-300">音色名稱</label>
            <input
              type="text"
              value={cloneName}
              onChange={(e) => setCloneName(e.target.value.slice(0, 24))}
              placeholder="例如：我的 Podcast 聲線"
              className="w-full h-11 px-3.5 rounded-xl bg-[#0C1018] border border-white/[0.10] text-[13.5px] text-slate-100 focus:outline-none focus:border-sky-400/60"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[12px] font-medium text-slate-300">主要語系</label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'zh-TW', label: '繁體中文' },
                  { id: 'en', label: '英文' },
                  { id: 'ja', label: '日文' },
                ] as const
              ).map((lang) => (
                <button
                  key={lang.id}
                  type="button"
                  onClick={() => setCloneLang(lang.id)}
                  className={`h-9 rounded-xl text-[12px] font-medium border transition ${
                    cloneLang === lang.id
                      ? 'bg-sky-400/18 border-sky-400/40 text-sky-200'
                      : 'bg-[#191F2D] border-white/[0.07] text-slate-400'
                  }`}
                >
                  {lang.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[12px] font-medium text-slate-300">參考音訊樣本</label>
            {cloneRecorder.isRecording ? (
              <div className="rounded-xl bg-[#1A1319] border border-rose-500/35 p-3 space-y-2.5">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="inline-flex items-center gap-1.5 text-rose-200">
                    <span className="w-2 h-2 rounded-full bg-rose-400 animate-rec-pulse" />
                    正在錄製參考聲紋…
                  </span>
                  <span className="font-mono tabular-nums text-rose-100">
                    {formatDuration(cloneRecorder.elapsedSec, true)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await cloneRecorder.stopRecording();
                    if (res) {
                      setCloneRef({
                        blob: res.blob,
                        fileName: res.fileName,
                        durationSec: res.durationSec,
                        peaks: res.peaks,
                      });
                    }
                  }}
                  className="w-full h-9 rounded-lg bg-rose-500 text-white text-[12.5px] font-semibold"
                >
                  停止並使用此錄音
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => cloneFileInputRef.current?.click()}
                  className="h-16 rounded-xl bg-[#191F2D] border border-dashed border-white/[0.15] hover:border-sky-400/50 flex flex-col items-center justify-center gap-1 text-[12px] text-slate-200 transition"
                >
                  <Upload className="w-4 h-4 text-sky-300" />
                  <span>上傳參考音檔</span>
                </button>
                <button
                  type="button"
                  onClick={() => void cloneRecorder.startRecording()}
                  className="h-16 rounded-xl bg-[#191F2D] border border-white/[0.08] hover:border-rose-400/45 flex flex-col items-center justify-center gap-1 text-[12px] text-slate-200 transition"
                >
                  <Mic className="w-4 h-4 text-rose-300" />
                  <span>錄製參考樣本</span>
                </button>
              </div>
            )}

            {cloneRecorder.permissionError && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 p-2.5 text-[11.5px] text-amber-200 space-y-2">
                <p>{cloneRecorder.permissionError}</p>
                <button
                  type="button"
                  onClick={() => cloneRecorder.startSimulated()}
                  className="w-full h-8 rounded-lg bg-amber-400/20 border border-amber-400/35 text-amber-100 font-medium"
                >
                  使用模擬錄音建立參考樣本
                </button>
              </div>
            )}

            {cloneRef && (
              <div className="rounded-xl bg-[#0F1722] border border-sky-400/25 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[12px]">
                  <span className="inline-flex items-center gap-1.5 text-slate-200 truncate">
                    <FileAudio className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                    <span className="truncate">{cloneRef.fileName}</span>
                  </span>
                  <span className="font-mono text-[11px] text-slate-400 shrink-0">
                    {formatDuration(cloneRef.durationSec)}
                  </span>
                </div>
                <WaveformPlayer
                  audioBlob={cloneRef.blob}
                  peaks={cloneRef.peaks}
                  durationHint={cloneRef.durationSec}
                  accent="sky"
                  compact
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => {
                setCloneSheetOpen(false);
                cloneRecorder.cancelRecording();
              }}
              className="h-11 rounded-xl bg-white/[0.06] text-slate-300 text-[13px] font-medium"
            >
              取消
            </button>
            <button
              type="button"
              onClick={() => void handleSaveCloneVoice()}
              disabled={!cloneName.trim() || !cloneRef}
              className="h-11 rounded-xl bg-sky-400 text-[#05121B] text-[13px] font-semibold disabled:opacity-40"
            >
              儲存克隆音色
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
};
