import type { SrtSegment } from '../types/studio';

const DEFAULT_SAMPLE_RATE = 22050;
const DEFAULT_BAR_COUNT = 72;

/**
 * Deterministic PRNG (Mulberry32) so demo waveforms & audio are reproducible.
 */
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Write a 16-bit mono PCM RIFF/WAVE Blob from normalized Float32 samples (-1..1).
 */
export function encodeWavFromPcm(samples: Float32Array, sampleRate = DEFAULT_SAMPLE_RATE): Blob {
  const numChannels = 1;
  const bitsPerSample = 16;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = samples.length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true);  // AudioFormat = PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

function writeAscii(view: DataView, offset: number, str: string): void {
  for (let i = 0; i < str.length; i++) {
    view.setUint8(offset + i, str.charCodeAt(i));
  }
}

/**
 * Lightweight parser for our own 16-bit PCM WAV blobs (works even without Web AudioContext).
 */
export function parsePcmWavBuffer(buffer: ArrayBuffer): { samples: Float32Array; sampleRate: number } | null {
  if (buffer.byteLength < 44) return null;
  const view = new DataView(buffer);
  const riff = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  const wave = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
  if (riff !== 'RIFF' || wave !== 'WAVE') return null;

  const audioFormat = view.getUint16(20, true);
  const numChannels = view.getUint16(22, true);
  const sampleRate = view.getUint32(24, true);
  const bitsPerSample = view.getUint16(34, true);
  if (audioFormat !== 1 || bitsPerSample !== 16 || numChannels < 1) return null;

  // Locate the "data" chunk cleanly
  let offset = 12;
  while (offset + 8 <= buffer.byteLength) {
    const id = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3)
    );
    const size = view.getUint32(offset + 4, true);
    if (id === 'data') {
      const start = offset + 8;
      const frameCount = Math.floor(Math.min(size, buffer.byteLength - start) / (2 * numChannels));
      const samples = new Float32Array(frameCount);
      for (let i = 0; i < frameCount; i++) {
        let sum = 0;
        for (let ch = 0; ch < numChannels; ch++) {
          sum += view.getInt16(start + (i * numChannels + ch) * 2, true) / 32768;
        }
        samples[i] = sum / numChannels;
      }
      return { samples, sampleRate };
    }
    offset += 8 + size + (size % 2);
  }
  return null;
}

/**
 * Encode mono Float32 PCM samples to a real playable MP3 Blob using @breezystack/lamejs.
 */
export async function encodeMp3FromPcm(
  samples: Float32Array,
  sampleRate = DEFAULT_SAMPLE_RATE,
  kbps = 128
): Promise<Blob> {
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const encoder = new Mp3Encoder(1, sampleRate, kbps);
  const int16 = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    int16[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }

  const chunkSize = 1152;
  const mp3Chunks: BlobPart[] = [];
  for (let i = 0; i < int16.length; i += chunkSize) {
    const slice = int16.subarray(i, i + chunkSize);
    const encoded = encoder.encodeBuffer(slice);
    if (encoded.length > 0) {
      mp3Chunks.push(new Uint8Array(encoded));
    }
  }
  const flush = encoder.flush();
  if (flush.length > 0) {
    mp3Chunks.push(new Uint8Array(flush));
  }

  return new Blob(mp3Chunks, { type: 'audio/mpeg' });
}

/**
 * Convert an audio Blob to either WAV or MP3 for real playable export.
 */
export async function convertAudioBlobToFormat(blob: Blob, target: 'wav' | 'mp3'): Promise<Blob> {
  const type = blob.type.toLowerCase();
  if (target === 'wav' && (type === 'audio/wav' || type === 'audio/x-wav')) {
    return blob;
  }
  if (target === 'mp3' && (type === 'audio/mpeg' || type === 'audio/mp3')) {
    return blob;
  }

  const arrayBuffer = await blob.arrayBuffer();
  let pcm = parsePcmWavBuffer(arrayBuffer);

  if (!pcm && typeof window !== 'undefined') {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      try {
        const audioBuf = await ctx.decodeAudioData(arrayBuffer.slice(0));
        const len = audioBuf.length;
        const chCount = audioBuf.numberOfChannels;
        const mono = new Float32Array(len);
        for (let ch = 0; ch < chCount; ch++) {
          const data = audioBuf.getChannelData(ch);
          for (let i = 0; i < len; i++) {
            mono[i] += data[i] / chCount;
          }
        }
        pcm = { samples: mono, sampleRate: audioBuf.sampleRate };
      } finally {
        await ctx.close().catch(() => {});
      }
    }
  }

  if (!pcm) {
    return blob;
  }

  return target === 'mp3'
    ? encodeMp3FromPcm(pcm.samples, pcm.sampleRate, 128)
    : encodeWavFromPcm(pcm.samples, pcm.sampleRate);
}

