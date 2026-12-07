import React from 'react';
import { FolderKanban, Mic, SlidersHorizontal, Volume2 } from 'lucide-react';
import type { TabId } from '../types/studio';
import { useStudioStore } from '../hooks/useStudioStore';

const NAV_ITEMS: Array<{
  id: TabId;
  label: string;
  shortSub: string;
  icon: React.ComponentType<{ className?: string }>;
  accentClass: string;
  pillBg: string;
}> = [
  {
    id: 'stt',
    label: '語音轉錄',
    shortSub: 'STT',
    icon: Mic,
    accentClass: 'text-teal-300',
    pillBg: 'bg-teal-400/14 border-teal-400/25',
  },
  {
    id: 'tts',
    label: '語音合成',
    shortSub: 'TTS',
    icon: Volume2,
    accentClass: 'text-sky-300',
    pillBg: 'bg-sky-400/14 border-sky-400/25',
  },
  {
    id: 'projects',
    label: '專案紀錄',
    shortSub: 'CRUD',
    icon: FolderKanban,
    accentClass: 'text-slate-100',
    pillBg: 'bg-white/[0.10] border-white/[0.14]',
  },
  {
    id: 'settings',
    label: '引擎設定',
    shortSub: 'API',
    icon: SlidersHorizontal,
    accentClass: 'text-slate-100',
    pillBg: 'bg-white/[0.10] border-white/[0.14]',
  },
];

export const BottomNav: React.FC = () => {
  const { activeTab, setActiveTab, projects, connectionState } = useStudioStore();

  return (
    <nav
      aria-label="主導航列"
      className="fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[560px] z-40 pb-safe bg-[#0D1017]/95 backdrop-blur-xl border-t border-white/[0.08] shadow-[0_-8px_28px_rgba(0,0,0,0.45)]"
    >
      <div className="grid grid-cols-4 h-[66px] px-1.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={`${item.label}（${item.shortSub}）`}
              onClick={() => setActiveTab(item.id)}
              className={`relative flex flex-col items-center justify-center gap-0.5 rounded-xl transition active:scale-95 ${
                isActive ? item.accentClass : 'text-slate-500 hover:text-slate-300'
              }`}
            >
              <span
                className={`relative flex items-center justify-center w-12 h-7 rounded-full border transition-all duration-150 ${
                  isActive ? item.pillBg : 'border-transparent'
                }`}
              >
                <Icon className="w-[18px] h-[18px]" />
                {item.id === 'projects' && projects.length > 0 && (
                  <span
                    className={`absolute -top-1 -right-0.5 min-w-[16px] h-[16px] px-1 rounded-full text-[9.5px] font-mono font-semibold flex items-center justify-center leading-none ${
                      isActive
                        ? 'bg-teal-400 text-[#071014]'
                        : 'bg-slate-700 text-slate-200 border border-[#0D1017]'
                    }`}
                  >
                    {projects.length > 99 ? '99+' : projects.length}
                  </span>
                )}
                {item.id === 'settings' && connectionState === 'offline' && (
                  <span className="absolute top-0.5 right-1.5 w-2 h-2 rounded-full bg-rose-400 ring-2 ring-[#0D1017]" />
                )}
              </span>
              <span className={`text-[11px] leading-tight ${isActive ? 'font-semibold' : 'font-medium'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
};
