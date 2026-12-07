export type TabId = 'stt' | 'tts' | 'projects' | 'settings';

export type SttLanguage = 'zh-TW' | 'en' | 'ja' | 'auto';

export type EngineMode = 'auto' | 'http' | 'bridge' | 'mock';

export type ConnectionState = 'connected-http' | 'connected-bridge' | 'mock' | 'checking' | 'offline';

export interface SrtSegment {
  id: string;
  start: number; // seconds
  end: number;   // seconds
  text: string;
  speaker?: string;
  confidence?: number;
}

export interface VoiceProfile {
  id: string;
  name: string;
  label: string;
  language: 'zh-TW' | 'en' | 'ja';
  gender: 'female' | 'male' | 'neutral';
  style: string;
  description: string;
  basePitchHz: number; // used for offline cadence synthesizer
  isCustomClone?: boolean;
  refAudioId?: string;
  refFileName?: string;
  refDurationSec?: number;
  createdAt?: number;
}

export interface ModelOption {
  id: string;
  name: string;
  shortName: string;
  type: 'stt' | 'tts';
  sizeLabel: string;
  ramLabel: string;
  quantization: string;
  languages: string;
  defaultPath: string;
}

export interface SttProjectRecord {
  id: string;
  kind: 'stt';
  title: string;
  createdAt: number;
  updatedAt: number;
  language: SttLanguage;
  detectedLanguage?: SttLanguage;
  modelName: string;
  sourceFileName: string;
  sourceMimeType: string;
  sourceSizeBytes: number;
  durationSec: number;
  timestampsEnabled: boolean;
  segments: SrtSegment[];
  fullText: string;
  audioId?: string;
  peaks: number[];
  notes?: string;
  isDemo?: boolean;
  engineUsed: 'http' | 'bridge' | 'mock';
}

export interface TtsProjectRecord {
  id: string;
  kind: 'tts';
  title: string;
  createdAt: number;
  updatedAt: number;
  modelName: string;
  voiceId: string;
  voiceName: string;
  isClonedVoice?: boolean;
  language: 'zh-TW' | 'en' | 'ja';
  text: string;
  speed: number; // 0.5 ~ 2.0
  pitch: number; // -12 ~ +12 semitones
  durationSec: number;
  audioId?: string;
  audioMimeType: string;
  audioSizeBytes: number;
  peaks: number[];
  notes?: string;
  isDemo?: boolean;
  engineUsed: 'http' | 'bridge' | 'mock';
}

export type ProjectRecord = SttProjectRecord | TtsProjectRecord;

export interface AudioAssetRecord {
  id: string;
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  createdAt: number;
}

export interface EngineSettings {
  mode: EngineMode;
  splitEndpoints: boolean;
  unifiedHost: string;
  unifiedPort: string;
  sttHost: string;
  sttPort: string;
  ttsHost: string;
  ttsPort: string;
  healthPath: string;
  sttPath: string;
  ttsPath: string;
  modelsPath: string;
  activeSttModel: string;
  activeTtsModel: string;
  sttModelDir: string;
  ttsModelDir: string;
  requestTimeoutMs: number;
  useSystemSpeechPreviewInMock: boolean;
  autoSaveEdits: boolean;
  hapticFeedback: boolean;
}

export interface EndpointCheckDetail {
  url: string;
  ok: boolean;
  latencyMs: number;
  statusCode?: number;
  message: string;
  mixedContentBlocked?: boolean;
}

export interface ConnectionTestResult {
  testedAt: number;
  resolvedState: ConnectionState;
  bridgeAvailable: boolean;
  bridgeVersion?: string;
  bridgeMethods: string[];
  sttEndpoint?: EndpointCheckDetail;
  ttsEndpoint?: EndpointCheckDetail;
  remoteSttModels?: string[];
  remoteTtsModels?: string[];
  summary: string;
}

export interface InferenceProgress {
  stage: string;
  detail: string;
  percent: number; // 0 ~ 100
}

export interface ToastItem {
  id: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
}

export interface StorageStats {
  totalProjects: number;
  sttCount: number;
  ttsCount: number;
  clonedVoiceCount: number;
  audioBlobCount: number;
  estimatedBytes: number;
  browserQuotaBytes?: number;
  browserUsageBytes?: number;
}

/**
 * Android WebView JavaScript Interface specification.
 * Expose via `webView.addJavascriptInterface(VoiceStudioBridge(context), "AndroidBridge")`
 */
export interface AndroidBridgeAPI {
  getVersion?: () => string;
  getStatus?: () => string;
  getModels?: () => string;
  transcribe?: (payloadJson: string) => string | Promise<string>;
  synthesize?: (payloadJson: string) => string | Promise<string>;
  saveFile?: (fileName: string, mimeType: string, contentBase64: string) => boolean | string;
  pickAudioFile?: () => string | Promise<string>;
  vibrate?: (durationMs?: number) => void;
  showToast?: (message: string) => void;
}

declare global {
  interface Window {
    AndroidBridge?: AndroidBridgeAPI;
  }
}
