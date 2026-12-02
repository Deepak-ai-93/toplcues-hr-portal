/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { LoginCard } from '../components/auth/LoginCard';

export const LoginPage: React.FC = () => {
  return (
    <div className="flex min-h-screen flex-col justify-center bg-slate-100 py-12 sm:px-6 lg:px-8">
      <div className="text-center sm:mx-auto sm:w-full sm:max-w-md">
        <img
          src="/brand/topclues-logo-dark.png"
          alt="Topclues Solutions"
          className="mx-auto h-16 w-auto"
        />
        <p className="mt-3 text-sm text-slate-600">
          Payroll &amp; Salary Slip Management System
        </p>
      </div>

      <div className="mt-8 px-4 sm:mx-auto sm:w-full sm:max-w-md sm:px-0">
        <LoginCard />
        <div className="mt-6 text-center text-xs text-slate-500">
          Protected by Supabase Google Authentication &amp; Row Level Security.
        </div>
      </div>
    </div>
  );
};