/**
 * Extract normalized bar peaks (0.08..1.0) from PCM data for high-DPI canvas waveforms.
 */
export function extractPeaksFromPcm(samples: Float32Array, barCount = DEFAULT_BAR_COUNT): number[] {
  if (samples.length === 0 || barCount <= 0) {
    return generateFallbackPeaks(barCount, 42);
  }
  const blockSize = Math.max(1, Math.floor(samples.length / barCount));
  const raw: number[] = [];
  let maxVal = 0.001;

  for (let i = 0; i < barCount; i++) {
    const start = i * blockSize;
    const end = Math.min(samples.length, start + blockSize);
    let peak = 0;
    const step = Math.max(1, Math.floor((end - start) / 48));
    for (let j = start; j < end; j += step) {
      const abs = Math.abs(samples[j]);
      if (abs > peak) peak = abs;
    }
    raw.push(peak);
    if (peak > maxVal) maxVal = peak;
  }

  return raw.map((v) => {
    const normalized = v / maxVal;
    return Math.round(Math.max(0.08, Math.min(1, normalized)) * 1000) / 1000;
  });
}

export function generateFallbackPeaks(barCount = DEFAULT_BAR_COUNT, seed = 101): number[] {
  const rng = createRng(seed);
  const peaks: number[] = [];
  for (let i = 0; i < barCount; i++) {
    const phraseEnv = 0.45 + 0.55 * Math.abs(Math.sin((i / barCount) * Math.PI * 5.2 + seed * 0.1));
    const micro = 0.25 + rng() * 0.75;
    peaks.push(Math.round(Math.max(0.1, Math.min(0.98, phraseEnv * micro)) * 1000) / 1000);
  }
  return peaks;
}

/**
 * Estimate TTS speech duration from CJK + Latin text length and playback speed.
 */
export function estimateSpeechDuration(text: string, speed = 1.0): number {
  const cleaned = text.trim();
  if (!cleaned) return 1.5;
  const cjkCount = (cleaned.match(/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/g) ?? []).length;
  const nonCjk = cleaned.replace(/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/g, ' ').trim();
  const wordCount = nonCjk ? nonCjk.split(/\s+/).filter(Boolean).length : 0;
  const punctCount = (cleaned.match(/[，。！？、；,.!?;:\n]/g) ?? []).length;

  // ~4.1 CJK chars/sec, ~2.6 English words/sec + soft punctuation pauses
  const baseSeconds = cjkCount / 4.1 + wordCount / 2.6 + punctCount * 0.22 + 0.45;
  const adjusted = baseSeconds / Math.max(0.5, Math.min(2.0, speed));
  return Math.round(Math.max(1.4, Math.min(45, adjusted)) * 10) / 10;
}

/**
 * Synthesize gentle, warm, formant-shaped syllable-cadence audio in pure PCM WAV.
 * - For STT demos: pauses align cleanly with SRT segment gaps so clicking any subtitle matches real audio contour.
 * - For TTS offline mock: duration reflects text length / speed and pitch reflects semitone offset.
 */
