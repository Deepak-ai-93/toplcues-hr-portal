import { ShieldCheck } from 'lucide-react';
import React from 'react';
import { RoleManagementPanel } from '../../components/admin/RoleManagementPanel';

export const RolesPermissionsPage: React.FC = () => {
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-indigo-600" />
            <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Admin &amp; HR Role Management
            </h1>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Grant, update, and revoke HR and Super Admin access. Owner accounts are protected.
          </p>
        </div>
      </div>

      <RoleManagementPanel />
    </div>
  );
};
