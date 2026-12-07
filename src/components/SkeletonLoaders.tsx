import React from 'react';

export const AppBootSkeleton: React.FC = () => (
  <div className="px-4 py-5 space-y-4">
    <div className="rounded-2xl bg-[#141822] border border-white/[0.06] p-4 space-y-3">
      <div className="h-4 w-32 rounded-md skeleton-shimmer" />
      <div className="grid grid-cols-2 gap-3">
        <div className="h-20 rounded-xl skeleton-shimmer" />
        <div className="h-20 rounded-xl skeleton-shimmer" />
      </div>
    </div>
    <div className="rounded-2xl bg-[#141822] border border-white/[0.06] p-4 space-y-3">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-full skeleton-shimmer shrink-0" />
        <div className="h-10 flex-1 rounded-xl skeleton-shimmer" />
      </div>
    </div>
    <div className="space-y-2.5">
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="rounded-2xl bg-[#141822] border border-white/[0.06] p-3.5 space-y-2"
        >
          <div className="flex items-center gap-2">
            <div className="h-4 w-16 rounded skeleton-shimmer" />
            <div className="h-4 w-24 rounded skeleton-shimmer" />
          </div>
          <div className="h-4 w-full rounded skeleton-shimmer" />
          <div className="h-4 w-3/4 rounded skeleton-shimmer" />
        </div>
      ))}
    </div>
  </div>
);

export const SttInferenceSkeleton: React.FC = () => (
  <div className="space-y-2.5" aria-label="正在載入轉錄字幕">
    {[0, 1, 2, 3].map((i) => (
      <div
        key={i}
        className="rounded-2xl bg-[#141822] border border-white/[0.06] p-3.5 space-y-2.5"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="h-5 w-8 rounded-md skeleton-shimmer" />
            <div className="h-5 w-36 rounded-md skeleton-shimmer" />
          </div>
          <div className="h-4 w-10 rounded skeleton-shimmer" />
        </div>
        <div className="h-4 w-full rounded skeleton-shimmer" />
        <div className={`h-4 rounded skeleton-shimmer ${i % 2 === 0 ? 'w-4/5' : 'w-2/3'}`} />
      </div>
    ))}
  </div>
);

export const TtsWaveformSkeleton: React.FC = () => (
  <div
    className="rounded-2xl bg-[#141822] border border-sky-400/20 p-4 space-y-3"
    aria-label="正在生成音訊波形"
  >
    <div className="flex items-center justify-between">
      <div className="h-4 w-28 rounded skeleton-shimmer" />
      <div className="h-4 w-16 rounded skeleton-shimmer" />
    </div>
    <div className="flex items-center gap-3">
      <div className="w-12 h-12 rounded-full skeleton-shimmer shrink-0" />
      <div className="flex-1 flex items-center gap-[3px] h-12">
        {Array.from({ length: 34 }, (_, idx) => {
          const pct = 24 + Math.round(Math.abs(Math.sin(idx * 0.45)) * 66);
          return (
            <span
              key={idx}
              style={{ height: `${pct}%` }}
              className="flex-1 rounded-full skeleton-shimmer"
            />
          );
        })}
      </div>
    </div>
    <div className="grid grid-cols-2 gap-2.5 pt-1">
      <div className="h-10 rounded-xl skeleton-shimmer" />
      <div className="h-10 rounded-xl skeleton-shimmer" />
    </div>
  </div>
);
