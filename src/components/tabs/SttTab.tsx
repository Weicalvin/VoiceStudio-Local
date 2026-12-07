import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Clock,
  Combine,
  Copy,
  Download,
  FileAudio,
  FileText,
  Mic,
  Pause,
  Pencil,
  Play,
  Plus,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Square,
  Subtitles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { InferenceProgress, SrtSegment, SttLanguage, SttProjectRecord } from '../../types/studio';
import { useStudioStore } from '../../hooks/useStudioStore';
import { useAudioRecorder } from '../../hooks/useAudioRecorder';
import {
  ACCEPTED_AUDIO_EXTENSIONS,
  STT_LANGUAGES,
  getLanguageLabel,
  getShortModelName,
} from '../../lib/constants';
import { decodeAudioMetadata } from '../../lib/audio';
import {
  clampSegmentTiming,
  formatCompactTimestamp,
  formatSrtTimestamp,
  joinSegmentsText,
  mergeSegments,
  parseSrtTimestamp,
  serializeToSrt,
  serializeToTxt,
  splitSegment,
} from '../../lib/srt';
import {
  copyTextToClipboard,
  formatBytes,
  formatDuration,
  generateId,
  sanitizeFileName,
} from '../../lib/format';
import { exportTextFile } from '../../lib/download';
import { runTranscription } from '../../services/engineClient';
import { WaveformPlayer, type SeekRequest } from '../WaveformPlayer';
import { SttInferenceSkeleton } from '../SkeletonLoaders';
import { BottomSheet } from '../BottomSheet';

interface StagedMedia {
  blob: Blob;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  peaks: number[];
  source: 'file' | 'mic';
}

