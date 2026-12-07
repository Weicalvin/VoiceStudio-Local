import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AudioAssetRecord,
  ConnectionState,
  ConnectionTestResult,
  EngineSettings,
  ProjectRecord,
  SrtSegment,
  StorageStats,
  SttProjectRecord,
  TabId,
  ToastItem,
  TtsProjectRecord,
  VoiceProfile,
} from '../types/studio';
import {
  clearAllLocalData,
  computeStorageStats,
  deleteAudioAsset,
  deleteCustomVoiceRecord,
  deleteProjectRecord,
  getAudioAsset,
  hasBeenSeeded,
  listCustomVoices,
  listProjects,
  loadEngineSettings,
  markSeeded,
  putAudioAsset,
  putCustomVoice,
  putProject,
  saveEngineSettings,
} from '../lib/db';
import { BUILTIN_VOICES, DEFAULT_ENGINE_SETTINGS } from '../lib/constants';
import { buildDemoSeedBundle } from '../lib/seed';
import { generateId, triggerHaptic } from '../lib/format';
import { joinSegmentsText } from '../lib/srt';
import { testEngineConnection } from '../services/engineClient';

interface StudioContextValue {
  // Hydration
  isReady: boolean;
  // Navigation
  activeTab: TabId;
  setActiveTab: (tab: TabId) => void;
  // Engine state & settings
  settings: EngineSettings;
  updateSettings: (patch: Partial<EngineSettings>) => void;
  resetSettings: () => void;
  connectionState: ConnectionState;
  lastConnectionTest: ConnectionTestResult | null;
  runConnectionTest: (silent?: boolean) => Promise<ConnectionTestResult>;
  // Projects CRUD
  projects: ProjectRecord[];
  activeSttId: string | null;
  setActiveSttId: (id: string | null) => void;
  activeTtsId: string | null;
  setActiveTtsId: (id: string | null) => void;
  openProjectInStudio: (project: ProjectRecord) => void;
  saveSttProject: (project: SttProjectRecord, audioBlob?: Blob) => Promise<void>;
  saveTtsProject: (project: TtsProjectRecord, audioBlob?: Blob) => Promise<void>;
  updateSttSegments: (projectId: string, segments: SrtSegment[], timestampsEnabled?: boolean) => void;
  renameProject: (projectId: string, newTitle: string, notes?: string) => void;
  deleteProjectOptimistic: (projectId: string) => void;
  // Voices (built-in + custom cloned)
  customVoices: VoiceProfile[];
  allVoices: VoiceProfile[];
  addCustomVoice: (voice: VoiceProfile, refAudioBlob: Blob) => Promise<void>;
  deleteCustomVoice: (voiceId: string) => void;
  // Audio blob loading
  loadAudioBlob: (audioId?: string) => Promise<Blob | null>;
  // Storage & maintenance
  storageStats: StorageStats;
  refreshStorageStats: () => Promise<void>;
  restoreDemoData: () => Promise<void>;
  wipeAllData: () => Promise<void>;
  // Save status indicator
  lastSavedAt: number | null;
  // Toasts
  toasts: ToastItem[];
  pushToast: (toast: Omit<ToastItem, 'id'>) => string;
  dismissToast: (id: string) => void;
  // Haptics shortcut
  haptic: (ms?: number) => void;
}

const StudioContext = createContext<StudioContextValue | null>(null);

const EMPTY_STATS: StorageStats = {
  totalProjects: 0,
  sttCount: 0,
  ttsCount: 0,
  clonedVoiceCount: 0,
  audioBlobCount: 0,
  estimatedBytes: 0,
};

