import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  AudioAssetRecord,
  EngineSettings,
  ProjectRecord,
  StorageStats,
  VoiceProfile,
} from '../types/studio';
import { DEFAULT_ENGINE_SETTINGS } from './constants';

const DB_NAME = 'voicestudio-local-db';
const DB_VERSION = 1;
const SETTINGS_KEY = 'voicestudio_local_settings_v1';
const SEEDED_KEY = 'voicestudio_local_seeded_v1';

interface VoiceStudioDB extends DBSchema {
  projects: {
    key: string;
    value: ProjectRecord;
    indexes: {
      'by-updated': number;
      'by-kind': string;
    };
  };
  audioAssets: {
    key: string;
    value: AudioAssetRecord;
  };
  customVoices: {
    key: string;
    value: VoiceProfile;
  };
}

let dbPromise: Promise<IDBPDatabase<VoiceStudioDB>> | null = null;

function getDb(): Promise<IDBPDatabase<VoiceStudioDB>> {
  if (!dbPromise) {
    dbPromise = openDB<VoiceStudioDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('projects')) {
          const store = db.createObjectStore('projects', { keyPath: 'id' });
          store.createIndex('by-updated', 'updatedAt');
          store.createIndex('by-kind', 'kind');
        }
        if (!db.objectStoreNames.contains('audioAssets')) {
          db.createObjectStore('audioAssets', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('customVoices')) {
          db.createObjectStore('customVoices', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

// ---------- LocalStorage: Engine Settings & Flags ----------

export function loadEngineSettings(): EngineSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_ENGINE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<EngineSettings>;
    return {
      ...DEFAULT_ENGINE_SETTINGS,
      ...parsed,
    };
  } catch {
    return { ...DEFAULT_ENGINE_SETTINGS };
  }
}

export function saveEngineSettings(settings: EngineSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function hasBeenSeeded(): boolean {
  try {
    return localStorage.getItem(SEEDED_KEY) === '1';
  } catch {
    return false;
  }
}

export function markSeeded(value = true): void {
  try {
    if (value) {
      localStorage.setItem(SEEDED_KEY, '1');
    } else {
      localStorage.removeItem(SEEDED_KEY);
    }
  } catch {
    // Ignore
  }
}

// ---------- IndexedDB: Projects ----------

export async function listProjects(): Promise<ProjectRecord[]> {
  const db = await getDb();
  const items = await db.getAll('projects');
  return items.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function putProject(project: ProjectRecord): Promise<void> {
  const db = await getDb();
  await db.put('projects', project);
}

export async function deleteProjectRecord(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('projects', id);
}

// ---------- IndexedDB: Audio Blobs ----------

export async function putAudioAsset(asset: AudioAssetRecord): Promise<void> {
  const db = await getDb();
  await db.put('audioAssets', asset);
}

export async function getAudioAsset(id: string): Promise<AudioAssetRecord | undefined> {
  const db = await getDb();
  return db.get('audioAssets', id);
}

export async function deleteAudioAsset(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('audioAssets', id);
}

// ---------- IndexedDB: Custom Cloned Voices ----------

export async function listCustomVoices(): Promise<VoiceProfile[]> {
  const db = await getDb();
  const voices = await db.getAll('customVoices');
  return voices.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
}

export async function putCustomVoice(voice: VoiceProfile): Promise<void> {
  const db = await getDb();
  await db.put('customVoices', voice);
}

export async function deleteCustomVoiceRecord(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('customVoices', id);
}

// ---------- IndexedDB: Maintenance & Stats ----------

export async function clearAllLocalData(): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(['projects', 'audioAssets', 'customVoices'], 'readwrite');
  await Promise.all([
    tx.objectStore('projects').clear(),
    tx.objectStore('audioAssets').clear(),
    tx.objectStore('customVoices').clear(),
    tx.done,
  ]);
}

export async function computeStorageStats(): Promise<StorageStats> {
  const db = await getDb();
  const [projects, audios, voices] = await Promise.all([
    db.getAll('projects'),
    db.getAll('audioAssets'),
    db.getAll('customVoices'),
  ]);

  const audioBytes = audios.reduce((sum, a) => sum + (a.sizeBytes || a.blob?.size || 0), 0);
  const metadataBytes = new Blob([JSON.stringify(projects), JSON.stringify(voices)]).size;

  let browserQuotaBytes: number | undefined;
  let browserUsageBytes: number | undefined;

  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      browserQuotaBytes = est.quota;
      browserUsageBytes = est.usage;
    } catch {
      // Optional API
    }
  }

  return {
    totalProjects: projects.length,
    sttCount: projects.filter((p) => p.kind === 'stt').length,
    ttsCount: projects.filter((p) => p.kind === 'tts').length,
    clonedVoiceCount: voices.length,
    audioBlobCount: audios.length,
    estimatedBytes: audioBytes + metadataBytes,
    browserQuotaBytes,
    browserUsageBytes,
  };
}
