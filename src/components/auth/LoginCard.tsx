import {
  AlertCircle,
  Building2,
  Lock,
  ScanFace,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import React from 'react';
import {
  DEMO_ACCOUNTS,
  IS_DEMO_LOGIN_ENABLED,
  IS_DEV_PERSONA_ENABLED,
  useAuth,
} from '../../lib/authContext';

interface LoginCardProps {
  onClose?: () => void;
  onOpenWorkTime?: () => void;
  showBrand?: boolean;
}

export const LoginCard: React.FC<LoginCardProps> = ({
  onClose,
  onOpenWorkTime,
  showBrand = false,
}) => {
  const {
    signIn,
    signInDemo,
    isLoading,
    unauthorizedMessage,
    clearUnauthorizedMessage,
    simulatePersona,
  } = useAuth();

  return (
    <div className="relative w-full rounded-2xl border border-slate-200/80 bg-white/95 p-6 shadow-2xl shadow-slate-900/10 backdrop-blur-xl sm:p-8">
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign in"
          className="absolute right-4 top-4 rounded-full p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      )}

      {showBrand && (
        <div className="mb-6 flex flex-col items-center text-center">
          <img
            src="/brand/topclues-logo-dark.png"
            alt="Topclues Solutions"
            className="h-10 w-auto"
          />
          <p className="mt-2 text-xs font-medium text-slate-500">
            Payroll &amp; Salary Slip Management
          </p>
        </div>
      )}

      {unauthorizedMessage && (
        <div className="mb-6 rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
            <div className="text-sm">
              <div className="font-semibold">Access Denied</div>
              <div className="mt-1">{unauthorizedMessage}</div>
              <button
                onClick={clearUnauthorizedMessage}
                className="mt-2 text-xs font-medium text-red-700 underline hover:no-underline"
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-4">
        <div className="text-center text-xs text-slate-500">
          Sign in with your verified corporate Google Account.
        </div>

        <button
          onClick={signIn}
          disabled={isLoading}
          className="flex w-full items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 shadow-sm transition-all hover:-translate-y-0.5 hover:bg-slate-50 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-slate-900 focus:ring-offset-2 disabled:translate-y-0 disabled:opacity-50"
        >
          <svg className="h-5 w-5" viewBox="0 0 24 24">
            <path
              fill="#4285F4"
              d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
            />
            <path
              fill="#34A853"
              d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
            />
            <path
              fill="#FBBC05"
              d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
            />
            <path
              fill="#EA4335"
              d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
            />
          </svg>
          <span>{isLoading ? 'Verifying…' : 'Continue with Google'}</span>
        </button>

        {onOpenWorkTime && (
          <div className="border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={onOpenWorkTime}
              disabled={isLoading}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-2.5 text-xs font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 disabled:opacity-50"
            >
              <ScanFace className="h-4 w-4" />
              <span>Topclues WorkTime Device Login</span>
            </button>
          </div>
        )}
      </div>

      {IS_DEMO_LOGIN_ENABLED && (
        <div className="mt-6 border-t border-slate-200 pt-5">
          <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Demo Access
          </div>
          <p className="mb-3 text-[11px] text-slate-500">
            Explore the portal with sample data. Choose a role to enter instantly.
          </p>
          <div className="space-y-2">
            <button
              type="button"
              disabled={isLoading}
              onClick={() => signInDemo('SUPER_ADMIN')}
              className="flex w-full items-center justify-between rounded-lg border border-indigo-200 bg-indigo-50/60 px-3 py-2 text-xs text-indigo-900 transition-colors hover:bg-indigo-100/70 disabled:opacity-50"
            >
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-indigo-600" />
                <div className="text-left">
                  <div className="font-semibold">{DEMO_ACCOUNTS.SUPER_ADMIN.label}</div>
                  <div className="text-[11px] text-indigo-600">
                    {DEMO_ACCOUNTS.SUPER_ADMIN.description}
                  </div>
                </div>
              </div>
              <span className="rounded bg-indigo-200 px-1.5 py-0.5 font-mono text-[10px] uppercase text-indigo-800">
                Demo
              </span>
            </button>

            <button
              type="button"
              disabled={isLoading}
              onClick={() => signInDemo('HR')}
              className="flex w-full items-center justify-between rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-2 text-xs text-blue-900 transition-colors hover:bg-blue-100/70 disabled:opacity-50"
            >
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-blue-600" />
                <div className="text-left">
                  <div className="font-semibold">{DEMO_ACCOUNTS.HR.label}</div>
                  <div className="text-[11px] text-blue-600">
                    {DEMO_ACCOUNTS.HR.description}
                  </div>
                </div>
              </div>
              <span className="rounded bg-blue-200 px-1.5 py-0.5 font-mono text-[10px] uppercase text-blue-800">
                Demo
              </span>
            </button>

            <button
              type="button"
              disabled={isLoading}
              onClick={() => signInDemo('STAFF')}
              className="flex w-full items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-900 transition-colors hover:bg-emerald-100/70 disabled:opacity-50"
            >
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-emerald-600" />
                <div className="text-left">
                  <div className="font-semibold">{DEMO_ACCOUNTS.STAFF.label}</div>
                  <div className="text-[11px] text-emerald-600">
                    {DEMO_ACCOUNTS.STAFF.description}
                  </div>
                </div>
              </div>
              <span className="rounded bg-emerald-200 px-1.5 py-0.5 font-mono text-[10px] uppercase text-emerald-800">
                Demo
              </span>
            </button>
          </div>
          <p className="mt-3 text-[10px] text-amber-600">
            Demo workspace · sample data only. Not connected to live payroll.
          </p>
        </div>
      )}

      {IS_DEV_PERSONA_ENABLED && (
        <div className="mt-6 border-t border-slate-200 pt-5">
        <div className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          One-Click Persona Testing
        </div>
        <div className="space-y-2">
          <button
            onClick={() => simulatePersona('ceo@topclues.in')}
            className="flex w-full items-center justify-between rounded-lg border border-indigo-200 bg-indigo-50/60 px-3 py-2 text-xs text-indigo-900 transition-colors hover:bg-indigo-100/70"
          >
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-indigo-600" />
              <div className="text-left">
                <div className="font-semibold">Super Admin</div>
                <div className="text-[11px] text-indigo-600">ceo@topclues.in</div>
              </div>
            </div>
            <span className="rounded bg-indigo-200 px-1.5 py-0.5 font-mono text-[10px] uppercase text-indigo-800">
              Full Control
            </span>
          </button>

          <button
            onClick={() => simulatePersona('unicorn@topclues.in')}
            className="flex w-full items-center justify-between rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-2 text-xs text-blue-900 transition-colors hover:bg-blue-100/70"
          >
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-blue-600" />
              <div className="text-left">
                <div className="font-semibold">HR Manager</div>
                <div className="text-[11px] text-blue-600">unicorn@topclues.in</div>
              </div>
            </div>
            <span className="rounded bg-blue-200 px-1.5 py-0.5 font-mono text-[10px] uppercase text-blue-800">
              HR Access
            </span>
          </button>

          <button
            onClick={() => simulatePersona('rahul.sharma@topclues.in')}
            className="flex w-full items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs text-emerald-900 transition-colors hover:bg-emerald-100/70"
          >
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-emerald-600" />
              <div className="text-left">
                <div className="font-semibold">Staff Employee</div>
                <div className="text-[11px] text-emerald-600">rahul.sharma@topclues.in</div>
              </div>
            </div>
            <span className="rounded bg-emerald-200 px-1.5 py-0.5 font-mono text-[10px] uppercase text-emerald-800">
              Self Service
            </span>
          </button>

          <button
            onClick={() => simulatePersona('unauthorized.guest@gmail.com')}
            className="flex w-full items-center justify-between rounded-lg border border-red-200 bg-red-50/60 px-3 py-2 text-xs text-red-900 transition-colors hover:bg-red-100/70"
          >
            <div className="flex items-center gap-2">
              <Lock className="h-4 w-4 text-red-600" />
              <div className="text-left">
                <div className="font-semibold">Unauthorized Account</div>
                <div className="text-[11px] text-red-600">unauthorized.guest@gmail.com</div>
              </div>
            </div>
            <span className="rounded bg-red-200 px-1.5 py-0.5 font-mono text-[10px] uppercase text-red-800">
              Deny Test
            </span>
          </button>
        </div>
        </div>
      )}
    </div>
  );
};
