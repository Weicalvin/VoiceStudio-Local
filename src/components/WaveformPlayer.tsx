import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, RotateCw } from 'lucide-react';
import { formatDuration } from '../lib/format';
import { generateFallbackPeaks } from '../lib/audio';

export interface SeekRequest {
  time: number;
  autoplay?: boolean;
  action?: 'seek' | 'pause';
  nonce: number;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, radius);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

interface WaveformPlayerProps {
  audioBlob: Blob | null;
  peaks?: number[];
  durationHint?: number;
  accent?: 'teal' | 'sky';
  compact?: boolean;
  label?: string;
  sublabel?: string;
  highlightRange?: { start: number; end: number } | null;
  seekRequest?: SeekRequest | null;
  onTimeUpdate?: (currentTime: number, isPlaying: boolean) => void;
  onPlayStateChange?: (isPlaying: boolean, currentTime: number) => void;
  showSpeedControl?: boolean;
  showSkipButtons?: boolean;
}

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];

export const WaveformPlayer: React.FC<WaveformPlayerProps> = ({
  audioBlob,
  peaks,
  durationHint = 0,
  accent = 'teal',
  compact = false,
  label,
  sublabel,
  highlightRange = null,
  seekRequest = null,
  onTimeUpdate,
  onPlayStateChange,
  showSpeedControl = true,
  showSkipButtons = false,
}) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const draggingRef = useRef<boolean>(false);

  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(durationHint);
  const [rateIdx, setRateIdx] = useState(1); // 1x
  const [canvasWidth, setCanvasWidth] = useState(320);

  const bars = useMemo(() => {
    if (peaks && peaks.length >= 12) return peaks;
    return generateFallbackPeaks(compact ? 42 : 68, 77);
  }, [peaks, compact]);

  // Manage Blob URL cleanly
  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(durationHint);

    if (!audioBlob) {
      setAudioUrl(null);
      return;
    }
    const url = URL.createObjectURL(audioBlob);
    setAudioUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [audioBlob, durationHint]);

  // Keep canvas responsive with ResizeObserver
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 20) setCanvasWidth(Math.floor(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Sync smooth playhead via requestAnimationFrame while playing
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }
    const tick = () => {
      const el = audioRef.current;
      if (el && !draggingRef.current) {
        setCurrentTime(el.currentTime);
        onTimeUpdate?.(el.currentTime, !el.paused);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isPlaying, onTimeUpdate]);

  // Handle external seek / pause trigger (e.g. tapping an SRT subtitle line)
  useEffect(() => {
    if (!seekRequest) return;
    const el = audioRef.current;
    if (seekRequest.action === 'pause') {
      if (el && !el.paused) {
        el.pause();
      }
      setIsPlaying(false);
      onPlayStateChange?.(false, el?.currentTime ?? currentTime);
      return;
    }
    const total = (el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration) || durationHint;
    const target = Math.max(0, Math.min(seekRequest.time, total > 0 ? total : seekRequest.time));
    setCurrentTime(target);
    if (el) {
      try {
        el.currentTime = target;
      } catch {
        // Metadata not yet loaded; try once ready
      }
      if (seekRequest.autoplay && audioUrl) {
        void el.play().then(
          () => {
            setIsPlaying(true);
            onPlayStateChange?.(true, target);
          },
          () => {
            // Autoplay rejected gracefully
          }
        );
      }
    }
    onTimeUpdate?.(target, Boolean(seekRequest.autoplay));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seekRequest?.nonce]);

  // Draw crisp high-DPI waveform bars
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const height = compact ? 34 : 50;
    const width = Math.max(120, canvasWidth);

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const effectiveDur = Math.max(0.01, duration || durationHint || 1);
    const progress = Math.max(0, Math.min(1, currentTime / effectiveDur));

    // Active subtitle segment region tint
    if (highlightRange && effectiveDur > 0) {
      const rx1 = Math.max(0, (highlightRange.start / effectiveDur) * width);
      const rx2 = Math.min(width, (highlightRange.end / effectiveDur) * width);
      if (rx2 > rx1) {
        ctx.fillStyle =
          accent === 'teal' ? 'rgba(45, 212, 191, 0.12)' : 'rgba(56, 189, 248, 0.12)';
        drawRoundedRect(ctx, rx1, 1, Math.max(3, rx2 - rx1), height - 2, 4);
        ctx.fill();
      }
    }

    const count = bars.length;
    const slot = width / count;
    const barW = Math.max(2, Math.min(4.2, slot * 0.6));
    const midY = height / 2;
    const playedColor = accent === 'teal' ? '#2DD4BF' : '#38BDF8';
    const highlightUnplayed =
      accent === 'teal' ? 'rgba(94, 234, 212, 0.45)' : 'rgba(125, 211, 252, 0.45)';
    const idleColor = 'rgba(148, 163, 184, 0.28)';

    for (let i = 0; i < count; i++) {
      const ratio = (i + 0.5) / count;
      const barTime = ratio * effectiveDur;
      const amp = Math.max(0.1, Math.min(1, bars[i]));
      const h = Math.max(4, amp * (height - 8));
      const x = i * slot + (slot - barW) / 2;
      const y = midY - h / 2;

      const inHighlight =
        highlightRange && barTime >= highlightRange.start && barTime <= highlightRange.end;

      if (ratio <= progress) {
        ctx.fillStyle = playedColor;
      } else if (inHighlight) {
        ctx.fillStyle = highlightUnplayed;
      } else {
        ctx.fillStyle = idleColor;
      }

      drawRoundedRect(ctx, x, y, barW, h, barW / 2);
      ctx.fill();
    }

    // Precision playhead needle
    if (progress > 0 && progress < 1) {
      const px = Math.max(1, Math.min(width - 1, progress * width));
      ctx.fillStyle = '#F8FAFC';
      drawRoundedRect(ctx, px - 1, 2, 2, height - 4, 1);
      ctx.fill();
    }
  }, [bars, canvasWidth, compact, currentTime, duration, durationHint, accent, highlightRange]);

  const togglePlay = useCallback(() => {
    const el = audioRef.current;
    if (!el || !audioUrl) return;
    if (el.paused) {
      if (el.duration && el.currentTime >= el.duration - 0.05) {
        el.currentTime = 0;
      }
      el.playbackRate = PLAYBACK_RATES[rateIdx];
      void el.play().then(
        () => {
          setIsPlaying(true);
          onPlayStateChange?.(true, el.currentTime);
        },
        () => {
          setIsPlaying(false);
        }
      );
    } else {
      el.pause();
      setIsPlaying(false);
      onPlayStateChange?.(false, el.currentTime);
    }
  }, [audioUrl, rateIdx, onPlayStateChange]);

  const seekByClientX = useCallback(
    (clientX: number) => {
      const el = wrapperRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const total = duration || durationHint || 0;
      const target = ratio * total;
      setCurrentTime(target);
      if (audioRef.current && total > 0) {
        audioRef.current.currentTime = target;
      }
      onTimeUpdate?.(target, isPlaying);
    },
    [duration, durationHint, isPlaying, onTimeUpdate]
  );

  const nudge = useCallback(
    (delta: number) => {
      const total = duration || durationHint || 0;
      const next = Math.max(0, Math.min(total, currentTime + delta));
      setCurrentTime(next);
      if (audioRef.current) {
        audioRef.current.currentTime = next;
      }
      onTimeUpdate?.(next, isPlaying);
    },
    [currentTime, duration, durationHint, isPlaying, onTimeUpdate]
  );

  const cycleRate = useCallback(() => {
    const nextIdx = (rateIdx + 1) % PLAYBACK_RATES.length;
    setRateIdx(nextIdx);
    if (audioRef.current) {
      audioRef.current.playbackRate = PLAYBACK_RATES[nextIdx];
    }
  }, [rateIdx]);

  const effectiveTotal = duration || durationHint;
  const playBtnCls =
    accent === 'teal'
      ? 'bg-teal-400 text-[#061314] hover:bg-teal-300 shadow-[0_4px_16px_rgba(45,212,191,0.28)]'
      : 'bg-sky-400 text-[#06111A] hover:bg-sky-300 shadow-[0_4px_16px_rgba(56,189,248,0.28)]';

  return (
    <div
      className={`rounded-2xl bg-[#11151F] border border-white/[0.07] ${
        compact ? 'px-3 py-2.5' : 'p-3.5'
      }`}
    >
      {audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          preload="metadata"
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
            e.currentTarget.playbackRate = PLAYBACK_RATES[rateIdx];
          }}
          onEnded={() => {
            setIsPlaying(false);
            const endTime = audioRef.current?.duration || effectiveTotal;
            setCurrentTime(endTime);
            onTimeUpdate?.(endTime, false);
            onPlayStateChange?.(false, endTime);
          }}
          onPause={() => {
            setIsPlaying(false);
          }}
          onPlay={() => {
            setIsPlaying(true);
          }}
        />
      )}

      {(label || sublabel) && !compact && (
        <div className="flex items-center justify-between gap-2 mb-2.5">
          <div className="min-w-0">
            {label && <p className="text-[12.5px] font-medium text-slate-200 truncate">{label}</p>}
            {sublabel && <p className="text-[11px] text-slate-500 truncate">{sublabel}</p>}
          </div>
          {showSpeedControl && (
            <button
              type="button"
              onClick={cycleRate}
              className="px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.08] text-[11px] font-mono text-slate-300 hover:bg-white/[0.11] active:scale-95 transition shrink-0"
              title="切換播放倍速"
            >
              {PLAYBACK_RATES[rateIdx]}x
            </button>
          )}
        </div>
      )}

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          disabled={!audioUrl}
          aria-label={isPlaying ? '暫停播放' : '開始播放'}
          className={`shrink-0 rounded-full flex items-center justify-center transition active:scale-92 disabled:opacity-40 disabled:cursor-not-allowed ${
            compact ? 'w-9 h-9' : 'w-11 h-11'
          } ${playBtnCls}`}
        >
          {isPlaying ? (
            <Pause className={compact ? 'w-4 h-4 fill-current' : 'w-[18px] h-[18px] fill-current'} />
          ) : (
            <Play
              className={`${compact ? 'w-4 h-4' : 'w-[18px] h-[18px]'} fill-current translate-x-[1px]`}
            />
          )}
        </button>

        <div className="flex-1 min-w-0">
          <div
            ref={wrapperRef}
            role="slider"
            tabIndex={0}
            aria-label="音訊波形進度條"
            aria-valuemin={0}
            aria-valuemax={Math.round(effectiveTotal * 10) / 10}
            aria-valuenow={Math.round(currentTime * 10) / 10}
            onPointerDown={(e) => {
              draggingRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              seekByClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (!draggingRef.current) return;
              seekByClientX(e.clientX);
            }}
            onPointerUp={() => {
              draggingRef.current = false;
            }}
            onPointerCancel={() => {
              draggingRef.current = false;
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                nudge(-2);
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                nudge(2);
              } else if (e.key === ' ') {
                e.preventDefault();
                togglePlay();
              }
            }}
            className="w-full cursor-pointer touch-none select-none py-0.5 focus:outline-none focus-visible:ring-1 focus-visible:ring-teal-400/60 rounded"
          >
            <canvas ref={canvasRef} className="block w-full" />
          </div>

          <div className="flex items-center justify-between text-[10.5px] font-mono tabular-nums text-slate-400 mt-1">
            <span className={accent === 'teal' ? 'text-teal-300/90' : 'text-sky-300/90'}>
              {formatDuration(currentTime, !compact)}
            </span>

            {showSkipButtons && !compact && (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => nudge(-5)}
                  className="inline-flex items-center gap-0.5 text-slate-400 hover:text-slate-100 active:scale-90 transition"
                  aria-label="倒轉 5 秒"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>5s</span>
                </button>
                <button
                  type="button"
                  onClick={() => nudge(5)}
                  className="inline-flex items-center gap-0.5 text-slate-400 hover:text-slate-100 active:scale-90 transition"
                  aria-label="快轉 5 秒"
                >
                  <span>5s</span>
                  <RotateCw className="w-3 h-3" />
                </button>
              </div>
            )}

            <span>{formatDuration(effectiveTotal, !compact)}</span>
          </div>
        </div>
      </div>
    </div>
  );
};
