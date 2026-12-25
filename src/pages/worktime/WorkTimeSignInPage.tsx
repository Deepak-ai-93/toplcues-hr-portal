/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ArrowLeft, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import React, { useState } from 'react';
import { useAuth } from '../../lib/authContext';

interface WorkTimeSignInPageProps {
  onBack?: () => void;
}

export const WorkTimeSignInPage: React.FC<WorkTimeSignInPageProps> = ({ onBack }) => {
  const { signInWithPassword, signIn, unauthorizedMessage, clearUnauthorizedMessage, isLoading } =
    useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLocalError(null);
    clearUnauthorizedMessage();
    if (!email.trim() || !password) {
      setLocalError('Enter the Topclues WorkTime device email and password.');
      return;
    }
    await signInWithPassword(email, password);
  }

  return (
    <div
      className="min-h-dvh bg-slate-950 text-white flex flex-col items-center justify-center p-5"
      style={{
        paddingTop: 'max(1.25rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom))',
      }}
    >
      <div className="w-full max-w-sm bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-5">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center">
            <ShieldCheck className="w-6 h-6 text-indigo-400" />
          </div>
          <h1 className="text-xl font-bold tracking-tight">Topclues WorkTime</h1>
          <p className="text-xs text-slate-400">
            Sign in with the dedicated office device account to start face-scan attendance.
          </p>
        </div>

        {(localError || unauthorizedMessage) && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">
            {localError || unauthorizedMessage}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3 text-xs">
          <div>
            <label className="block text-slate-300 font-medium mb-1">Device Email</label>
            <input
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="worktime@topclues.in"
              className="w-full px-3 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="block text-slate-300 font-medium mb-1">Password</label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-3 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
            <span>Start Topclues WorkTime</span>
          </button>
        </form>

        <div className="pt-2 border-t border-slate-800 space-y-2">
          <button
            type="button"
            onClick={() => void signIn()}
            className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200"
          >
            Or sign in with Google (HR / CEO)
          </button>
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="w-full py-1.5 text-xs text-slate-400 hover:text-white inline-flex items-center justify-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to HR Portal
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
