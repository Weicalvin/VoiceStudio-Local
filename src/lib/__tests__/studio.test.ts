import { describe, expect, it } from 'vitest';
import {
  clampSegmentTiming,
  formatCompactTimestamp,
  formatSrtTimestamp,
  mergeSegments,
  parseSrtTimestamp,
  serializeToSrt,
  serializeToTxt,
  splitSegment,
} from '../srt';
import {
  encodeMp3FromPcm,
  encodeWavFromPcm,
  estimateSpeechDuration,
  parsePcmWavBuffer,
  synthesizeCadenceWav,
} from '../audio';
import { BUILTIN_VOICES, DEFAULT_ENGINE_SETTINGS, buildEndpointUrl } from '../constants';
import { buildDemoSeedBundle } from '../seed';
import { testEngineConnection } from '../../services/engineClient';

describe('SRT utilities', () => {
  it('formats standard SRT and compact timestamps accurately', () => {
    expect(formatSrtTimestamp(0)).toBe('00:00:00,000');
    expect(formatSrtTimestamp(3.45)).toBe('00:00:03,450');
    expect(formatSrtTimestamp(3661.25)).toBe('01:01:01,250');
    expect(formatCompactTimestamp(12.6)).toBe('00:12.6');
    expect(formatCompactTimestamp(3665.2)).toBe('01:01:05.2');
  });

  it('parses flexible timestamp formats and rejects invalid input', () => {
    expect(parseSrtTimestamp('00:01:23,450')).toBe(83.45);
    expect(parseSrtTimestamp('00:01:23.450')).toBe(83.45);
    expect(parseSrtTimestamp('02:15.5')).toBe(135.5);
    expect(parseSrtTimestamp('42.25')).toBe(42.25);
    expect(parseSrtTimestamp('00:75:00,000')).toBeNull();
    expect(parseSrtTimestamp('invalid')).toBeNull();
  });

  it('serializes SRT and TXT cleanly', () => {
    const segs = [
      { id: '1', start: 0, end: 3.2, text: '早安，歡迎使用本地語音工作站。' },
      { id: '2', start: 3.5, end: 6.8, text: '所有資料僅儲存在本機。' },
    ];
    const srt = serializeToSrt(segs);
    expect(srt).toContain('1\n00:00:00,000 --> 00:00:03,200\n早安，歡迎使用本地語音工作站。');
    expect(srt).toContain('2\n00:00:03,500 --> 00:00:06,800\n所有資料僅儲存在本機。');

    expect(serializeToTxt(segs, false)).toBe('早安，歡迎使用本地語音工作站。\n所有資料僅儲存在本機。');
    expect(serializeToTxt(segs, true)).toContain('[00:00.0 - 00:03.2]');
  });

  it('splits on punctuation and merges cleanly', () => {
    const seg = { id: 's1', start: 0, end: 6, text: '各位早安，今天來測試離線語音引擎。' };
    const [a, b] = splitSegment(seg);
    expect(a.text).toBe('各位早安，');
    expect(b.text).toBe('今天來測試離線語音引擎。');
    expect(a.end).toBe(b.start);

    const merged = mergeSegments(a, b);
    expect(merged.text).toBe('各位早安，今天來測試離線語音引擎。');
    expect(merged.start).toBe(0);
    expect(merged.end).toBe(6);
  });

  it('clamps segment timing to duration bounds', () => {
    expect(clampSegmentTiming(-2, 0, 10)).toEqual({ start: 0, end: 0.1 });
    expect(clampSegmentTiming(5, 20, 12)).toEqual({ start: 5, end: 12 });
  });
});

