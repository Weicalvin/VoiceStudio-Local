import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  Copy,
  Database,
  Download,
  ExternalLink,
  FolderOpen,
  Mic,
  Pencil,
  Play,
  RotateCcw,
  Search,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import type { ProjectRecord } from '../../types/studio';
import { useStudioStore } from '../../hooks/useStudioStore';
import { getLanguageLabel, getShortModelName } from '../../lib/constants';
import {
  copyTextToClipboard,
  formatBytes,
  formatDuration,
  formatRelativeTime,
  sanitizeFileName,
} from '../../lib/format';
import { serializeToSrt, serializeToTxt } from '../../lib/srt';
import { convertAudioBlobToFormat } from '../../lib/audio';
import { exportBlobFile, exportTextFile } from '../../lib/download';
import { WaveformPlayer } from '../WaveformPlayer';
import { BottomSheet } from '../BottomSheet';

type FilterKind = 'all' | 'stt' | 'tts';
type SortMode = 'updated' | 'created' | 'duration' | 'title';

export const ProjectsTab: React.FC = () => {
  const {
    projects,
    storageStats,
    openProjectInStudio,
    renameProject,
    deleteProjectOptimistic,
    loadAudioBlob,
    restoreDemoData,
    setActiveTab,
    pushToast,
    haptic,
  } = useStudioStore();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterKind>('all');
  const [sortBy, setSortBy] = useState<SortMode>('updated');
  const [expandedPlayId, setExpandedPlayId] = useState<string | null>(null);
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Rename / Notes Bottom Sheet
  const [editingProject, setEditingProject] = useState<ProjectRecord | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [notesDraft, setNotesDraft] = useState('');

  // Export options Bottom Sheet
  const [exportTarget, setExportTarget] = useState<ProjectRecord | null>(null);
  const [isExportingAudio, setIsExportingAudio] = useState(false);

  // Load audio blob for inline quick-listen card
  useEffect(() => {
    let alive = true;
    setPreviewBlob(null);
    if (!expandedPlayId) return;
    const item = projects.find((p) => p.id === expandedPlayId);
    if (!item?.audioId) return;
    void loadAudioBlob(item.audioId).then((blob) => {
      if (alive) setPreviewBlob(blob);
    });
    return () => {
      alive = false;
    };
  }, [expandedPlayId, projects, loadAudioBlob]);

  const filteredProjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = projects.filter((p) => {
      if (filter !== 'all' && p.kind !== filter) return false;
      if (!q) return true;
      const hay =
        p.kind === 'stt'
          ? `${p.title} ${p.fullText} ${p.sourceFileName} ${p.modelName} ${p.notes ?? ''}`
          : `${p.title} ${p.text} ${p.voiceName} ${p.modelName} ${p.notes ?? ''}`;
      return hay.toLowerCase().includes(q);
    });

    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'created':
          return b.createdAt - a.createdAt;
        case 'duration':
          return b.durationSec - a.durationSec;
        case 'title':
          return a.title.localeCompare(b.title, 'zh-Hant');
        case 'updated':
        default:
          return b.updatedAt - a.updatedAt;
      }
    });
  }, [projects, query, filter, sortBy]);

  const handleCopyText = useCallback(
    async (project: ProjectRecord) => {
      const content =
        project.kind === 'stt'
          ? serializeToTxt(project.segments, false)
          : project.text;
      const ok = await copyTextToClipboard(content);
      if (ok) {
        setCopiedId(project.id);
        haptic(10);
        window.setTimeout(() => setCopiedId(null), 1500);
        pushToast({
          tone: 'success',
          message: project.kind === 'stt' ? '已複製逐字稿文字' : '已複製語音合成文本',
        });
      } else {
        pushToast({ tone: 'error', message: '剪貼簿存取失敗' });
      }
    },
    [haptic, pushToast]
  );

  const handleExportItem = useCallback(
    async (project: ProjectRecord, fmt: 'srt' | 'txt' | 'wav' | 'mp3') => {
      haptic(12);
      const base = sanitizeFileName(project.title, 'voicestudio');

      if (project.kind === 'stt' && (fmt === 'srt' || fmt === 'txt')) {
        const text =
          fmt === 'srt'
            ? serializeToSrt(project.segments)
            : serializeToTxt(project.segments, project.timestampsEnabled);
        const res = await exportTextFile(text, `${base}.${fmt}`);
        pushToast({ tone: 'success', message: `已匯出 ${res.fileName}` });
        setExportTarget(null);
        return;
      }

      if (fmt === 'wav' || fmt === 'mp3') {
        setIsExportingAudio(true);
        try {
          const blob = await loadAudioBlob(project.audioId);
          if (!blob) {
            pushToast({ tone: 'warning', message: '找不到此專案的本機音訊檔案' });
            return;
          }
          const converted = await convertAudioBlobToFormat(blob, fmt);
          const res = await exportBlobFile(converted, `${base}.${fmt}`);
          pushToast({
            tone: 'success',
            message: `已匯出 ${res.fileName}（${formatBytes(converted.size)}）`,
          });
          setExportTarget(null);
        } catch (err) {
          pushToast({
            tone: 'error',
            message: `匯出失敗：${err instanceof Error ? err.message : '未知錯誤'}`,
          });
        } finally {
          setIsExportingAudio(false);
        }
      }
    },
    [haptic, loadAudioBlob, pushToast]
  );

  const handleExportJsonBackup = useCallback(async () => {
    const payload = {
      app: 'VoiceStudio Local Mobile',
      exportedAt: new Date().toISOString(),
      count: projects.length,
      projects,
    };
    const stamp = new Date().toISOString().slice(0, 10);
    const res = await exportTextFile(
      JSON.stringify(payload, null, 2),
      `voicestudio-backup-${stamp}.json`,
      'application/json;charset=utf-8'
    );
    haptic(12);
    pushToast({ tone: 'success', message: `已匯出全部專案備份 ${res.fileName}` });
  }, [projects, haptic, pushToast]);

  const cycleSort = () => {
    const order: SortMode[] = ['updated', 'created', 'duration', 'title'];
    const next = order[(order.indexOf(sortBy) + 1) % order.length];
    setSortBy(next);
    haptic(6);
  };

  const sortLabel: Record<SortMode, string> = {
    updated: '最近更新',
    created: '最新建立',
    duration: '時長優先',
    title: '名稱 A-Z',
  };

  const sttCount = useMemo(() => projects.filter((p) => p.kind === 'stt').length, [projects]);
  const ttsCount = useMemo(() => projects.filter((p) => p.kind === 'tts').length, [projects]);

  return (
    <div className="px-4 pt-3.5 pb-6 space-y-3.5">
      {/* Header + Local IndexedDB Storage Summary */}
      <section className="rounded-2xl bg-[#141822] border border-white/[0.07] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-[14.5px] font-semibold text-slate-100">專案紀錄</h1>
            <p className="text-[11px] text-slate-400 flex items-center gap-1.5 mt-0.5 font-mono">
              <Database className="w-3 h-3 text-teal-400" />
              <span>IndexedDB · {projects.length} 筆</span>
              <span className="text-slate-600">·</span>
              <span>{formatBytes(storageStats.estimatedBytes)}</span>
            </p>
          </div>

          {projects.length > 0 && (
            <button
              type="button"
              onClick={() => void handleExportJsonBackup()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/[0.06] border border-white/[0.09] text-[11.5px] font-medium text-slate-200 hover:bg-white/[0.11] active:scale-95 transition"
            >
              <Download className="w-3.5 h-3.5 text-slate-400" />
              備份 JSON
            </button>
          )}
        </div>

        {/* Search Input */}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜尋標題、逐字稿文字、音色或模型…"
            aria-label="搜尋專案紀錄"
            className="w-full h-10 pl-9 pr-9 rounded-xl bg-[#0C1018] border border-white/[0.08] text-[13px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-teal-400/55 transition"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="清除搜尋字詞"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-100"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Filter pills + Sort button */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {(
              [
                { id: 'all', label: `全部 ${projects.length}` },
                { id: 'stt', label: `轉錄 ${sttCount}` },
                { id: 'tts', label: `合成 ${ttsCount}` },
              ] as const
            ).map((f) => {
              const active = filter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setFilter(f.id);
                    haptic(6);
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11.5px] font-medium border transition shrink-0 ${
                    active
                      ? f.id === 'tts'
                        ? 'bg-sky-400/16 border-sky-400/35 text-sky-200'
                        : 'bg-teal-400/16 border-teal-400/35 text-teal-200'
                      : 'bg-[#0E121A] border-white/[0.06] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={cycleSort}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] text-slate-400 hover:text-slate-200 hover:bg-white/[0.05] transition shrink-0"
            title="切換排序方式"
          >
            <ArrowUpDown className="w-3 h-3" />
            <span>{sortLabel[sortBy]}</span>
          </button>
        </div>
      </section>

      {/* Project List or Empty State */}
      {projects.length === 0 ? (
        <section className="rounded-2xl bg-[#141822] border border-dashed border-white/[0.10] px-5 py-12 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-white/[0.05] border border-white/[0.09] flex items-center justify-center text-slate-300">
            <FolderOpen className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h2 className="text-[15px] font-semibold text-slate-100">本機尚無任何專案紀錄</h2>
            <p className="text-[12.5px] text-slate-400 max-w-[300px] mx-auto leading-relaxed">
              所有語音轉錄（STT）與語音合成（TTS）結果皆會自動持久化儲存於裝置的 IndexedDB，方便隨時編輯與匯出。
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => setActiveTab('stt')}
              className="px-3.5 py-2 rounded-xl bg-teal-400 text-[#051414] text-[12.5px] font-semibold active:scale-95 transition"
            >
              開始語音轉錄
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('tts')}
              className="px-3.5 py-2 rounded-xl bg-sky-400/18 border border-sky-400/35 text-sky-200 text-[12.5px] font-medium active:scale-95 transition"
            >
              開始語音合成
            </button>
            <button
              type="button"
              onClick={() => void restoreDemoData()}
              className="px-3.5 py-2 rounded-xl bg-white/[0.06] border border-white/[0.09] text-slate-300 text-[12.5px] font-medium inline-flex items-center gap-1 active:scale-95 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              載入示範數據
            </button>
          </div>
        </section>
      ) : filteredProjects.length === 0 ? (
        <section className="rounded-2xl bg-[#141822] border border-white/[0.07] px-5 py-10 text-center space-y-3">
          <Search className="w-7 h-7 mx-auto text-slate-600" />
          <div className="space-y-1">
            <p className="text-[14px] font-medium text-slate-200">找不到符合條件的紀錄</p>
            <p className="text-[12px] text-slate-500">
              關鍵字「{query}」沒有對應的{filter === 'stt' ? '轉錄' : filter === 'tts' ? '合成' : ''}專案
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setFilter('all');
            }}
            className="px-3.5 py-1.5 rounded-xl bg-white/[0.07] text-slate-200 text-[12px] font-medium hover:bg-white/[0.12] transition"
          >
            清除篩選條件
          </button>
        </section>
      ) : (
        <div className="space-y-2.5">
          {filteredProjects.map((project) => {
            const isStt = project.kind === 'stt';
            const isPlayOpen = expandedPlayId === project.id;
            const previewText = isStt ? project.fullText.replace(/\n+/g, ' ') : project.text;

            return (
              <article
                key={project.id}
                className="rounded-2xl bg-[#141822] border border-white/[0.07] hover:border-white/[0.12] transition overflow-hidden"
              >
                <div className="p-3.5 space-y-2">
                  {/* Top badge row */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-mono font-semibold border shrink-0 ${
                          isStt
                            ? 'bg-teal-400/12 text-teal-300 border-teal-400/25'
                            : 'bg-sky-400/12 text-sky-300 border-sky-400/25'
                        }`}
                      >
                        {isStt ? <Mic className="w-2.5 h-2.5" /> : <Volume2 className="w-2.5 h-2.5" />}
                        {isStt ? 'STT' : 'TTS'}
                      </span>

                      {project.isDemo && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-400/12 text-amber-300 border border-amber-400/20 shrink-0">
                          示範
                        </span>
                      )}

                      <span className="text-[10.5px] font-mono text-slate-500 truncate">
                        {getShortModelName(project.modelName, project.kind)}
                      </span>
                    </div>

                    <span className="text-[10.5px] text-slate-500 shrink-0">
                      {formatRelativeTime(project.updatedAt)}
                    </span>
                  </div>

                  {/* Title & snippet (tap to open in editor) */}
                  <button
                    type="button"
                    onClick={() => openProjectInStudio(project)}
                    className="w-full text-left group space-y-1"
                  >
                    <h2 className="text-[14px] font-semibold text-slate-100 group-hover:text-teal-200 transition leading-snug">
                      {project.title}
                    </h2>
                    <p className="text-[12.5px] text-slate-400 line-clamp-2 leading-relaxed">
                      {previewText}
                    </p>
                  </button>

                  {project.notes && (
                    <p className="text-[11px] text-slate-500 bg-white/[0.03] px-2.5 py-1 rounded-lg border border-white/[0.04]">
                      備註：{project.notes}
                    </p>
                  )}

                  {/* Metadata metrics */}
                  <div className="flex items-center gap-2 flex-wrap text-[11px] font-mono text-slate-500 pt-0.5">
                    <span>{formatDuration(project.durationSec)}</span>
                    <span>·</span>
                    {isStt ? (
                      <>
                        <span>{project.segments.length} 段字幕</span>
                        <span>·</span>
                        <span>{getLanguageLabel(project.detectedLanguage ?? project.language)}</span>
                      </>
                    ) : (
                      <>
                        <span className="font-sans">{project.voiceName}</span>
                        <span>·</span>
                        <span>{project.speed.toFixed(2)}x</span>
                        <span>·</span>
                        <span>{formatBytes(project.audioSizeBytes)}</span>
                      </>
                    )}
                  </div>

                  {/* Inline quick waveform preview */}
                  {isPlayOpen && (
                    <div className="pt-1.5">
                      <WaveformPlayer
                        audioBlob={previewBlob}
                        peaks={project.peaks}
                        durationHint={project.durationSec}
                        accent={isStt ? 'teal' : 'sky'}
                        compact
                      />
                    </div>
                  )}
                </div>

                {/* Single-hand CRUD Action Strip */}
                <div className="flex items-center justify-between gap-1 px-2.5 py-2 bg-[#0F131C] border-t border-white/[0.05] overflow-x-auto no-scrollbar">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => openProjectInStudio(project)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium transition active:scale-95 ${
                        isStt
                          ? 'bg-teal-400/14 text-teal-200 hover:bg-teal-400/24'
                          : 'bg-sky-400/14 text-sky-200 hover:bg-sky-400/24'
                      }`}
                    >
                      <ExternalLink className="w-3 h-3" />
                      開啟
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setExpandedPlayId((cur) => (cur === project.id ? null : project.id));
                        haptic(6);
                      }}
                      className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11.5px] transition active:scale-95 ${
                        isPlayOpen
                          ? 'bg-white/[0.12] text-slate-100'
                          : 'text-slate-400 hover:text-slate-100 hover:bg-white/[0.06]'
                      }`}
                    >
                      <Play className="w-3 h-3" />
                      試聽
                    </button>
                  </div>

                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => void handleCopyText(project)}
                      aria-label="複製文字"
                      title="複製文字"
                      className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] active:scale-90 transition"
                    >
                      {copiedId === project.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setEditingProject(project);
                        setTitleDraft(project.title);
                        setNotesDraft(project.notes ?? '');
                        haptic(6);
                      }}
                      aria-label="重新命名"
                      title="重新命名與備註"
                      className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] active:scale-90 transition"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setExportTarget(project);
                        haptic(6);
                      }}
                      aria-label="匯出檔案"
                      title="匯出檔案"
                      className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] active:scale-90 transition"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => deleteProjectOptimistic(project.id)}
                      aria-label={`刪除 ${project.title}`}
                      title="刪除紀錄"
                      className="p-2 rounded-lg text-slate-500 hover:text-rose-300 hover:bg-rose-500/12 active:scale-90 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Rename & Notes Bottom Sheet */}
      <BottomSheet
        open={editingProject !== null}
        onClose={() => setEditingProject(null)}
        title="編輯專案資訊"
        subtitle="樂觀更新 · 即時同步至本機 IndexedDB"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (editingProject && titleDraft.trim()) {
              renameProject(editingProject.id, titleDraft, notesDraft);
              setEditingProject(null);
            }
          }}
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <label htmlFor="rename-title-input" className="text-[12px] font-medium text-slate-300">
              專案標題
            </label>
            <input
              id="rename-title-input"
              type="text"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              autoFocus
              placeholder="輸入專案標題"
              className="w-full h-11 px-3.5 rounded-xl bg-[#0C1018] border border-white/[0.12] text-[14px] text-slate-100 focus:outline-none focus:border-teal-400/60"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="rename-notes-input" className="text-[12px] font-medium text-slate-300">
              備註（選填）
            </label>
            <textarea
              id="rename-notes-input"
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              rows={2}
              placeholder="例如：客戶校稿版本、Podcast 第 42 集…"
              className="w-full p-3 rounded-xl bg-[#0C1018] border border-white/[0.10] text-[13px] text-slate-100 focus:outline-none focus:border-teal-400/60 resize-none"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setEditingProject(null)}
              className="h-11 rounded-xl bg-white/[0.06] text-slate-300 text-[13px] font-medium"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={!titleDraft.trim()}
              className="h-11 rounded-xl bg-teal-400 text-[#051414] text-[13px] font-semibold disabled:opacity-40"
            >
              儲存變更
            </button>
          </div>
        </form>
      </BottomSheet>

      {/* Export Sheet */}
      <BottomSheet
        open={exportTarget !== null}
        onClose={() => !isExportingAudio && setExportTarget(null)}
        title="匯出專案檔案"
        subtitle={exportTarget?.title}
      >
        {exportTarget && (
          <div className="space-y-2.5">
            {exportTarget.kind === 'stt' && (
              <>
                <button
                  type="button"
                  onClick={() => void handleExportItem(exportTarget, 'srt')}
                  className="w-full flex items-center justify-between p-3.5 rounded-xl bg-teal-400/12 border border-teal-400/30 text-teal-100 hover:bg-teal-400/20 transition"
                >
                  <div className="text-left">
                    <p className="text-[13.5px] font-semibold">匯出 SRT 字幕檔（.srt）</p>
                    <p className="text-[11px] text-teal-200/70">標準 UTF-8 時間軸格式，適用剪輯軟體</p>
                  </div>
                  <Download className="w-4 h-4 text-teal-300" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportItem(exportTarget, 'txt')}
                  className="w-full flex items-center justify-between p-3.5 rounded-xl bg-[#1A202E] border border-white/[0.08] text-slate-100 hover:bg-[#22293A] transition"
                >
                  <div className="text-left">
                    <p className="text-[13.5px] font-semibold">匯出純文字逐字稿（.txt）</p>
                    <p className="text-[11px] text-slate-400">依專案時間戳記開關匯出文字稿</p>
                  </div>
                  <Download className="w-4 h-4 text-slate-400" />
                </button>
              </>
            )}

            <button
              type="button"
              disabled={isExportingAudio}
              onClick={() => void handleExportItem(exportTarget, 'wav')}
              className="w-full flex items-center justify-between p-3.5 rounded-xl bg-[#1A202E] border border-white/[0.08] text-slate-100 hover:bg-[#22293A] transition disabled:opacity-50"
            >
              <div className="text-left">
                <p className="text-[13.5px] font-semibold">匯出無損音訊（.wav）</p>
                <p className="text-[11px] text-slate-400">16-bit PCM 標準 WAV 音訊檔</p>
              </div>
              <Download className="w-4 h-4 text-sky-300" />
            </button>

            <button
              type="button"
              disabled={isExportingAudio}
              onClick={() => void handleExportItem(exportTarget, 'mp3')}
              className="w-full flex items-center justify-between p-3.5 rounded-xl bg-[#1A202E] border border-white/[0.08] text-slate-100 hover:bg-[#22293A] transition disabled:opacity-50"
            >
              <div className="text-left">
                <p className="text-[13.5px] font-semibold">
                  {isExportingAudio ? '正在編碼 MP3…' : '匯出壓縮音訊（.mp3）'}
                </p>
                <p className="text-[11px] text-slate-400">本機即時編碼 128 kbps MP3，體積小巧</p>
              </div>
              <Download className="w-4 h-4 text-slate-400" />
            </button>
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