export const SttTab: React.FC = () => {
  const {
    projects,
    activeSttId,
    setActiveSttId,
    settings,
    saveSttProject,
    updateSttSegments,
    renameProject,
    loadAudioBlob,
    restoreDemoData,
    pushToast,
    haptic,
  } = useStudioStore();

  const sttProjects = useMemo(
    () => projects.filter((p): p is SttProjectRecord => p.kind === 'stt'),
    [projects]
  );

  const activeProject = useMemo(
    () => sttProjects.find((p) => p.id === activeSttId) ?? sttProjects[0] ?? null,
    [sttProjects, activeSttId]
  );

  // Input & transcription controls
  const [language, setLanguage] = useState<SttLanguage>('zh-TW');
  const [timestampsEnabled, setTimestampsEnabled] = useState(true);
  const [stagedMedia, setStagedMedia] = useState<StagedMedia | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [progress, setProgress] = useState<InferenceProgress | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Playback & interactive subtitle sync
  const [activeAudioBlob, setActiveAudioBlob] = useState<Blob | null>(null);
  const [playheadSec, setPlayheadSec] = useState(0);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [seekRequest, setSeekRequest] = useState<SeekRequest | null>(null);
  const [viewMode, setViewMode] = useState<'srt' | 'txt'>('srt');
  const [expandedSegId, setExpandedSegId] = useState<string | null>(null);
  const [editingTimeSegId, setEditingTimeSegId] = useState<string | null>(null);
  const [timeDraft, setTimeDraft] = useState<{ start: string; end: string; error?: string }>({
    start: '',
    end: '',
  });
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Project switcher & quick rename sheet
  const [pickerOpen, setPickerOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');

  // Audio recorder
  const recorder = useAudioRecorder();

  // Load IndexedDB audio blob when switching active project (do NOT reset on timestamp toggle!)
  useEffect(() => {
    let alive = true;
    setPlayheadSec(0);
    setIsAudioPlaying(false);
    setExpandedSegId(null);
    setEditingTimeSegId(null);

    if (!activeProject) {
      setActiveAudioBlob(null);
      return;
    }
    setTimestampsEnabled(activeProject.timestampsEnabled);

    if (!activeProject.audioId) {
      setActiveAudioBlob(null);
      return;
    }
    void loadAudioBlob(activeProject.audioId).then((blob) => {
      if (alive) setActiveAudioBlob(blob);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject?.id, activeProject?.audioId, loadAudioBlob]);

  // Currently playing subtitle segment
  const currentPlayingSegId = useMemo(() => {
    if (!activeProject) return null;
    const found = activeProject.segments.find(
      (s) => playheadSec >= s.start - 0.04 && playheadSec <= s.end + 0.04
    );
    return found?.id ?? null;
  }, [activeProject, playheadSec]);

  const highlightRange = useMemo(() => {
    if (!activeProject) return null;
    const id = currentPlayingSegId ?? expandedSegId;
    if (!id) return null;
    const seg = activeProject.segments.find((s) => s.id === id);
    return seg ? { start: seg.start, end: seg.end } : null;
  }, [activeProject, currentPlayingSegId, expandedSegId]);

  const handleFileSelected = useCallback(
    async (file: File | null | undefined) => {
      if (!file) return;
      const validExt = /\.(wav|mp3|m4a|mp4|ogg|webm|aac|flac)$/i.test(file.name);
      const validMime = file.type.startsWith('audio/') || file.type.startsWith('video/');
      if (!validExt && !validMime) {
        pushToast({
          tone: 'warning',
          message: '不支援的檔案格式，請選擇 WAV、MP3、M4A 或 MP4 檔案。',
        });
        return;
      }

      haptic(10);
      const meta = await decodeAudioMetadata(file);
      setStagedMedia({
        blob: file,
        fileName: file.name,
        mimeType: file.type || 'audio/mpeg',
        sizeBytes: file.size,
        durationSec: meta.durationSec,
        peaks: meta.peaks,
        source: 'file',
      });
      pushToast({
        tone: 'info',
        message: `已載入「${file.name}」（${formatDuration(meta.durationSec)}），點擊「開始語音轉錄」即可辨識`,
      });
    },
    [haptic, pushToast]
  );

  const handleToggleMic = useCallback(async () => {
    if (recorder.isRecording) {
      haptic(14);
      const res = await recorder.stopRecording();
      if (res) {
        setStagedMedia({
          blob: res.blob,
          fileName: res.fileName,
          mimeType: res.blob.type || 'audio/wav',
          sizeBytes: res.blob.size,
          durationSec: res.durationSec,
          peaks: res.peaks,
          source: 'mic',
        });
        pushToast({
          tone: 'success',
          message: res.isSimulated
            ? `模擬錄音完成（${formatDuration(res.durationSec)}），可直接開始轉錄`
            : `錄音完成（${formatDuration(res.durationSec)}），可直接開始轉錄`,
        });
      }
      return;
    }
    haptic(12);
    await recorder.startRecording();
  }, [recorder, haptic, pushToast]);

  const handleStartTranscribe = useCallback(async () => {
    if (!stagedMedia || isTranscribing) return;
    haptic(14);

    const controller = new AbortController();
    abortRef.current = controller;
    setIsTranscribing(true);
    setProgress({ stage: '準備音訊工作管線', detail: stagedMedia.fileName, percent: 8 });

    try {
      const result = await runTranscription({
        audioBlob: stagedMedia.blob,
        fileName: stagedMedia.fileName,
        language,
        timestamps: timestampsEnabled,
        durationSec: stagedMedia.durationSec,
        settings,
        onProgress: setProgress,
        signal: controller.signal,
      });

      const now = Date.now();
      const baseTitle = stagedMedia.fileName.replace(/\.[^.]+$/, '');
      const title =
        stagedMedia.source === 'mic'
          ? `麥克風錄音轉錄 ${new Date(now).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}`
          : baseTitle;

      const audioId = generateId('aud_stt');
      const newProject: SttProjectRecord = {
        id: generateId('stt'),
        kind: 'stt',
        title,
        createdAt: now,
        updatedAt: now,
        language,
        detectedLanguage: result.detectedLanguage,
        modelName: settings.activeSttModel,
        sourceFileName: stagedMedia.fileName,
        sourceMimeType: stagedMedia.mimeType,
        sourceSizeBytes: stagedMedia.sizeBytes,
        durationSec: result.durationSec,
        timestampsEnabled,
        segments: result.segments,
        fullText: joinSegmentsText(result.segments),
        audioId,
        peaks: stagedMedia.peaks,
        engineUsed: result.engineUsed,
      };

      await saveSttProject(newProject, stagedMedia.blob);
      setStagedMedia(null);
      setActiveAudioBlob(stagedMedia.blob);
      setViewMode('srt');
      pushToast({
        tone: 'success',
        message: result.fallbackReason
          ? `轉錄完成（${result.segments.length} 段）· ${result.fallbackReason}`
          : `轉錄完成！共產出 ${result.segments.length} 段字幕並已存入本機`,
        durationMs: 3600,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        pushToast({ tone: 'info', message: '已取消語音轉錄任務' });
      } else {
        pushToast({
          tone: 'error',
          message: `轉錄過程發生錯誤：${err instanceof Error ? err.message : '未知錯誤'}`,
        });
      }
    } finally {
      setIsTranscribing(false);
      setProgress(null);
      abortRef.current = null;
    }
  }, [stagedMedia, isTranscribing, haptic, language, timestampsEnabled, settings, saveSttProject, pushToast]);

  const handleToggleTimestampSwitch = useCallback(() => {
    const next = !timestampsEnabled;
    setTimestampsEnabled(next);
    haptic(8);
    if (activeProject) {
      updateSttSegments(activeProject.id, activeProject.segments, next);
    }
  }, [timestampsEnabled, activeProject, updateSttSegments, haptic]);

  const handleJumpToSegment = useCallback(
    (seg: SrtSegment) => {
      haptic(8);
      setExpandedSegId(seg.id);
      if (currentPlayingSegId === seg.id && isAudioPlaying) {
        setSeekRequest({
          time: playheadSec,
          action: 'pause',
          nonce: Date.now() + Math.random(),
        });
        return;
      }
      setSeekRequest({
        time: seg.start,
        autoplay: true,
        action: 'seek',
        nonce: Date.now() + Math.random(),
      });
    },
    [haptic, currentPlayingSegId, isAudioPlaying, playheadSec]
  );

  const handleEditSegmentText = useCallback(
    (segId: string, text: string) => {
      if (!activeProject) return;
      const next = activeProject.segments.map((s) => (s.id === segId ? { ...s, text } : s));
      updateSttSegments(activeProject.id, next);
    },
    [activeProject, updateSttSegments]
  );

  const handleNudgeTime = useCallback(
    (segId: string, field: 'start' | 'end', delta: number) => {
      if (!activeProject) return;
      haptic(6);
      const next = activeProject.segments.map((s) => {
        if (s.id !== segId) return s;
        const rawStart = field === 'start' ? s.start + delta : s.start;
        const rawEnd = field === 'end' ? s.end + delta : s.end;
        const clamped = clampSegmentTiming(rawStart, rawEnd, activeProject.durationSec || undefined);
        return { ...s, ...clamped };
      });
      updateSttSegments(activeProject.id, next);
      const updated = next.find((s) => s.id === segId);
      if (updated && editingTimeSegId === segId) {
        setTimeDraft({
          start: formatSrtTimestamp(updated.start),
          end: formatSrtTimestamp(updated.end),
        });
      }
    },
    [activeProject, updateSttSegments, editingTimeSegId, haptic]
  );

  const openTimeEditor = useCallback((seg: SrtSegment) => {
    setEditingTimeSegId((prev) => {
      if (prev === seg.id) return null;
      setTimeDraft({
        start: formatSrtTimestamp(seg.start),
        end: formatSrtTimestamp(seg.end),
      });
      return seg.id;
    });
  }, []);

  const commitTimeDraft = useCallback(
    (segId: string) => {
      if (!activeProject) return;
      const parsedStart = parseSrtTimestamp(timeDraft.start);
      const parsedEnd = parseSrtTimestamp(timeDraft.end);
      if (parsedStart === null || parsedEnd === null) {
        setTimeDraft((prev) => ({
          ...prev,
          error: '格式錯誤，請輸入 00:00:00,000 或 MM:SS.s',
        }));
        return;
      }
      if (parsedEnd <= parsedStart) {
        setTimeDraft((prev) => ({
          ...prev,
          error: '結束時間必須大於開始時間',
        }));
        return;
      }
      const clamped = clampSegmentTiming(parsedStart, parsedEnd, activeProject.durationSec || undefined);
      const next = activeProject.segments.map((s) => (s.id === segId ? { ...s, ...clamped } : s));
      updateSttSegments(activeProject.id, next);
      setEditingTimeSegId(null);
      haptic(10);
      pushToast({ tone: 'success', message: '已更新字幕時間軸', durationMs: 1800 });
    },
    [activeProject, timeDraft, updateSttSegments, haptic, pushToast]
  );

  const handleSplitSegment = useCallback(
    (segId: string) => {
      if (!activeProject) return;
      const idx = activeProject.segments.findIndex((s) => s.id === segId);
      if (idx < 0) return;
      const [a, b] = splitSegment(activeProject.segments[idx]);
      const next = [...activeProject.segments];
      next.splice(idx, 1, a, b);
      updateSttSegments(activeProject.id, next);
      setExpandedSegId(b.id);
      haptic(10);
      pushToast({ tone: 'info', message: `已將第 #${idx + 1} 句分割為兩段` });
    },
    [activeProject, updateSttSegments, haptic, pushToast]
  );

  const handleMergeWithNext = useCallback(
    (segId: string) => {
      if (!activeProject) return;
      const idx = activeProject.segments.findIndex((s) => s.id === segId);
      if (idx < 0 || idx >= activeProject.segments.length - 1) return;
      const merged = mergeSegments(activeProject.segments[idx], activeProject.segments[idx + 1]);
      const next = [...activeProject.segments];
      next.splice(idx, 2, merged);
      updateSttSegments(activeProject.id, next);
      haptic(10);
      pushToast({ tone: 'info', message: `已合併第 #${idx + 1} 與 #${idx + 2} 句` });
    },
    [activeProject, updateSttSegments, haptic, pushToast]
  );

  const handleDeleteSegment = useCallback(
    (segId: string) => {
      if (!activeProject) return;
      if (activeProject.segments.length <= 1) {
        pushToast({ tone: 'warning', message: '至少需保留一段字幕' });
        return;
      }
      const prevSegments = activeProject.segments;
      const next = prevSegments.filter((s) => s.id !== segId);
      updateSttSegments(activeProject.id, next);
      haptic(12);
      pushToast({
        tone: 'info',
        message: '已移除該段字幕',
        actionLabel: '復原',
        onAction: () => updateSttSegments(activeProject.id, prevSegments),
      });
    },
    [activeProject, updateSttSegments, haptic, pushToast]
  );

  const handleAddSegment = useCallback(() => {
    if (!activeProject) return;
    const last = activeProject.segments[activeProject.segments.length - 1];
    const start = last ? Math.min(last.end + 0.15, Math.max(last.end, activeProject.durationSec - 1)) : 0;
    const end = Math.max(start + 2.0, Math.min(start + 3.0, activeProject.durationSec || start + 3.0));
    const newSeg: SrtSegment = {
      id: generateId('seg'),
      start: Math.round(start * 100) / 100,
      end: Math.round(end * 100) / 100,
      text: '請輸入新的字幕內容…',
    };
    updateSttSegments(activeProject.id, [...activeProject.segments, newSeg]);
    setExpandedSegId(newSeg.id);
    haptic(10);
  }, [activeProject, updateSttSegments, haptic]);

  const handleExport = useCallback(
    async (format: 'srt' | 'txt') => {
      if (!activeProject) return;
      haptic(12);
      const baseName = sanitizeFileName(activeProject.title, 'transcript');
      const content =
        format === 'srt'
          ? serializeToSrt(activeProject.segments)
          : serializeToTxt(activeProject.segments, timestampsEnabled);
      const fileName = `${baseName}.${format}`;
      const mime = format === 'srt' ? 'application/x-subrip;charset=utf-8' : 'text/plain;charset=utf-8';
      const res = await exportTextFile(content, fileName, mime);
      pushToast({
        tone: 'success',
        message:
          res.via === 'android-bridge'
            ? `已透過 Android 原生介面儲存 ${res.fileName}`
            : `已匯出字幕檔 ${res.fileName}`,
      });
    },
    [activeProject, timestampsEnabled, haptic, pushToast]
  );

  const handleCopyAll = useCallback(
    async (asSrt: boolean) => {
      if (!activeProject) return;
      const text = asSrt
        ? serializeToSrt(activeProject.segments)
        : serializeToTxt(activeProject.segments, false);
      const ok = await copyTextToClipboard(text);
      if (ok) {
        const key = asSrt ? 'srt' : 'txt';
        setCopiedKey(key);
        haptic(10);
        window.setTimeout(() => setCopiedKey(null), 1600);
        pushToast({ tone: 'success', message: asSrt ? '已複製 SRT 字幕內容' : '已複製純文字逐字稿' });
      } else {
        pushToast({ tone: 'error', message: '無法存取剪貼簿，請手動選取複製' });
      }
    },
    [activeProject, haptic, pushToast]
  );

  const handleFullTextEdit = useCallback(
    (rawText: string) => {
      if (!activeProject) return;
      const lines = rawText.split('\n');
      const existing = activeProject.segments;
      const totalDur = Math.max(activeProject.durationSec || 10, lines.length * 1.5);
      const next: SrtSegment[] = lines.map((line, i) => {
        const prev = existing[i];
        if (prev) return { ...prev, text: line };
        const span = totalDur / Math.max(1, lines.length);
        return {
          id: generateId('seg'),
          start: Math.round(i * span * 100) / 100,
          end: Math.round((i + 1) * span * 100) / 100,
          text: line,
        };
      });
      updateSttSegments(activeProject.id, next);
    },
    [activeProject, updateSttSegments]
  );

  return (
    <div className="px-4 pt-3.5 pb-6 space-y-4">
      {/* Hidden native file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPTED_AUDIO_EXTENSIONS}
        className="hidden"
        onChange={(e) => {
          void handleFileSelected(e.target.files?.[0]);
          e.currentTarget.value = '';
        }}
      />

      {/* Section 1: Audio Input & Recording Dock */}
      <section
        aria-label="音訊匯入與麥克風錄音"
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          void handleFileSelected(e.dataTransfer.files?.[0]);
        }}
        className={`rounded-2xl bg-[#141822] border transition-colors p-3.5 space-y-3 ${
          isDragging ? 'border-teal-400 bg-teal-400/[0.06]' : 'border-white/[0.07]'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-[14.5px] font-semibold text-slate-100 flex items-center gap-1.5">
              <span>語音轉錄</span>
              <span className="text-[10.5px] font-mono text-teal-300/90 bg-teal-400/10 border border-teal-400/20 px-1.5 py-0.5 rounded-md">
                STT
              </span>
            </h1>
          </div>
          <span className="text-[11px] font-mono text-slate-500 truncate max-w-[170px]">
            {getShortModelName(settings.activeSttModel, 'stt')}
          </span>
        </div>

        {/* Live Recording Active Panel */}
        {recorder.isRecording ? (
          <div className="rounded-xl bg-[#1A1319] border border-rose-500/35 p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-400 animate-rec-pulse" />
                <span className="text-[12.5px] font-medium text-rose-200">
                  {recorder.isSimulated ? '模擬麥克風錄音中' : '麥克風錄音中'}
                </span>
              </div>
              <span className="font-mono tabular-nums text-[15px] font-semibold text-rose-100">
                {formatDuration(recorder.elapsedSec, true)}
              </span>
            </div>

            {/* Live frequency bars */}
            <div className="flex items-center justify-between gap-[3px] h-11 px-1" aria-hidden="true">
              {recorder.levels.map((lv, i) => (
                <span
                  key={i}
                  style={{ height: `${Math.max(12, Math.round(lv * 100))}%` }}
                  className="flex-1 rounded-full bg-gradient-to-t from-rose-500/80 to-rose-300 transition-[height] duration-75"
                />
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={recorder.cancelRecording}
                className="col-span-1 h-10 rounded-xl bg-white/[0.06] border border-white/[0.09] text-slate-300 text-[12.5px] font-medium hover:bg-white/[0.10] active:scale-97 transition"
              >
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleToggleMic()}
                className="col-span-2 h-10 rounded-xl bg-rose-500 text-white text-[13px] font-semibold flex items-center justify-center gap-1.5 shadow-[0_4px_16px_rgba(244,63,94,0.35)] hover:bg-rose-400 active:scale-97 transition"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                停止並載入音訊
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isTranscribing}
              className="group flex flex-col items-center justify-center gap-1.5 py-3.5 px-3 rounded-xl bg-[#1A202E] border border-dashed border-white/[0.14] hover:border-teal-400/50 hover:bg-[#1E2636] active:scale-[0.98] transition disabled:opacity-50"
            >
              <span className="w-9 h-9 rounded-full bg-teal-400/12 border border-teal-400/25 flex items-center justify-center text-teal-300 group-hover:scale-105 transition">
                <Upload className="w-4 h-4" />
              </span>
              <span className="text-[13px] font-medium text-slate-100">匯入音訊 / 影片</span>
              <span className="text-[10.5px] font-mono text-slate-500">WAV · MP3 · M4A · MP4</span>
            </button>

            <button
              type="button"
              onClick={() => void handleToggleMic()}
              disabled={isTranscribing}
              className="group flex flex-col items-center justify-center gap-1.5 py-3.5 px-3 rounded-xl bg-[#1A202E] border border-white/[0.08] hover:border-rose-400/45 hover:bg-[#221E2A] active:scale-[0.98] transition disabled:opacity-50"
            >
              <span className="w-9 h-9 rounded-full bg-rose-400/12 border border-rose-400/25 flex items-center justify-center text-rose-300 group-hover:scale-105 transition">
                <Mic className="w-4 h-4" />
              </span>
              <span className="text-[13px] font-medium text-slate-100">麥克風錄音</span>
              <span className="text-[10.5px] text-slate-500">點擊即刻收音轉錄</span>
            </button>
          </div>
        )}

        {/* Microphone permission fallback helper */}
        {recorder.permissionError && !recorder.isRecording && (
          <div className="rounded-xl bg-amber-500/10 border border-amber-400/25 p-3 text-[12px] text-amber-200 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <p className="leading-relaxed">{recorder.permissionError}</p>
              <button
                type="button"
                onClick={recorder.clearError}
                className="text-amber-300/70 hover:text-amber-100 p-0.5 shrink-0"
                aria-label="關閉訊息"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                haptic(10);
                recorder.startSimulated();
              }}
              className="w-full h-9 rounded-lg bg-amber-400/20 border border-amber-400/35 text-amber-100 font-medium text-[12px] hover:bg-amber-400/30 active:scale-[0.98] transition"
            >
              改用「模擬麥克風錄音」測試 UI
            </button>
          </div>
        )}

        {/* Language chips & Timestamp toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1 bg-[#0E121A] p-1 rounded-xl border border-white/[0.06]">
            {STT_LANGUAGES.map((opt) => {
              const selected = language === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setLanguage(opt.value);
                    haptic(6);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium transition ${
                    selected
                      ? 'bg-teal-400/18 text-teal-200 border border-teal-400/30'
                      : 'text-slate-400 border border-transparent hover:text-slate-200'
                  }`}
                >
                  {opt.shortLabel}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={timestampsEnabled}
            onClick={handleToggleTimestampSwitch}
            className="inline-flex items-center gap-2 text-[12px] text-slate-300 py-1 px-1.5 rounded-lg hover:bg-white/[0.04] transition"
          >
            <Clock className={`w-3.5 h-3.5 ${timestampsEnabled ? 'text-teal-300' : 'text-slate-500'}`} />
            <span className="text-[11.5px]">時間戳記</span>
            <span
              className={`relative inline-flex w-9 h-5 rounded-full transition-colors ${
                timestampsEnabled ? 'bg-teal-400' : 'bg-slate-700'
              }`}
            >
              <span
                className={`absolute top-0.5 w-4 h-4 rounded-full bg-[#091114] shadow transition-transform ${
                  timestampsEnabled ? 'translate-x-[18px]' : 'translate-x-[2px]'
                }`}
              />
            </span>
          </button>
        </div>

        {/* Staged file ready-to-transcribe panel */}
        {stagedMedia && !isTranscribing && (
          <div className="rounded-xl bg-[#0F1621] border border-teal-400/30 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-lg bg-teal-400/14 text-teal-300 flex items-center justify-center shrink-0">
                  <FileAudio className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[12.5px] font-medium text-slate-100 truncate">
                    {stagedMedia.fileName}
                  </p>
                  <p className="text-[11px] font-mono text-slate-400">
                    {formatDuration(stagedMedia.durationSec)} · {formatBytes(stagedMedia.sizeBytes)} ·{' '}
                    {getLanguageLabel(language)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setStagedMedia(null)}
                aria-label="移除待轉錄檔案"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/[0.08] transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <WaveformPlayer
              audioBlob={stagedMedia.blob}
              peaks={stagedMedia.peaks}
              durationHint={stagedMedia.durationSec}
              accent="teal"
              compact
            />

            <button
              type="button"
              onClick={() => void handleStartTranscribe()}
              className="w-full h-11 rounded-xl bg-teal-400 text-[#051414] font-semibold text-[13.5px] flex items-center justify-center gap-2 shadow-[0_6px_20px_rgba(45,212,191,0.28)] hover:bg-teal-300 active:scale-[0.98] transition"
            >
              <Sparkles className="w-4 h-4" />
              開始語音轉錄
            </button>
          </div>
        )}

        {/* Active Inference Progress Bar */}
        {isTranscribing && progress && (
          <div
            className="rounded-xl bg-[#0F1722] border border-teal-400/30 p-3.5 space-y-2.5"
            role="status"
            aria-live="polite"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[13px] font-medium text-teal-200 truncate">{progress.stage}</p>
                <p className="text-[11px] text-slate-400 truncate mt-0.5">{progress.detail}</p>
              </div>
              <span className="font-mono tabular-nums text-[13px] font-semibold text-teal-300 shrink-0">
                {progress.percent}%
              </span>
            </div>

            <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-teal-500 to-cyan-300 transition-[width] duration-200 ease-out"
                style={{ width: `${Math.max(5, progress.percent)}%` }}
              />
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="text-[11.5px] text-slate-400 hover:text-rose-300 px-2 py-0.5 rounded transition"
              >
                取消推論
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Section 2: Inference Skeleton OR Active Project Player + Interactive SRT Editor */}
      {isTranscribing ? (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-0.5">
            <span className="text-[12px] font-medium text-slate-400">正在產生逐字稿與字幕時間軸…</span>
          </div>
          <SttInferenceSkeleton />
        </section>
      ) : activeProject ? (
        <section className="space-y-3" aria-label="逐字稿與 SRT 字幕時間軸編輯器">
          {/* Active Project Header Card */}
          <div className="rounded-2xl bg-[#141822] border border-white/[0.07] p-3.5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className="inline-flex items-center gap-1 text-left text-[14.5px] font-semibold text-slate-100 hover:text-teal-200 transition max-w-full"
                    title="切換其他轉錄專案"
                  >
                    <span className="truncate">{activeProject.title}</span>
                    {sttProjects.length > 1 && (
                      <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRenameValue(activeProject.title);
                      setRenameOpen(true);
                    }}
                    aria-label="重新命名此轉錄專案"
                    className="p-1 rounded-md text-slate-500 hover:text-slate-200 hover:bg-white/[0.06] transition shrink-0"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap mt-1 text-[11px] text-slate-400 font-mono">
                  <span>{getLanguageLabel(activeProject.detectedLanguage ?? activeProject.language)}</span>
                  <span className="text-slate-700">·</span>
                  <span>{activeProject.segments.length} 句</span>
                  <span className="text-slate-700">·</span>
                  <span>{formatDuration(activeProject.durationSec)}</span>
                  {activeProject.isDemo && (
                    <span className="font-sans text-[10px] px-1.5 py-0.5 rounded bg-amber-400/12 text-amber-300 border border-amber-400/20">
                      示範
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Interactive Waveform Player */}
            <WaveformPlayer
              audioBlob={activeAudioBlob}
              peaks={activeProject.peaks}
              durationHint={activeProject.durationSec}
              accent="teal"
              label={activeProject.sourceFileName}
              sublabel={`模型：${getShortModelName(activeProject.modelName, 'stt')}`}
              highlightRange={highlightRange}
              seekRequest={seekRequest}
              showSkipButtons
              onTimeUpdate={(t, playing) => {
                setPlayheadSec(t);
                setIsAudioPlaying(playing);
              }}
            />

            {/* Mode Switch & Export Actions */}
            <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
              <div className="inline-flex items-center bg-[#0D1118] p-0.5 rounded-xl border border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => setViewMode('srt')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] text-[11.5px] font-medium transition ${
                    viewMode === 'srt'
                      ? 'bg-[#1D2434] text-teal-200 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Subtitles className="w-3.5 h-3.5" />
                  SRT 時間軸
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('txt')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] text-[11.5px] font-medium transition ${
                    viewMode === 'txt'
                      ? 'bg-[#1D2434] text-teal-200 shadow-sm'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  純文字
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleCopyAll(viewMode === 'srt')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/[0.06] border border-white/[0.08] text-[11.5px] font-medium text-slate-200 hover:bg-white/[0.11] active:scale-95 transition"
                >
                  {copiedKey ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>{copiedKey ? '已複製' : '複製'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport('txt')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/[0.06] border border-white/[0.08] text-[11.5px] font-mono font-medium text-slate-200 hover:bg-white/[0.11] active:scale-95 transition"
                >
                  <Download className="w-3 h-3 text-slate-400" />
                  .txt
                </button>
                <button
                  type="button"
                  onClick={() => void handleExport('srt')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-teal-400/14 border border-teal-400/30 text-[11.5px] font-mono font-semibold text-teal-200 hover:bg-teal-400/22 active:scale-95 transition"
                >
                  <Download className="w-3 h-3" />
                  .srt
                </button>
              </div>
            </div>
          </div>

          {/* Interactive Subtitle Segment List (SRT Mode) */}
          {viewMode === 'srt' ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1 text-[11px] text-slate-500">
                <span>點擊時間或播放鍵跳轉音訊 · 直接點文字即可修改錯字</span>
              </div>

              {activeProject.segments.map((seg, idx) => {
                const isCurrent = currentPlayingSegId === seg.id;
                const isExpanded = expandedSegId === seg.id;
                const isEditingTime = editingTimeSegId === seg.id;

                return (
                  <article
                    key={seg.id}
                    className={`rounded-2xl border transition-all duration-150 ${
                      isCurrent
                        ? 'bg-[#132026] border-teal-400/45 shadow-[0_0_0_1px_rgba(45,212,191,0.12)]'
                        : isExpanded
                          ? 'bg-[#161B27] border-white/[0.13]'
                          : 'bg-[#141822] border-white/[0.06] hover:border-white/[0.11]'
                    }`}
                  >
                    {/* Card top strip: Tap to jump & play */}
                    <div className="flex items-center justify-between gap-2 px-3.5 pt-2.5 pb-1">
                      <button
                        type="button"
                        onClick={() => handleJumpToSegment(seg)}
                        className="flex items-center gap-2 min-w-0 text-left group"
                        aria-label={`跳轉播放第 ${idx + 1} 句`}
                      >
                        <span
                          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 transition ${
                            isCurrent && isAudioPlaying
                              ? 'bg-teal-400 text-[#041414]'
                              : 'bg-white/[0.07] text-slate-300 group-hover:bg-teal-400/20 group-hover:text-teal-200'
                          }`}
                        >
                          {isCurrent && isAudioPlaying ? (
                            <Pause className="w-3 h-3 fill-current" />
                          ) : (
                            <Play className="w-3 h-3 fill-current translate-x-[0.5px]" />
                          )}
                        </span>

                        <span className="font-mono text-[10.5px] font-semibold text-slate-500">
                          #{String(idx + 1).padStart(2, '0')}
                        </span>

                        {timestampsEnabled && (
                          <span
                            className={`font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded-md truncate ${
                              isCurrent
                                ? 'bg-teal-400/18 text-teal-200'
                                : 'bg-white/[0.04] text-slate-400'
                            }`}
                          >
                            {formatCompactTimestamp(seg.start)} → {formatCompactTimestamp(seg.end)}
                          </span>
                        )}

                        {seg.speaker && (
                          <span className="text-[10.5px] px-1.5 py-0.5 rounded-md bg-sky-400/10 text-sky-300 border border-sky-400/20 shrink-0">
                            {seg.speaker}
                          </span>
                        )}
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        {timestampsEnabled && (
                          <button
                            type="button"
                            onClick={() => {
                              setExpandedSegId(seg.id);
                              openTimeEditor(seg);
                            }}
                            aria-label="微調時間軸"
                            className={`p-1.5 rounded-lg transition ${
                              isEditingTime
                                ? 'bg-teal-400/20 text-teal-200'
                                : 'text-slate-500 hover:text-slate-200 hover:bg-white/[0.06]'
                            }`}
                            title="修改起訖時間軸"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Inline Editable Subtitle Text */}
                    <div className="px-3.5 pb-2.5">
                      <textarea
                        value={seg.text}
                        onFocus={() => setExpandedSegId(seg.id)}
                        onChange={(e) => {
                          e.currentTarget.style.height = 'auto';
                          e.currentTarget.style.height = `${e.currentTarget.scrollHeight}px`;
                          handleEditSegmentText(seg.id, e.target.value);
                        }}
                        rows={Math.max(1, Math.min(6, Math.ceil(seg.text.length / 19)))}
                        aria-label={`第 ${idx + 1} 句字幕內容`}
                        className="w-full resize-none bg-transparent text-[13.5px] leading-relaxed text-slate-100 placeholder:text-slate-600 rounded-lg px-1.5 py-1 -mx-1.5 focus:outline-none focus:bg-[#0D1119]/90 focus:ring-1 focus:ring-teal-400/40 transition"
                      />
                    </div>

                    {/* Inline Precision Timecode Adjuster */}
                    {isEditingTime && timestampsEnabled && (
                      <div className="mx-3 mb-2.5 p-2.5 rounded-xl bg-[#0C1018] border border-white/[0.08] space-y-2.5">
                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <label className="text-[10px] font-mono uppercase tracking-wide text-slate-500">
                              開始時間 (SRT)
                            </label>
                            <input
                              type="text"
                              value={timeDraft.start}
                              onChange={(e) =>
                                setTimeDraft((prev) => ({
                                  ...prev,
                                  start: e.target.value,
                                  error: undefined,
                                }))
                              }
                              className="w-full px-2 py-1.5 rounded-lg bg-[#151A25] border border-white/[0.10] font-mono text-[11.5px] text-slate-100 focus:outline-none focus:border-teal-400/60"
                            />
                            <div className="grid grid-cols-4 gap-1">
                              {[-0.5, -0.1, 0.1, 0.5].map((d) => (
                                <button
                                  key={d}
                                  type="button"
                                  onClick={() => handleNudgeTime(seg.id, 'start', d)}
                                  className="py-1 rounded bg-white/[0.06] text-[10px] font-mono text-slate-300 hover:bg-teal-400/20 hover:text-teal-200 active:scale-95 transition"
                                >
                                  {d > 0 ? `+${d}` : d}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[10px] font-mono uppercase tracking-wide text-slate-500">
                              結束時間 (SRT)
                            </label>
                            <input
                              type="text"
                              value={timeDraft.end}
                              onChange={(e) =>
                                setTimeDraft((prev) => ({
                                  ...prev,
                                  end: e.target.value,
                                  error: undefined,
                                }))
                              }
                              className="w-full px-2 py-1.5 rounded-lg bg-[#151A25] border border-white/[0.10] font-mono text-[11.5px] text-slate-100 focus:outline-none focus:border-teal-400/60"
                            />
                            <div className="grid grid-cols-4 gap-1">
                              {[-0.5, -0.1, 0.1, 0.5].map((d) => (
                                <button
                                  key={d}
                                  type="button"
                                  onClick={() => handleNudgeTime(seg.id, 'end', d)}
                                  className="py-1 rounded bg-white/[0.06] text-[10px] font-mono text-slate-300 hover:bg-teal-400/20 hover:text-teal-200 active:scale-95 transition"
                                >
                                  {d > 0 ? `+${d}` : d}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        {timeDraft.error && (
                          <p className="text-[11px] text-rose-400">{timeDraft.error}</p>
                        )}

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingTimeSegId(null)}
                            className="px-2.5 py-1 rounded-lg text-[11.5px] text-slate-400 hover:text-slate-200"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            onClick={() => commitTimeDraft(seg.id)}
                            className="px-3 py-1 rounded-lg text-[11.5px] font-medium bg-teal-400/20 text-teal-200 border border-teal-400/35 hover:bg-teal-400/30 active:scale-95 transition"
                          >
                            套用時間
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Subtle Segment Action Bar (visible when focused/selected) */}
                    {isExpanded && (
                      <div className="flex items-center justify-between gap-1 px-3 py-1.5 border-t border-white/[0.05] text-[11px]">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleSplitSegment(seg.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] transition"
                          >
                            <Scissors className="w-3 h-3" />
                            分割
                          </button>
                          {idx < activeProject.segments.length - 1 && (
                            <button
                              type="button"
                              onClick={() => handleMergeWithNext(seg.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] transition"
                            >
                              <Combine className="w-3 h-3" />
                              合併下句
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteSegment(seg.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-slate-500 hover:text-rose-300 hover:bg-rose-500/10 transition"
                        >
                          <Trash2 className="w-3 h-3" />
                          刪除
                        </button>
                      </div>
                    )}
                  </article>
                );
              })}

              <button
                type="button"
                onClick={handleAddSegment}
                className="w-full h-10 rounded-xl border border-dashed border-white/[0.12] bg-white/[0.02] text-slate-400 hover:text-teal-200 hover:border-teal-400/40 hover:bg-teal-400/[0.04] text-[12.5px] font-medium flex items-center justify-center gap-1.5 active:scale-[0.99] transition"
              >
                <Plus className="w-4 h-4" />
                新增字幕段落
              </button>
            </div>
          ) : (
            /* Plain TXT Transcript Mode */
            <div className="rounded-2xl bg-[#141822] border border-white/[0.07] p-3.5 space-y-2">
              <div className="flex items-center justify-between text-[11.5px] text-slate-400">
                <span>純文字逐字稿（每行對應一段字幕，自動存檔）</span>
                <span className="font-mono text-slate-500">
                  {activeProject.fullText.replace(/\s+/g, '').length} 字
                </span>
              </div>
              <textarea
                value={joinSegmentsText(activeProject.segments)}
                onChange={(e) => handleFullTextEdit(e.target.value)}
                rows={Math.max(7, activeProject.segments.length + 2)}
                aria-label="完整純文字逐字稿"
                className="w-full rounded-xl bg-[#0D1119] border border-white/[0.07] p-3 text-[13.5px] leading-7 text-slate-100 focus:outline-none focus:border-teal-400/50 transition resize-y"
              />
            </div>
          )}
        </section>
      ) : (
        /* Polished Empty State */
        <section className="rounded-2xl bg-[#141822] border border-dashed border-white/[0.10] px-5 py-10 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-teal-400/10 border border-teal-400/20 flex items-center justify-center text-teal-300">
            <Subtitles className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-[15px] font-semibold text-slate-100">尚未有語音轉錄專案</h2>
            <p className="text-[12.5px] text-slate-400 max-w-[290px] mx-auto leading-relaxed">
              匯入本機 WAV / MP3 / M4A / MP4 音訊檔，或直接使用上方麥克風錄音即可開始離線轉錄與編輯 SRT 字幕。
            </p>
          </div>
          <div className="pt-1 flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void restoreDemoData()}
              className="px-4 py-2 rounded-xl bg-teal-400/14 border border-teal-400/30 text-teal-200 text-[12.5px] font-medium hover:bg-teal-400/24 active:scale-95 transition"
            >
              載入繁中示範專案
            </button>
          </div>
        </section>
      )}

      {/* Project Switcher Sheet */}
      <BottomSheet
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="切換語音轉錄專案"
        subtitle={`本機 IndexedDB 共存有 ${sttProjects.length} 筆轉錄紀錄`}
      >
        <div className="space-y-2">
          {sttProjects.map((item) => {
            const isActive = item.id === activeProject?.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveSttId(item.id);
                  setPickerOpen(false);
                  haptic(8);
                }}
                className={`w-full text-left p-3 rounded-xl border transition ${
                  isActive
                    ? 'bg-teal-400/12 border-teal-400/35'
                    : 'bg-[#1A202E] border-white/[0.06] hover:border-white/[0.14]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13.5px] font-medium text-slate-100 truncate">
                    {item.title}
                  </span>
                  {isActive && <Check className="w-4 h-4 text-teal-300 shrink-0" />}
                </div>
                <p className="text-[11px] font-mono text-slate-400 mt-1">
                  {item.segments.length} 句 · {formatDuration(item.durationSec)} ·{' '}
                  {getShortModelName(item.modelName, 'stt')}
                </p>
              </button>
            );
          })}
        </div>
      </BottomSheet>

      {/* Quick Rename Sheet */}
      <BottomSheet
        open={renameOpen}
        onClose={() => setRenameOpen(false)}
        title="重新命名轉錄專案"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (activeProject && renameValue.trim()) {
              renameProject(activeProject.id, renameValue);
              setRenameOpen(false);
            }
          }}
          className="space-y-4"
        >
          <input
            type="text"
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            placeholder="輸入新的專案名稱"
            autoFocus
            className="w-full h-11 px-3.5 rounded-xl bg-[#0D1119] border border-white/[0.12] text-[14px] text-slate-100 focus:outline-none focus:border-teal-400/60"
          />
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setRenameOpen(false)}
              className="h-11 rounded-xl bg-white/[0.06] text-slate-300 text-[13px] font-medium"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!renameValue.trim()}
              className="h-11 rounded-xl bg-teal-400 text-[#051414] text-[13px] font-semibold disabled:opacity-40"
            >
              儲存名稱
            </button>
          </div>
        </form>
      </BottomSheet>
    </div>
  );
};
