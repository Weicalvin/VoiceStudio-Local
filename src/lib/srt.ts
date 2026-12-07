import type { SrtSegment } from '../types/studio';
import { generateId } from './format';

/**
 * Format seconds to standard SRT timestamp: HH:MM:SS,mmm
 */
export function formatSrtTimestamp(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalMs = Math.round(safe * 1000);
  const hrs = Math.floor(totalMs / 3600000);
  const mins = Math.floor((totalMs % 3600000) / 60000);
  const secs = Math.floor((totalMs % 60000) / 1000);
  const ms = totalMs % 1000;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

/**
 * Format compact badge timestamp: MM:SS.s (or HH:MM:SS.s if >= 1h)
 */
export function formatCompactTimestamp(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const totalTenths = Math.round(safe * 10);
  const hrs = Math.floor(totalTenths / 36000);
  const mins = Math.floor((totalTenths % 36000) / 600);
  const secs = Math.floor((totalTenths % 600) / 10);
  const tenths = totalTenths % 10;
  const body = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
  return hrs > 0 ? `${String(hrs).padStart(2, '0')}:${body}` : body;
}

/**
 * Parse flexible timestamp input:
 * - "00:01:23,450" or "00:01:23.450"
 * - "01:23.45" or "01:23"
 * - "83.4"
 * Returns seconds or null if invalid.
 */
export function parseSrtTimestamp(raw: string): number | null {
  const trimmed = raw.trim().replace(',', '.');
  if (!trimmed) return null;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const val = Number(trimmed);
    return Number.isFinite(val) && val >= 0 ? val : null;
  }

  const parts = trimmed.split(':');
  if (parts.length < 2 || parts.length > 3) return null;

  if (parts.length === 2) {
    const [mStr, sStr] = parts;
    if (!/^\d+$/.test(mStr) || !/^\d+(\.\d+)?$/.test(sStr)) return null;
    const m = Number(mStr);
    const s = Number(sStr);
    if (s >= 60) return null;
    return Math.round((m * 60 + s) * 1000) / 1000;
  }

  const [hStr, mStr, sStr] = parts;
  if (!/^\d+$/.test(hStr) || !/^\d+$/.test(mStr) || !/^\d+(\.\d+)?$/.test(sStr)) return null;
  const h = Number(hStr);
  const m = Number(mStr);
  const s = Number(sStr);
  if (m >= 60 || s >= 60) return null;
  return Math.round((h * 3600 + m * 60 + s) * 1000) / 1000;
}

export function serializeToSrt(segments: SrtSegment[]): string {
  return segments
    .map((seg, idx) => {
      const start = formatSrtTimestamp(seg.start);
      const end = formatSrtTimestamp(Math.max(seg.end, seg.start + 0.1));
      const body = seg.text.trim();
      return `${idx + 1}\n${start} --> ${end}\n${body}`;
    })
    .join('\n\n')
    .concat(segments.length > 0 ? '\n' : '');
}

export function serializeToTxt(segments: SrtSegment[], includeTimestamps = false): string {
  if (!includeTimestamps) {
    return segments
      .map((s) => s.text.trim())
      .filter(Boolean)
      .join('\n');
  }
  return segments
    .map((s) => `[${formatCompactTimestamp(s.start)} - ${formatCompactTimestamp(s.end)}] ${s.text.trim()}`)
    .join('\n');
}

export function joinSegmentsText(segments: SrtSegment[]): string {
  return segments
    .map((s) => s.text.trim())
    .filter(Boolean)
    .join('\n');
}

export function splitSegment(segment: SrtSegment): [SrtSegment, SrtSegment] {
  const midTime = Math.round(((segment.start + segment.end) / 2) * 100) / 100;
  const text = segment.text.trim();

  // Prefer splitting on Chinese/English punctuation near the middle
  const midIdx = Math.floor(text.length / 2);
  let splitIdx = -1;
  let bestDist = Infinity;
  const punct = /[，。！？、；,.!?;]/;

  for (let i = 1; i < text.length - 1; i++) {
    if (punct.test(text[i])) {
      const dist = Math.abs(i - midIdx);
      if (dist < bestDist) {
        bestDist = dist;
        splitIdx = i + 1;
      }
    }
  }

  if (splitIdx === -1 && text.length > 4) {
    splitIdx = midIdx;
  }

  const firstText = splitIdx > 0 ? text.slice(0, splitIdx).trim() : text;
  const secondText = splitIdx > 0 ? text.slice(splitIdx).trim() : '';

  return [
    {
      ...segment,
      end: Math.max(segment.start + 0.2, midTime),
      text: firstText,
    },
    {
      id: generateId('seg'),
      start: Math.max(segment.start + 0.2, midTime),
      end: Math.max(segment.end, midTime + 0.5),
      text: secondText || '（新字幕片段）',
      speaker: segment.speaker,
      confidence: segment.confidence,
    },
  ];
}

export function mergeSegments(first: SrtSegment, second: SrtSegment): SrtSegment {
  const needsSpace = /[A-Za-z0-9]$/.test(first.text.trim()) && /^[A-Za-z0-9]/.test(second.text.trim());
  return {
    ...first,
    end: Math.max(first.end, second.end),
    text: `${first.text.trim()}${needsSpace ? ' ' : ''}${second.text.trim()}`,
  };
}

export function clampSegmentTiming(
  start: number,
  end: number,
  maxDuration?: number
): { start: number; end: number } {
  const upper = maxDuration && maxDuration > 0 ? maxDuration : Number.MAX_SAFE_INTEGER;
  const s = Math.max(0, Math.min(start, Math.max(0, upper - 0.1)));
  const e = Math.max(s + 0.1, Math.min(end, upper));
  return {
    start: Math.round(s * 1000) / 1000,
    end: Math.round(e * 1000) / 1000,
  };
}
