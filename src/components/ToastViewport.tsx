import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useStudioStore } from '../hooks/useStudioStore';

export const ToastViewport: React.FC = () => {
  const { toasts, dismissToast } = useStudioStore();

  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-[82px] left-1/2 -translate-x-1/2 w-full max-w-[536px] px-3 z-50 flex flex-col gap-2 pointer-events-none pb-safe"
      aria-live="polite"
      aria-atomic="false"
    >
      {toasts.map((toast) => {
        const meta = (() => {
          switch (toast.tone) {
            case 'success':
              return {
                icon: CheckCircle2,
                iconCls: 'text-emerald-400',
                borderCls: 'border-emerald-400/25',
              };
            case 'warning':
              return {
                icon: AlertTriangle,
                iconCls: 'text-amber-400',
                borderCls: 'border-amber-400/25',
              };
            case 'error':
              return {
                icon: XCircle,
                iconCls: 'text-rose-400',
                borderCls: 'border-rose-400/30',
              };
            default:
              return {
                icon: Info,
                iconCls: 'text-teal-300',
                borderCls: 'border-white/[0.12]',
              };
          }
        })();
        const Icon = meta.icon;

        return (
          <div
            key={toast.id}
            className={`animate-toast-in pointer-events-auto flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-[#181E2B]/96 backdrop-blur-xl border ${meta.borderCls} shadow-[0_12px_32px_rgba(0,0,0,0.55)]`}
          >
            <Icon className={`w-4 h-4 shrink-0 ${meta.iconCls}`} />
            <p className="text-[12.5px] text-slate-100 leading-snug flex-1 min-w-0">
              {toast.message}
            </p>
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                onClick={() => {
                  toast.onAction?.();
                  dismissToast(toast.id);
                }}
                className="px-2.5 py-1 rounded-lg text-[12px] font-semibold bg-teal-400/18 text-teal-200 border border-teal-400/30 hover:bg-teal-400/28 active:scale-95 transition shrink-0"
              >
                {toast.actionLabel}
              </button>
            )}
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="關閉提示"
              className="p-1 text-slate-500 hover:text-slate-200 transition shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