export const StudioProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isReady, setIsReady] = useState(false);
  const [activeTab, setActiveTabRaw] = useState<TabId>('stt');
  const [settings, setSettings] = useState<EngineSettings>(() => loadEngineSettings());
  const [connectionState, setConnectionState] = useState<ConnectionState>('checking');
  const [lastConnectionTest, setLastConnectionTest] = useState<ConnectionTestResult | null>(null);

  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [customVoices, setCustomVoices] = useState<VoiceProfile[]>([]);
  const [activeSttId, setActiveSttId] = useState<string | null>(null);
  const [activeTtsId, setActiveTtsId] = useState<string | null>(null);
  const [storageStats, setStorageStats] = useState<StorageStats>(EMPTY_STATS);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // In-memory Blob cache for instant playback switching
  const blobCacheRef = useRef<Map<string, Blob>>(new Map());
  // Pending soft-deletions for Undo support
  const pendingDeletesRef = useRef<
    Map<string, { timer: number; project: ProjectRecord; audioAsset?: AudioAssetRecord }>
  >(new Map());
  // Debounce timers & pending dirty snapshots for inline SRT typing writes
  const saveTimersRef = useRef<Map<string, number>>(new Map());
  const dirtyProjectsRef = useRef<Map<string, SttProjectRecord>>(new Map());

  useEffect(() => {
    const flushDirty = () => {
      saveTimersRef.current.forEach((timer) => window.clearTimeout(timer));
      saveTimersRef.current.clear();
      dirtyProjectsRef.current.forEach((rec) => {
        void putProject(rec);
      });
      dirtyProjectsRef.current.clear();
    };
    window.addEventListener('pagehide', flushDirty);
    return () => {
      window.removeEventListener('pagehide', flushDirty);
      flushDirty();
    };
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast: Omit<ToastItem, 'id'>): string => {
      const id = generateId('toast');
      const item: ToastItem = { ...toast, id };
      setToasts((prev) => [...prev.slice(-2), item]);
      const duration = toast.durationMs ?? (toast.actionLabel ? 5500 : 2800);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
      return id;
    },
    []
  );

  const haptic = useCallback(
    (ms = 10) => {
      triggerHaptic(settings.hapticFeedback, ms);
    },
    [settings.hapticFeedback]
  );

  const setActiveTab = useCallback(
    (tab: TabId) => {
      setActiveTabRaw(tab);
      haptic(8);
    },
    [haptic]
  );

  const refreshStorageStats = useCallback(async () => {
    try {
      const stats = await computeStorageStats();
      setStorageStats(stats);
    } catch {
      // Ignore stats calculation errors
    }
  }, []);

  const runConnectionTest = useCallback(
    async (silent = false, customSettings?: EngineSettings): Promise<ConnectionTestResult> => {
      const target = customSettings ?? settings;
      setConnectionState('checking');
      const result = await testEngineConnection(target, { silentBoot: silent });
      setConnectionState(result.resolvedState);
      setLastConnectionTest(result);
      if (!silent) {
        const tone =
          result.resolvedState === 'connected-http' || result.resolvedState === 'connected-bridge'
            ? 'success'
            : result.resolvedState === 'offline'
              ? 'warning'
              : 'info';
        pushToast({ tone, message: result.summary, durationMs: 3800 });
      }
      return result;
    },
    [settings, pushToast]
  );

  // Initial hydration + first-run seed
  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        let loadedProjects = await listProjects();
        let loadedVoices = await listCustomVoices();

        if (!hasBeenSeeded() && loadedProjects.length === 0) {
          const seed = buildDemoSeedBundle();
          await Promise.all([
            ...seed.audioAssets.map((a) => {
              blobCacheRef.current.set(a.id, a.blob);
              return putAudioAsset(a);
            }),
            ...seed.projects.map((p) => putProject(p)),
            ...seed.customVoices.map((v) => putCustomVoice(v)),
          ]);
          markSeeded(true);
          loadedProjects = seed.projects.sort((a, b) => b.updatedAt - a.updatedAt);
          loadedVoices = seed.customVoices;
        }

        if (cancelled) return;

        setProjects(loadedProjects);
        setCustomVoices(loadedVoices);

        const firstStt = loadedProjects.find((p) => p.kind === 'stt');
        const firstTts = loadedProjects.find((p) => p.kind === 'tts');
        setActiveSttId(firstStt?.id ?? null);
        setActiveTtsId(firstTts?.id ?? null);

        const stats = await computeStorageStats();
        if (!cancelled) {
          setStorageStats(stats);
          setIsReady(true);
        }
      } catch {
        // Fallback: still boot cleanly with in-memory demo data even if IndexedDB is restricted
        if (!cancelled) {
          const seed = buildDemoSeedBundle();
          seed.audioAssets.forEach((a) => blobCacheRef.current.set(a.id, a.blob));
          setProjects(seed.projects);
          setCustomVoices(seed.customVoices);
          setActiveSttId(seed.projects.find((p) => p.kind === 'stt')?.id ?? null);
          setActiveTtsId(seed.projects.find((p) => p.kind === 'tts')?.id ?? null);
          setIsReady(true);
        }
      }
    }

    bootstrap();

    // Silent connection check on boot
    const initialSettings = loadEngineSettings();
    testEngineConnection(initialSettings, { silentBoot: true }).then((result) => {
      if (!cancelled) {
        setConnectionState(result.resolvedState);
        setLastConnectionTest(result);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const updateSettings = useCallback((patch: Partial<EngineSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveEngineSettings(next);
      if (patch.mode && patch.mode !== prev.mode) {
        if (patch.mode === 'mock') {
          setConnectionState('mock');
        }
      }
      return next;
    });
  }, []);

  const resetSettings = useCallback(() => {
    const fresh = { ...DEFAULT_ENGINE_SETTINGS };
    setSettings(fresh);
    saveEngineSettings(fresh);
    pushToast({ tone: 'info', message: '已還原預設引擎連線設定（127.0.0.1:8000）' });
    void runConnectionTest(true, fresh);
  }, [pushToast, runConnectionTest]);

  const loadAudioBlob = useCallback(async (audioId?: string): Promise<Blob | null> => {
    if (!audioId) return null;
    const cached = blobCacheRef.current.get(audioId);
    if (cached) return cached;
    try {
      const rec = await getAudioAsset(audioId);
      if (rec?.blob) {
        blobCacheRef.current.set(audioId, rec.blob);
        return rec.blob;
      }
    } catch {
      // Ignore read errors
    }
    return null;
  }, []);

  const saveSttProject = useCallback(
    async (project: SttProjectRecord, audioBlob?: Blob) => {
      // Optimistic state update
      setProjects((prev) => {
        const filtered = prev.filter((p) => p.id !== project.id);
        return [project, ...filtered].sort((a, b) => b.updatedAt - a.updatedAt);
      });
      setActiveSttId(project.id);
      setLastSavedAt(Date.now());

      if (audioBlob && project.audioId) {
        blobCacheRef.current.set(project.audioId, audioBlob);
        try {
          await putAudioAsset({
            id: project.audioId,
            blob: audioBlob,
            mimeType: audioBlob.type || project.sourceMimeType || 'audio/wav',
            sizeBytes: audioBlob.size,
            createdAt: project.createdAt,
          });
        } catch {
          pushToast({ tone: 'warning', message: '音訊檔案較大，暫存於記憶體中（字幕已保存）' });
        }
      }

      try {
        await putProject(project);
        void refreshStorageStats();
      } catch {
        pushToast({ tone: 'error', message: '寫入本機 IndexedDB 失敗，請確認儲存空間' });
      }
    },
    [pushToast, refreshStorageStats]
  );

  const saveTtsProject = useCallback(
    async (project: TtsProjectRecord, audioBlob?: Blob) => {
      // Optimistic state update
      setProjects((prev) => {
        const filtered = prev.filter((p) => p.id !== project.id);
        return [project, ...filtered].sort((a, b) => b.updatedAt - a.updatedAt);
      });
      setActiveTtsId(project.id);
      setLastSavedAt(Date.now());

      if (audioBlob && project.audioId) {
        blobCacheRef.current.set(project.audioId, audioBlob);
        try {
          await putAudioAsset({
            id: project.audioId,
            blob: audioBlob,
            mimeType: audioBlob.type || project.audioMimeType || 'audio/wav',
            sizeBytes: audioBlob.size,
            createdAt: project.createdAt,
          });
        } catch {
          pushToast({ tone: 'warning', message: '合成音訊寫入 IndexedDB 失敗，暫存於記憶體' });
        }
      }

      try {
        await putProject(project);
        void refreshStorageStats();
      } catch {
        pushToast({ tone: 'error', message: '紀錄寫入本機資料庫失敗' });
      }
    },
    [pushToast, refreshStorageStats]
  );

  const updateSttSegments = useCallback(
    (projectId: string, segments: SrtSegment[], timestampsEnabled?: boolean) => {
      const updatedAt = Date.now();
      let updatedRecord: SttProjectRecord | null = null;

      setProjects((prev) =>
        prev.map((item) => {
          if (item.id !== projectId || item.kind !== 'stt') return item;
          updatedRecord = {
            ...item,
            segments,
            fullText: joinSegmentsText(segments),
            timestampsEnabled: timestampsEnabled ?? item.timestampsEnabled,
            updatedAt,
          };
          return updatedRecord;
        })
      );
      setLastSavedAt(updatedAt);

      if (updatedRecord) {
        dirtyProjectsRef.current.set(projectId, updatedRecord);
      }

      const existingTimer = saveTimersRef.current.get(projectId);
      if (existingTimer) window.clearTimeout(existingTimer);

      const timer = window.setTimeout(() => {
        saveTimersRef.current.delete(projectId);
        const latest = dirtyProjectsRef.current.get(projectId);
        dirtyProjectsRef.current.delete(projectId);
        if (latest) {
          void putProject(latest).then(() => refreshStorageStats());
        }
      }, 240);
      saveTimersRef.current.set(projectId, timer);
    },
    [refreshStorageStats]
  );

  const renameProject = useCallback(
    (projectId: string, newTitle: string, notes?: string) => {
      const trimmed = newTitle.trim();
      if (!trimmed) return;
      const updatedAt = Date.now();
      let snapshot: ProjectRecord | null = null;

      // Optimistic UI update
      setProjects((prev) =>
        prev.map((p) => {
          if (p.id !== projectId) return p;
          snapshot = {
            ...p,
            title: trimmed,
            notes: notes !== undefined ? notes.trim() || undefined : p.notes,
            updatedAt,
          };
          return snapshot;
        })
      );
      setLastSavedAt(updatedAt);
      haptic(10);
      pushToast({ tone: 'success', message: `已更新專案名稱「${trimmed}」` });

      if (snapshot) {
        void putProject(snapshot).then(() => refreshStorageStats());
      }
    },
    [haptic, pushToast, refreshStorageStats]
  );

  const deleteProjectOptimistic = useCallback(
    (projectId: string) => {
      const target = projects.find((p) => p.id === projectId);
      if (!target) return;

      haptic(14);

      // Optimistically remove from list immediately
      const remaining = projects.filter((p) => p.id !== projectId);
      setProjects(remaining);

      if (activeSttId === projectId) {
        setActiveSttId(remaining.find((p) => p.kind === 'stt')?.id ?? null);
      }
      if (activeTtsId === projectId) {
        setActiveTtsId(remaining.find((p) => p.kind === 'tts')?.id ?? null);
      }

      const cachedBlob = target.audioId ? blobCacheRef.current.get(target.audioId) : undefined;
      const audioAsset: AudioAssetRecord | undefined =
        cachedBlob && target.audioId
          ? {
              id: target.audioId,
              blob: cachedBlob,
              mimeType: cachedBlob.type || 'audio/wav',
              sizeBytes: cachedBlob.size,
              createdAt: target.createdAt,
            }
          : undefined;

      // Schedule actual IndexedDB deletion so Undo restores cleanly without data loss
      const timer = window.setTimeout(async () => {
        pendingDeletesRef.current.delete(projectId);
        try {
          await deleteProjectRecord(projectId);
          if (target.audioId) {
            blobCacheRef.current.delete(target.audioId);
            await deleteAudioAsset(target.audioId);
          }
          void refreshStorageStats();
        } catch {
          // Ignore cleanup errors
        }
      }, 5600);

      pendingDeletesRef.current.set(projectId, { timer, project: target, audioAsset });

      pushToast({
        tone: 'info',
        message: `已刪除「${target.title}」`,
        actionLabel: '復原',
        durationMs: 5400,
        onAction: () => {
          const pending = pendingDeletesRef.current.get(projectId);
          if (!pending) return;
          window.clearTimeout(pending.timer);
          pendingDeletesRef.current.delete(projectId);
          setProjects((prev) =>
            [pending.project, ...prev.filter((p) => p.id !== projectId)].sort(
              (a, b) => b.updatedAt - a.updatedAt
            )
          );
          if (pending.project.kind === 'stt' && !activeSttId) {
            setActiveSttId(pending.project.id);
          }
          if (pending.project.kind === 'tts' && !activeTtsId) {
            setActiveTtsId(pending.project.id);
          }
          haptic(10);
          pushToast({ tone: 'success', message: '已復原刪除的專案紀錄', durationMs: 2000 });
        },
      });
    },
    [projects, activeSttId, activeTtsId, haptic, pushToast, refreshStorageStats]
  );

  const openProjectInStudio = useCallback(
    (project: ProjectRecord) => {
      haptic(10);
      if (project.kind === 'stt') {
        setActiveSttId(project.id);
        setActiveTabRaw('stt');
      } else {
        setActiveTtsId(project.id);
        setActiveTabRaw('tts');
      }
    },
    [haptic]
  );

  const addCustomVoice = useCallback(
    async (voice: VoiceProfile, refAudioBlob: Blob) => {
      // Optimistic add
      setCustomVoices((prev) => [voice, ...prev.filter((v) => v.id !== voice.id)]);
      if (voice.refAudioId) {
        blobCacheRef.current.set(voice.refAudioId, refAudioBlob);
        await putAudioAsset({
          id: voice.refAudioId,
          blob: refAudioBlob,
          mimeType: refAudioBlob.type || 'audio/wav',
          sizeBytes: refAudioBlob.size,
          createdAt: voice.createdAt ?? Date.now(),
        });
      }
      await putCustomVoice(voice);
      void refreshStorageStats();
      haptic(12);
      pushToast({ tone: 'success', message: `已建立自訂克隆音色「${voice.name}」` });
    },
    [haptic, pushToast, refreshStorageStats]
  );

  const deleteCustomVoice = useCallback(
    (voiceId: string) => {
      const target = customVoices.find((v) => v.id === voiceId);
      if (!target) return;
      setCustomVoices((prev) => prev.filter((v) => v.id !== voiceId));
      void (async () => {
        await deleteCustomVoiceRecord(voiceId);
        if (target.refAudioId) {
          blobCacheRef.current.delete(target.refAudioId);
          await deleteAudioAsset(target.refAudioId);
        }
        void refreshStorageStats();
      })();
      haptic(12);
      pushToast({ tone: 'info', message: `已移除克隆音色「${target.name}」` });
    },
    [customVoices, haptic, pushToast, refreshStorageStats]
  );

  const restoreDemoData = useCallback(async () => {
    const seed = buildDemoSeedBundle();
    await Promise.all([
      ...seed.audioAssets.map((a) => {
        blobCacheRef.current.set(a.id, a.blob);
        return putAudioAsset(a);
      }),
      ...seed.projects.map((p) => putProject(p)),
      ...seed.customVoices.map((v) => putCustomVoice(v)),
    ]);
    markSeeded(true);
    const [allProj, allCustom] = await Promise.all([listProjects(), listCustomVoices()]);
    setProjects(allProj);
    setCustomVoices(allCustom);
    setActiveSttId(allProj.find((p) => p.kind === 'stt')?.id ?? null);
    setActiveTtsId(allProj.find((p) => p.kind === 'tts')?.id ?? null);
    await refreshStorageStats();
    haptic(14);
    pushToast({ tone: 'success', message: '已重新載入繁體中文示範專案與音訊' });
  }, [haptic, pushToast, refreshStorageStats]);

  const wipeAllData = useCallback(async () => {
    // Cancel pending undo deletes
    pendingDeletesRef.current.forEach((p) => window.clearTimeout(p.timer));
    pendingDeletesRef.current.clear();

    await clearAllLocalData();
    blobCacheRef.current.clear();
    // Keep seeded marker true so clearing stays genuinely empty until user restores demos
    markSeeded(true);
    setProjects([]);
    setCustomVoices([]);
    setActiveSttId(null);
    setActiveTtsId(null);
    await refreshStorageStats();
    haptic(18);
    pushToast({ tone: 'info', message: '已清除所有本機專案、音訊與克隆音色' });
  }, [haptic, pushToast, refreshStorageStats]);

  const allVoices = useMemo(() => [...customVoices, ...BUILTIN_VOICES], [customVoices]);

  const value = useMemo<StudioContextValue>(
    () => ({
      isReady,
      activeTab,
      setActiveTab,
      settings,
      updateSettings,
      resetSettings,
      connectionState,
      lastConnectionTest,
      runConnectionTest: (silent?: boolean) => runConnectionTest(silent),
      projects,
      activeSttId,
      setActiveSttId,
      activeTtsId,
      setActiveTtsId,
      openProjectInStudio,
      saveSttProject,
      saveTtsProject,
      updateSttSegments,
      renameProject,
      deleteProjectOptimistic,
      customVoices,
      allVoices,
      addCustomVoice,
      deleteCustomVoice,
      loadAudioBlob,
      storageStats,
      refreshStorageStats,
      restoreDemoData,
      wipeAllData,
      lastSavedAt,
      toasts,
      pushToast,
      dismissToast,
      haptic,
    }),
    [
      isReady,
      activeTab,
      setActiveTab,
      settings,
      updateSettings,
      resetSettings,
      connectionState,
      lastConnectionTest,
      runConnectionTest,
      projects,
      activeSttId,
      activeTtsId,
      openProjectInStudio,
      saveSttProject,
      saveTtsProject,
      updateSttSegments,
      renameProject,
      deleteProjectOptimistic,
      customVoices,
      allVoices,
      addCustomVoice,
      deleteCustomVoice,
      loadAudioBlob,
      storageStats,
      refreshStorageStats,
      restoreDemoData,
      wipeAllData,
      lastSavedAt,
      toasts,
      pushToast,
      dismissToast,
      haptic,
    ]
  );

  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
};

export function useStudioStore(): StudioContextValue {
  const ctx = useContext(StudioContext);
  if (!ctx) {
    throw new Error('useStudioStore must be used inside StudioProvider');
  }
  return ctx;
}
