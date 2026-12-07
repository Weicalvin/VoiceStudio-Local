import React, { useEffect } from 'react';
import { StudioProvider, useStudioStore } from './hooks/useStudioStore';
import { TopStatusBar } from './components/TopStatusBar';
import { BottomNav } from './components/BottomNav';
import { ToastViewport } from './components/ToastViewport';
import { AppBootSkeleton } from './components/SkeletonLoaders';
import { SttTab } from './components/tabs/SttTab';
import { TtsTab } from './components/tabs/TtsTab';
import { ProjectsTab } from './components/tabs/ProjectsTab';
import { SettingsTab } from './components/tabs/SettingsTab';

const StudioShell: React.FC = () => {
  const { isReady, activeTab } = useStudioStore();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [activeTab]);

  return (
    <div className="min-h-[100dvh] w-full bg-[#07090D] studio-backdrop flex justify-center">
      <div className="relative w-full max-w-[560px] min-h-[100dvh] bg-[#0D1017] sm:border-x sm:border-white/[0.06] sm:shadow-[0_0_80px_rgba(0,0,0,0.65)] flex flex-col">
        <TopStatusBar />

        <main
          className="flex-1 pb-[84px] pb-safe"
          role="tabpanel"
          aria-label={
            activeTab === 'stt'
              ? '語音轉錄 STT 工作區'
              : activeTab === 'tts'
                ? '語音合成 TTS 工作區'
                : activeTab === 'projects'
                  ? '專案紀錄管理'
                  : '本地引擎設定'
          }
        >
          {!isReady ? (
            <AppBootSkeleton />
          ) : activeTab === 'stt' ? (
            <SttTab />
          ) : activeTab === 'tts' ? (
            <TtsTab />
          ) : activeTab === 'projects' ? (
            <ProjectsTab />
          ) : (
            <SettingsTab />
          )}
        </main>

        <ToastViewport />
        <BottomNav />
      </div>
    </div>
  );
};

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class StudioErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || '未知介面錯誤' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-[100dvh] bg-[#090B10] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-sm w-full rounded-2xl bg-[#141822] border border-white/[0.10] p-5 space-y-3 text-center">
            <h1 className="text-[16px] font-semibold">介面發生暫時性異常</h1>
            <p className="text-[12.5px] text-slate-400 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full h-10 rounded-xl bg-teal-400 text-[#051414] font-semibold text-[13px]"
            >
              重新載入工作站
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export const App: React.FC = () => (
  <StudioErrorBoundary>
    <StudioProvider>
      <StudioShell />
    </StudioProvider>
  </StudioErrorBoundary>
);

export default App;