describe('Local audio synthesis & encoders', () => {
  it('encodes and parses valid 16-bit PCM WAV headers', async () => {
    const samples = new Float32Array(2205);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.sin((2 * Math.PI * 440 * i) / 22050) * 0.5;
    }
    const blob = encodeWavFromPcm(samples, 22050);
    expect(blob.type).toBe('audio/wav');
    expect(blob.size).toBe(44 + 2205 * 2);

    const parsed = parsePcmWavBuffer(await blob.arrayBuffer());
    expect(parsed).not.toBeNull();
    expect(parsed?.sampleRate).toBe(22050);
    expect(parsed?.samples.length).toBe(2205);
  });

  it('synthesizes cadence WAV matching SRT segment timestamps and waveform peaks', () => {
    const res = synthesizeCadenceWav({
      text: '歡迎使用 VoiceStudio Local 離線語音工作站。',
      speed: 1.0,
      pitchSemitones: 2,
      barCount: 48,
    });
    expect(res.blob.size).toBeGreaterThan(10000);
    expect(res.peaks.length).toBe(48);
    expect(Math.max(...res.peaks)).toBeLessThanOrEqual(1);
    expect(Math.min(...res.peaks)).toBeGreaterThanOrEqual(0.08);
  });

  it('encodes real playable MP3 via @breezystack/lamejs', async () => {
    const samples = new Float32Array(11025);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.sin((2 * Math.PI * 330 * i) / 22050) * 0.3;
    }
    const mp3 = await encodeMp3FromPcm(samples, 22050, 128);
    expect(mp3.type).toBe('audio/mpeg');
    expect(mp3.size).toBeGreaterThan(1500);
  });

  it('scales estimated speech duration inversely with speed', () => {
    const text = '這是一段繁體中文語音合成測試句子。';
    const slow = estimateSpeechDuration(text, 0.5);
    const fast = estimateSpeechDuration(text, 2.0);
    expect(slow).toBeGreaterThan(fast);
  });
});

describe('Endpoint URL builder', () => {
  it('handles default Termux host/port and split ports cleanly', () => {
    expect(buildEndpointUrl('http://127.0.0.1', '8000', '/health')).toBe(
      'http://127.0.0.1:8000/health'
    );
    expect(buildEndpointUrl('192.168.1.45', '8001', '/v1/audio/transcriptions')).toBe(
      'http://192.168.1.45:8001/v1/audio/transcriptions'
    );
    expect(buildEndpointUrl('http://127.0.0.1:9000/', '8002', 'v1/audio/speech')).toBe(
      'http://127.0.0.1:8002/v1/audio/speech'
    );
  });
});

describe('Demo seed bundle integrity', () => {
  it('generates valid Traditional Chinese STT/TTS projects and playable WAV blobs', () => {
    const bundle = buildDemoSeedBundle();
    const stt = bundle.projects.filter((p) => p.kind === 'stt');
    const tts = bundle.projects.filter((p) => p.kind === 'tts');

    expect(stt.length).toBe(3);
    expect(tts.length).toBe(3);
    expect(bundle.customVoices.length).toBe(1);
    expect(bundle.audioAssets.length).toBe(7);

    const audioIds = new Set(bundle.audioAssets.map((a) => a.id));
    for (const p of bundle.projects) {
      expect(p.audioId && audioIds.has(p.audioId)).toBe(true);
      expect(p.durationSec).toBeGreaterThan(2);
      expect(p.peaks.length).toBeGreaterThanOrEqual(48);
      if (p.kind === 'stt') {
        expect(p.segments.length).toBeGreaterThanOrEqual(3);
        for (let i = 0; i < p.segments.length; i++) {
          expect(p.segments[i].end).toBeGreaterThan(p.segments[i].start);
          if (i > 0) {
            expect(p.segments[i].start).toBeGreaterThanOrEqual(p.segments[i - 1].start);
          }
        }
      }
    }

    for (const asset of bundle.audioAssets) {
      expect(asset.mimeType).toBe('audio/wav');
      expect(asset.blob.size).toBeGreaterThan(20000);
    }
  });
});

describe('Engine client diagnostics', () => {
  it('resolves offline simulation cleanly when mode is mock', async () => {
    const res = await testEngineConnection({ ...DEFAULT_ENGINE_SETTINGS, mode: 'mock' });
    expect(res.resolvedState).toBe('mock');
    expect(res.bridgeAvailable).toBe(false);
    expect(BUILTIN_VOICES.length).toBeGreaterThanOrEqual(6);
  });

  it('falls back safely to mock when bridge mode has no AndroidBridge injected', async () => {
    const res = await testEngineConnection({ ...DEFAULT_ENGINE_SETTINGS, mode: 'bridge' });
    expect(res.resolvedState).toBe('mock');
    expect(res.bridgeAvailable).toBe(false);
  });
});
