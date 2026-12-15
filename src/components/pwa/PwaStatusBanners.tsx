import { RefreshCw, WifiOff, X } from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

export const PwaStatusBanners: React.FC = () => {
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  useEffect(() => {
    const goOffline = () => setIsOffline(true);
    const goOnline = () => setIsOffline(false);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  return (
    <>
      {isOffline && (
        <div
          role="status"
          className="bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 dark:border-amber-900 px-4 py-2 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-center gap-2"
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>You are currently offline. Live HR and payroll actions require an internet connection.</span>
        </div>
      )}

      {needRefresh && (
        <div
          role="status"
          className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom))] left-4 right-4 sm:right-auto z-50 sm:max-w-sm rounded-xl border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 shadow-xl p-3.5 flex items-start gap-3"
        >
          <div className="mt-0.5 p-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 shrink-0">
            <RefreshCw className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1 text-xs">
            <div className="font-semibold text-slate-900 dark:text-slate-100">Update available</div>
            <p className="mt-0.5 text-slate-600 dark:text-slate-300">
              A newer version of Topclues HR is ready.
            </p>
            <div className="mt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => void updateServiceWorker(true)}
                className="px-2.5 py-1 rounded-md bg-indigo-600 text-white font-semibold hover:bg-indigo-700"
              >
                Update Now
              </button>
              <button
                type="button"
                onClick={() => setNeedRefresh(false)}
                className="px-2 py-1 rounded-md text-slate-500 hover:text-slate-700 dark:hover:text-slate-200"
              >
                Later
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setNeedRefresh(false)}
            aria-label="Dismiss update banner"
            className="p-1 rounded text-slate-400 hover:text-slate-600"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </>
  );
};
