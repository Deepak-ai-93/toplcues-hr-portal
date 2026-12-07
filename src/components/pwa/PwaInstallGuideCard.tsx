import { CheckCircle2, Download, Laptop, MonitorSmartphone, Share, Smartphone } from 'lucide-react';
import React, { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

interface PwaInstallGuideCardProps {
  variant?: 'dashboard' | 'landing';
}

export const PwaInstallGuideCard: React.FC<PwaInstallGuideCardProps> = ({ variant = 'dashboard' }) => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState<boolean>(() => isStandaloneMode());

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setInstalled(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  async function handleInstall() {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setDeferredPrompt(null);
    }
  }

  return (
    <div
      className={
        variant === 'landing'
          ? 'rounded-3xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm'
          : 'bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4'
      }
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 shrink-0">
            <MonitorSmartphone className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                Download Topclues HR App (PWA)
              </h3>
              {installed ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <CheckCircle2 className="w-3 h-3" />
                  Installed &amp; Running as App
                </span>
              ) : (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  Installable Web App
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Install directly on your phone or computer for one-tap access to leaves, live salary, and notifications — no App Store needed.
            </p>
          </div>
        </div>

        {!installed && deferredPrompt && (
          <button
            type="button"
            onClick={() => void handleInstall()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 transition-colors shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Install App Now</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mt-4 text-xs">
        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
          <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5 text-emerald-600" />
            Android (Chrome / Edge)
          </div>
          <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
            Tap <strong>Install App</strong> above or browser menu (<strong>⋮</strong>) → <strong>Install app / Add to Home screen</strong>. Stored in your <strong>App Drawer &amp; Home Screen</strong>.
          </p>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
          <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <Share className="w-3.5 h-3.5 text-indigo-600" />
            iPhone / iPad (Safari)
          </div>
          <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
            Tap Safari’s <strong>Share</strong> button → <strong>Add to Home Screen</strong> → <strong>Add</strong>. Stored on your <strong>iPhone Home Screen</strong> as <strong>Topclues HR</strong>.
          </p>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-1">
          <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
            <Laptop className="w-3.5 h-3.5 text-sky-600" />
            Windows / Mac &amp; How to Check
          </div>
          <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
            Click the <strong>Install (⊕)</strong> icon in the address bar. Stored in <strong>Start Menu / Applications</strong>. Open it to verify it launches without a browser bar (or check <code>chrome://apps</code>).
          </p>
        </div>
      </div>
    </div>
  );
};
