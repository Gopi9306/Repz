import React, { useEffect, useState } from 'react';
import { RefreshCw, Sparkles, WifiOff, X } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';
import {
  applyPwaUpdate,
  dismissPwaUpdate,
  subscribePwaUpdate,
} from '../../utils/pwa';

export const PwaStatusBar: React.FC = () => {
  const isOnline = useOnlineStatus();
  const [updateAvailable, setUpdateAvailable] = useState(false);

  useEffect(() => {
    return subscribePwaUpdate(setUpdateAvailable);
  }, []);

  if (isOnline && !updateAvailable) return null;

  return (
    <div className="sticky top-0 z-50 w-full space-y-0">
      {!isOnline && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300/80 bg-amber-50 px-3 py-2 text-xs text-amber-950 sm:px-5 dark:border-amber-800/70 dark:bg-amber-950/90 dark:text-amber-100"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <WifiOff className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-300" />
            <span className="font-medium leading-snug">
              You are offline. Changes and attendance submissions require an active internet connection.
            </span>
          </div>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border border-amber-300 bg-white px-3 text-[11px] font-semibold text-amber-900 transition-colors hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-900/60 dark:text-amber-100 dark:hover:bg-amber-900 cursor-pointer"
          >
            <RefreshCw className="h-3 w-3" />
            Retry
          </button>
        </div>
      )}

      {isOnline && updateAvailable && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-2 border-b border-[#0878D1]/25 bg-[#EAF4FC] px-3 py-2 text-xs text-[#005A9E] sm:px-5 dark:border-[#0878D1]/40 dark:bg-[#0D213B] dark:text-[#BAE0FD]"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <Sparkles className="h-4 w-4 shrink-0 text-[#0878D1] dark:text-[#66B8FA]" />
            <span className="font-medium">
              A new update of Repz is ready. Update when you finish your current task.
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={applyPwaUpdate}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-[#0878D1] px-3 text-[11px] font-bold text-white transition-colors hover:bg-[#005A9E] cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              Update Now
            </button>
            <button
              type="button"
              onClick={dismissPwaUpdate}
              className="flex h-7 w-7 items-center justify-center rounded-full text-slate-500 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Dismiss update notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