export function synthesizeCadenceWav(options: {
  text?: string;
  segments?: SrtSegment[];
  durationSec?: number;
  basePitchHz?: number;
  speed?: number;
  pitchSemitones?: number;
  sampleRate?: number;
  barCount?: number;
}): { blob: Blob; durationSec: number; peaks: number[]; sampleRate: number } {
  const sampleRate = options.sampleRate ?? DEFAULT_SAMPLE_RATE;
  const speed = Math.max(0.5, Math.min(2.0, options.speed ?? 1.0));
  const pitchSemitones = Math.max(-12, Math.min(12, options.pitchSemitones ?? 0));
  const pitchRatio = Math.pow(2, pitchSemitones / 12);
  const baseHz = Math.max(85, Math.min(460, (options.basePitchHz ?? 196) * pitchRatio));
  const barCount = options.barCount ?? DEFAULT_BAR_COUNT;

  const segments = options.segments;
  const rawDuration =
    options.durationSec ??
    (segments && segments.length > 0
      ? Math.max(...segments.map((s) => s.end)) + 0.35
      : estimateSpeechDuration(options.text ?? '', speed));

  // Keep synthesized mock audio comfortably bounded for snappy IndexedDB storage
  const durationSec = Math.round(Math.max(1.2, Math.min(48, rawDuration)) * 10) / 10;
  const totalSamples = Math.floor(durationSec * sampleRate);
  const samples = new Float32Array(totalSamples);

  const seed = hashString(
    options.text ?? (segments ? segments.map((s) => s.text).join('|') : 'voicestudio-demo')
  );
  const rng = createRng(seed);

  // Build active speech intervals (either from SRT segments or phrase chunks from text)
  const intervals: Array<{ start: number; end: number; syllables: number; speakerShift: number }> = [];

  if (segments && segments.length > 0) {
    const speakerMap = new Map<string, number>();
    let speakerIdx = 0;
    for (const seg of segments) {
      const spk = seg.speaker ?? 'default';
      if (!speakerMap.has(spk)) {
        // Slightly distinct pitch colors for multi-speaker dialogues
        const shifts = [1.0, 0.78, 1.18, 0.88];
        speakerMap.set(spk, shifts[speakerIdx % shifts.length]);
        speakerIdx++;
      }
      const start = Math.max(0, seg.start + 0.05);
      const end = Math.min(durationSec - 0.04, seg.end - 0.06);
      if (end > start + 0.1) {
        const charLen = Math.max(4, seg.text.replace(/\s+/g, '').length);
        const syllables = Math.max(3, Math.min(28, Math.round(charLen * 0.72)));
        intervals.push({ start, end, syllables, speakerShift: speakerMap.get(spk) ?? 1.0 });
      }
    }
  } else {
    const rawText = (options.text ?? '語音合成示範音訊').trim();
    const phrases = rawText
      .split(/[，。！？、；,.!?;:\n]+/)
      .map((p) => p.trim())
      .filter(Boolean);
    const list = phrases.length > 0 ? phrases : [rawText];
    const totalChars = list.reduce((sum, p) => sum + Math.max(2, p.length), 0);
    const pauseTime = Math.min(0.24 / speed, (durationSec * 0.22) / Math.max(1, list.length));
    const usable = Math.max(0.8, durationSec - 0.3 - pauseTime * Math.max(0, list.length - 1));

    let cursor = 0.14;
    for (const p of list) {
      const share = (Math.max(2, p.length) / totalChars) * usable;
      const end = Math.min(durationSec - 0.08, cursor + share);
      const syllables = Math.max(2, Math.min(24, Math.round(p.length * 0.75)));
      intervals.push({ start: cursor, end, syllables, speakerShift: 1.0 });
      cursor = end + pauseTime;
    }
  }

  // Synthesize soft warm pentatonic-inflected vocal-pad syllables (pleasant on headphones!)
  const toneOffsets = [-2, 0, 2, 4, 5, 7, 4, 2, 0, -1];
  let phase1 = 0;
  let phase2 = 0;
  let phase3 = 0;
  let lowpassPrev = 0;

  for (const iv of intervals) {
    const span = iv.end - iv.start;
    const sylDur = span / iv.syllables;

    for (let k = 0; k < iv.syllables; k++) {
      const sStart = iv.start + k * sylDur;
      const gap = Math.min(0.045, sylDur * 0.22);
      const sEnd = Math.min(iv.end, sStart + sylDur - gap);
      const startIdx = Math.max(0, Math.floor(sStart * sampleRate));
      const endIdx = Math.min(totalSamples, Math.floor(sEnd * sampleRate));
      const len = endIdx - startIdx;
      if (len <= 16) continue;

      const semi = toneOffsets[Math.floor(rng() * toneOffsets.length)] * 0.45;
      const phraseDecline = 1 - (k / Math.max(1, iv.syllables)) * 0.08;
      const f0 = baseHz * iv.speakerShift * Math.pow(2, semi / 12) * phraseDecline;
      const amp = 0.14 + rng() * 0.13;
      const glide = (rng() - 0.48) * 0.09;
      const formantMix = 0.28 + rng() * 0.18;

      for (let i = 0; i < len; i++) {
        const u = i / len;
        // Smooth raised-cosine speech envelope (zero clicks)
        const attack = Math.min(1, u / 0.16);
        const release = Math.min(1, (1 - u) / 0.26);
        const env = 0.5 * (1 - Math.cos(Math.PI * Math.min(attack, release)));

        const instFreq = f0 * (1 + glide * u + 0.008 * Math.sin(u * Math.PI * 3));
        const d1 = (2 * Math.PI * instFreq) / sampleRate;
        phase1 += d1;
        phase2 += d1 * 2.0;
        phase3 += d1 * 3.0;

        // Warm fundamental + soft vocal harmonics + gentle breath air
        const breath = (rng() * 2 - 1) * 0.025;
        const raw =
          Math.sin(phase1) * 0.68 +
          Math.sin(phase2) * formantMix +
          Math.sin(phase3) * 0.11 +
          breath;

        // Simple one-pole low-pass filter to keep timbre warm & ear-friendly
        const filtered = lowpassPrev + 0.26 * (raw - lowpassPrev);
        lowpassPrev = filtered;
        samples[startIdx + i] += filtered * env * amp;
      }
    }
  }

  // Gentle soft limiter & tiny room floor so waveform looks authentic
  for (let i = 0; i < totalSamples; i++) {
    samples[i] = Math.tanh(samples[i] * 1.15);
  }

  const blob = encodeWavFromPcm(samples, sampleRate);
  const peaks = extractPeaksFromPcm(samples, barCount);
  return { blob, durationSec, peaks, sampleRate };
}

