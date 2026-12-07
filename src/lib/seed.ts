import type {
  AudioAssetRecord,
  ProjectRecord,
  SrtSegment,
  SttProjectRecord,
  TtsProjectRecord,
  VoiceProfile,
} from '../types/studio';
import { synthesizeCadenceWav } from './audio';
import { joinSegmentsText } from './srt';

export interface SeedBundle {
  projects: ProjectRecord[];
  audioAssets: AudioAssetRecord[];
  customVoices: VoiceProfile[];
}

/**
 * Generates authentic Traditional Chinese STT & TTS demo projects
 * accompanied by genuine playable synthesized PCM WAV blobs whose
 * amplitude contours match the SRT segment timestamps.
 */
export function buildDemoSeedBundle(): SeedBundle {
  const now = Date.now();
  const min = 60 * 1000;
  const hour = 60 * min;

  const audioAssets: AudioAssetRecord[] = [];
  const projects: ProjectRecord[] = [];

  // ----- STT Demo 1: Engineering Weekly Meeting -----
  const stt1Segments: SrtSegment[] = [
    {
      id: 'demo_s1_1',
      start: 0.0,
      end: 3.4,
      speaker: '主持人',
      confidence: 0.98,
      text: '各位早安，今天週會我們聚焦在 Android 離線語音工作站的封裝進度。',
    },
    {
      id: 'demo_s1_2',
      start: 3.6,
      end: 7.5,
      speaker: '林工',
      confidence: 0.96,
      text: '目前 Termux 本地的 Whisper v3 Turbo 量化模型已經穩定跑在 Port 8000。',
    },
    {
      id: 'demo_s1_3',
      start: 7.8,
      end: 11.4,
      speaker: '林工',
      confidence: 0.95,
      text: '實測中階手機轉錄一分鐘繁體中文音檔，大約只需要九到十二秒。',
    },
    {
      id: 'demo_s1_4',
      start: 11.7,
      end: 15.6,
      speaker: '設計',
      confidence: 0.97,
      text: '前端介面我改為單手好操作的底部導航列，並加入 SRT 時間軸微調按鈕。',
    },
    {
      id: 'demo_s1_5',
      start: 15.9,
      end: 19.5,
      speaker: '主持人',
      confidence: 0.99,
      text: '太好了！記得保持純本地端架構，不要加任何登入畫面，確保零雲端外傳。',
    },
    {
      id: 'demo_s1_6',
      start: 19.8,
      end: 23.2,
      speaker: '林工',
      confidence: 0.94,
      text: '收到，我也已經預留好 AndroidBridge 接口，下週即可打包第一版測試 APK。',
    },
  ];
  const stt1Audio = synthesizeCadenceWav({
    segments: stt1Segments,
    durationSec: 23.6,
    basePitchHz: 185,
  });
  audioAssets.push({
    id: 'demo_audio_stt_1',
    blob: stt1Audio.blob,
    mimeType: 'audio/wav',
    sizeBytes: stt1Audio.blob.size,
    createdAt: now - 18 * min,
  });
  const stt1: SttProjectRecord = {
    id: 'demo_stt_meeting',
    kind: 'stt',
    title: '產品週會紀錄 — Android 離線語音整合',
    createdAt: now - 25 * min,
    updatedAt: now - 18 * min,
    language: 'zh-TW',
    detectedLanguage: 'zh-TW',
    modelName: 'whisper-large-v3-turbo-q4',
    sourceFileName: '2026-12-07_weekly_standup.wav',
    sourceMimeType: 'audio/wav',
    sourceSizeBytes: stt1Audio.blob.size,
    durationSec: stt1Audio.durationSec,
    timestampsEnabled: true,
    segments: stt1Segments,
    fullText: joinSegmentsText(stt1Segments),
    audioId: 'demo_audio_stt_1',
    peaks: stt1Audio.peaks,
    notes: '示範專案：點擊任一句字幕即可跳轉播放並直接修改錯字。',
    isDemo: true,
    engineUsed: 'mock',
  };
  projects.push(stt1);

  // ----- STT Demo 2: Podcast Highlight -----
  const stt2Segments: SrtSegment[] = [
    {
      id: 'demo_s2_1',
      start: 0.0,
      end: 3.8,
      speaker: '主播',
      confidence: 0.97,
      text: '為什麼越來越多創作者開始重視「本地端 AI 語音」而不是雲端訂閱？',
    },
    {
      id: 'demo_s2_2',
      start: 4.1,
      end: 8.2,
      speaker: '來賓',
      confidence: 0.95,
      text: '最關鍵的兩個理由是隱私主權與離線可用性，特別是在飛機上或採訪現場。',
    },
    {
      id: 'demo_s2_3',
      start: 8.5,
      end: 12.6,
      speaker: '來賓',
      confidence: 0.93,
      text: '像律師訪談、醫療口述或未公開的商業會議，根本不適合把錄音丟到第三方伺服器。',
    },
    {
      id: 'demo_s2_4',
      start: 12.9,
      end: 16.5,
      speaker: '主播',
      confidence: 0.98,
      text: '而且現在模型量化技術進步非常快，手機裡的記憶體就足以流暢推論。',
    },
  ];
  const stt2Audio = synthesizeCadenceWav({
    segments: stt2Segments,
    durationSec: 17.0,
    basePitchHz: 152,
  });
  audioAssets.push({
    id: 'demo_audio_stt_2',
    blob: stt2Audio.blob,
    mimeType: 'audio/wav',
    sizeBytes: stt2Audio.blob.size,
    createdAt: now - 5 * hour,
  });
  const stt2: SttProjectRecord = {
    id: 'demo_stt_podcast',
    kind: 'stt',
    title: 'Podcast 訪談精華 — 邊緣 AI 與隱私主權',
    createdAt: now - 5 * hour,
    updatedAt: now - 4 * hour,
    language: 'zh-TW',
    detectedLanguage: 'zh-TW',
    modelName: 'sensevoice-small-int8',
    sourceFileName: 'ep42_edge_ai_clip.m4a',
    sourceMimeType: 'audio/wav',
    sourceSizeBytes: stt2Audio.blob.size,
    durationSec: stt2Audio.durationSec,
    timestampsEnabled: true,
    segments: stt2Segments,
    fullText: joinSegmentsText(stt2Segments),
    audioId: 'demo_audio_stt_2',
    peaks: stt2Audio.peaks,
    notes: 'EP.42 精華剪輯字幕草稿',
    isDemo: true,
    engineUsed: 'mock',
  };
  projects.push(stt2);

  // ----- STT Demo 3: Quick Voice Note -----
  const stt3Segments: SrtSegment[] = [
    {
      id: 'demo_s3_1',
      start: 0.0,
      end: 3.5,
      confidence: 0.96,
      text: '備忘錄：下午記得測試 CosyVoice2 的十秒台灣口音參考音檔克隆效果。',
    },
    {
      id: 'demo_s3_2',
      start: 3.8,
      end: 7.4,
      confidence: 0.94,
      text: '如果 STT 跟 TTS 要分開掛載，可以在引擎設定把埠號拆成 8001 與 8002。',
    },
    {
      id: 'demo_s3_3',
      start: 7.7,
      end: 10.8,
      confidence: 0.97,
      text: '另外確認 IndexedDB 匯出 JSON 備份時，字幕時間軸格式正確無誤。',
    },
  ];
  const stt3Audio = synthesizeCadenceWav({
    segments: stt3Segments,
    durationSec: 11.2,
    basePitchHz: 222,
  });
  audioAssets.push({
    id: 'demo_audio_stt_3',
    blob: stt3Audio.blob,
    mimeType: 'audio/wav',
    sizeBytes: stt3Audio.blob.size,
    createdAt: now - 28 * hour,
  });
  const stt3: SttProjectRecord = {
    id: 'demo_stt_memo',
    kind: 'stt',
    title: '技術語音筆記 — Termux 分離埠號測試',
    createdAt: now - 28 * hour,
    updatedAt: now - 27 * hour,
    language: 'auto',
    detectedLanguage: 'zh-TW',
    modelName: 'whisper-large-v3-turbo-q4',
    sourceFileName: 'mic_recording_1206.wav',
    sourceMimeType: 'audio/wav',
    sourceSizeBytes: stt3Audio.blob.size,
    durationSec: stt3Audio.durationSec,
    timestampsEnabled: true,
    segments: stt3Segments,
    fullText: joinSegmentsText(stt3Segments),
    audioId: 'demo_audio_stt_3',
    peaks: stt3Audio.peaks,
    isDemo: true,
    engineUsed: 'mock',
  };
  projects.push(stt3);

  // ----- TTS Demo 1: App Welcome Voiceover -----
  const tts1Text =
    '歡迎使用 VoiceStudio Local。所有語音轉錄與聲音合成皆在您的 Android 手機本機完成，無須登入帳號，全面守護您的音訊隱私。';
  const tts1Audio = synthesizeCadenceWav({
    text: tts1Text,
    basePitchHz: 248,
    speed: 1.0,
    pitchSemitones: 0,
  });
  audioAssets.push({
    id: 'demo_audio_tts_1',
    blob: tts1Audio.blob,
    mimeType: 'audio/wav',
    sizeBytes: tts1Audio.blob.size,
    createdAt: now - 42 * min,
  });
  const tts1: TtsProjectRecord = {
    id: 'demo_tts_welcome',
    kind: 'tts',
    title: 'App 開場歡迎導覽旁白',
    createdAt: now - 42 * min,
    updatedAt: now - 42 * min,
    modelName: 'kokoro-82m-zh-v1.1',
    voiceId: 'zh-tw-chenxi',
    voiceName: '晨曦',
    language: 'zh-TW',
    text: tts1Text,
    speed: 1.0,
    pitch: 0,
    durationSec: tts1Audio.durationSec,
    audioId: 'demo_audio_tts_1',
    audioMimeType: 'audio/wav',
    audioSizeBytes: tts1Audio.blob.size,
    peaks: tts1Audio.peaks,
    isDemo: true,
    engineUsed: 'mock',
  };
  projects.push(tts1);

  // ----- TTS Demo 2: Podcast Intro -----
  const tts2Text =
    '歡迎收聽科技深潛。本集我們將帶你從零開始，在隨身手機上打造專屬的離線神經網路語音工作室。';
  const tts2Audio = synthesizeCadenceWav({
    text: tts2Text,
    basePitchHz: 132,
    speed: 0.95,
    pitchSemitones: -1,
  });
  audioAssets.push({
    id: 'demo_audio_tts_2',
    blob: tts2Audio.blob,
    mimeType: 'audio/wav',
    sizeBytes: tts2Audio.blob.size,
    createdAt: now - 9 * hour,
  });
  const tts2: TtsProjectRecord = {
    id: 'demo_tts_podcast_intro',
    kind: 'tts',
    title: 'Podcast 片頭開場白 — 科技深潛',
    createdAt: now - 9 * hour,
    updatedAt: now - 9 * hour,
    modelName: 'kokoro-82m-zh-v1.1',
    voiceId: 'zh-tw-boyu',
    voiceName: '柏宇',
    language: 'zh-TW',
    text: tts2Text,
    speed: 0.95,
    pitch: -1,
    durationSec: tts2Audio.durationSec,
    audioId: 'demo_audio_tts_2',
    audioMimeType: 'audio/wav',
    audioSizeBytes: tts2Audio.blob.size,
    peaks: tts2Audio.peaks,
    isDemo: true,
    engineUsed: 'mock',
  };
  projects.push(tts2);

  // ----- TTS Demo 3: Notification Prompt -----
  const tts3Text =
    '您好，您的台中高鐵站接駁預約已確認，車輛將於明天上午八點十五分準時抵達指定上車處。';
  const tts3Audio = synthesizeCadenceWav({
    text: tts3Text,
    basePitchHz: 215,
    speed: 1.05,
    pitchSemitones: 1,
  });
  audioAssets.push({
    id: 'demo_audio_tts_3',
    blob: tts3Audio.blob,
    mimeType: 'audio/wav',
    sizeBytes: tts3Audio.blob.size,
    createdAt: now - 48 * hour,
  });
  const tts3: TtsProjectRecord = {
    id: 'demo_tts_notice',
    kind: 'tts',
    title: '語音提示 — 接駁預約確認通知',
    createdAt: now - 48 * hour,
    updatedAt: now - 48 * hour,
    modelName: 'cosyvoice2-0.5b-q8',
    voiceId: 'zh-tw-shuhan',
    voiceName: '舒涵',
    language: 'zh-TW',
    text: tts3Text,
    speed: 1.05,
    pitch: 1,
    durationSec: tts3Audio.durationSec,
    audioId: 'demo_audio_tts_3',
    audioMimeType: 'audio/wav',
    audioSizeBytes: tts3Audio.blob.size,
    peaks: tts3Audio.peaks,
    isDemo: true,
    engineUsed: 'mock',
  };
  projects.push(tts3);

  // ----- Demo Custom Cloned Voice Reference (1 sample) -----
  const refAudio = synthesizeCadenceWav({
    text: '這是一段十秒鐘的參考音訊樣本，用於展示本地零樣本聲音克隆功能。',
    durationSec: 6.4,
    basePitchHz: 172,
  });
  audioAssets.push({
    id: 'demo_voice_ref_1',
    blob: refAudio.blob,
    mimeType: 'audio/wav',
    sizeBytes: refAudio.blob.size,
    createdAt: now - 2 * hour,
  });
  const customVoices: VoiceProfile[] = [
    {
      id: 'clone_demo_studio_host',
      name: '我的簡報聲線（範例）',
      label: '克隆音色 · 參考樣本 6.4s',
      language: 'zh-TW',
      gender: 'neutral',
      style: '零樣本克隆',
      description: '以本機參考音檔建立的示範克隆音色，您可上傳自己的 WAV/MP3 進行替換。',
      basePitchHz: 172,
      isCustomClone: true,
      refAudioId: 'demo_voice_ref_1',
      refFileName: 'my_voice_sample_6s.wav',
      refDurationSec: 6.4,
      createdAt: now - 2 * hour,
    },
  ];

  return { projects, audioAssets, customVoices };
}