/**
 * Decode uploaded audio/video File or Blob to get real duration & waveform peaks.
 * Falls back gracefully to HTML media element metadata (for MP4/M4A) and synthetic peaks.
 */
export async function decodeAudioMetadata(
  blob: Blob,
  barCount = DEFAULT_BAR_COUNT
): Promise<{ durationSec: number; peaks: number[] }> {
  const seed = blob.size + blob.type.length * 37;

  // Fast path: PCM WAV
  if (blob.type.includes('wav')) {
    try {
      const buf = await blob.arrayBuffer();
      const parsed = parsePcmWavBuffer(buf);
      if (parsed && parsed.sampleRate > 0) {
        return {
          durationSec: Math.round((parsed.samples.length / parsed.sampleRate) * 10) / 10,
          peaks: extractPeaksFromPcm(parsed.samples, barCount),
        };
      }
    } catch {
      // fall through
    }
  }

  // Web Audio decode (works well for files up to ~35MB)
  if (typeof window !== 'undefined' && blob.size <= 35 * 1024 * 1024) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      const ctx = new AudioCtx();
      try {
        const buf = await blob.arrayBuffer();
        const decoded = await ctx.decodeAudioData(buf.slice(0));
        const channel = decoded.getChannelData(0);
        return {
          durationSec: Math.round(decoded.duration * 10) / 10,
          peaks: extractPeaksFromPcm(channel, barCount),
        };
      } catch {
        // Fallback to HTML media element metadata below (common for MP4 video containers)
      } finally {
        await ctx.close().catch(() => {});
      }
    }
  }

  // HTML media element duration probe
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const probed = await new Promise<number | null>((resolve) => {
      const url = URL.createObjectURL(blob);
      const el = document.createElement(blob.type.startsWith('video/') ? 'video' : 'audio');
      el.preload = 'metadata';
      const timer = window.setTimeout(() => {
        URL.revokeObjectURL(url);
        resolve(null);
      }, 3000);
      el.onloadedmetadata = () => {
        window.clearTimeout(timer);
        const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null;
        URL.revokeObjectURL(url);
        resolve(dur);
      };
      el.onerror = () => {
        window.clearTimeout(timer);
        URL.revokeObjectURL(url);
        resolve(null);
      };
      el.src = url;
    });

    if (probed) {
      return {
        durationSec: Math.round(probed * 10) / 10,
        peaks: generateFallbackPeaks(barCount, seed),
      };
    }
  }

  // Last-resort estimate based on compressed bitrate (~16 KB/s)
  const approx = Math.max(4, Math.min(180, Math.round((blob.size / 16000) * 10) / 10));
  return {
    durationSec: approx,
    peaks: generateFallbackPeaks(barCount, seed),
  };
}
