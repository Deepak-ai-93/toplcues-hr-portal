/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  Award,
  Banknote,
  Bell,
  BookOpen,
  Briefcase,
  Calendar,
  CalendarDays,
  Calculator,
  FileSpreadsheet,
  FileText,
  FileWarning,
  HelpCircle,
  History,
  LayoutDashboard,
  Mail,
  IndianRupee,
  ScanFace,
  ScrollText,
  Settings,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  UserMinus,
  Users,
  X
} from 'lucide-react';
import React from 'react';
import { useAuth } from '../../lib/authContext';

export type ActiveTab =
  | 'dashboard'
  | 'staff'
  | 'staff-login-status'
  | 'payroll'
  | 'attendance'
  | 'salary-slips'
  | 'email-history'
  | 'reports'
  | 'terms'
  | 'audit-logs'
  | 'settings'
  | 'roles-permissions'
  | 'excel-import'
  | 'leave-requests'
  | 'leave-calendar'
  | 'resignation-requests'
  | 'salary-revisions'
  | 'points-management'
  | 'outsourcing'
  | 'expense-claims'
  | 'notifications'
  | 'staff-dashboard'
  | 'staff-attendance'
  | 'staff-live-salary'
  | 'staff-salary-history'
  | 'staff-profile'
  | 'staff-bank-details'
  | 'staff-terms'
  | 'staff-help'
  | 'staff-leave'
  | 'staff-leave-calendar'
  | 'staff-points'
  | 'staff-expense-claims'
  | 'staff-notifications'
  | 'staff-resignation';

interface SidebarProps {
  currentTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  isOpen: boolean;
  onClose: () => void;
  isPostExit?: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({ currentTab, onSelectTab, isOpen, onClose, isPostExit = false }) => {
  const { role } = useAuth();
  const isManagement = role === 'SUPER_ADMIN' || role === 'HR';

  const managementNavItems: { tab: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }>; adminOnly?: boolean; hrOnly?: boolean; isTemp?: boolean }[] = [
    { tab: 'dashboard', label: 'Executive Dashboard', icon: LayoutDashboard },
    { tab: 'staff', label: 'Staff Directory', icon: Users },
    { tab: 'payroll', label: 'Payroll & Attendance', icon: Calculator },
    { tab: 'attendance', label: 'Attendance & Punches', icon: ScanFace },
    { tab: 'leave-requests', label: 'Leave Requests', icon: CalendarDays },
    { tab: 'leave-calendar', label: 'Team Leave Calendar', icon: Calendar },
    { tab: 'resignation-requests', label: 'Resignation Requests', icon: UserMinus },
    { tab: 'salary-revisions', label: 'Salary Revisions', icon: TrendingUp },
    { tab: 'points-management', label: 'Points Management', icon: Award },
    { tab: 'outsourcing', label: 'Outsourcing', icon: Briefcase },
    { tab: 'expense-claims', label: 'Expenses & Incentives', icon: IndianRupee },
    { tab: 'notifications', label: 'Notifications', icon: Bell, hrOnly: true },
    { tab: 'salary-slips', label: 'Salary Slips', icon: FileText },
    { tab: 'email-history', label: 'Email Delivery Queue', icon: Mail, adminOnly: true },
    { tab: 'reports', label: 'Reports & Exports', icon: Banknote, adminOnly: true },
    { tab: 'excel-import', label: 'Excel/CSV Migration', icon: FileSpreadsheet, adminOnly: true },
    { tab: 'terms', label: 'Terms & Conditions', icon: ScrollText },
    { tab: 'audit-logs', label: 'Audit Trail Logs', icon: History, adminOnly: true },
    { tab: 'settings', label: 'Company Settings', icon: Settings },
    { tab: 'roles-permissions', label: 'Role Management', icon: ShieldCheck, adminOnly: true },
  ];

  const staffNavItems: { tab: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { tab: 'staff-dashboard', label: 'My Dashboard', icon: LayoutDashboard },
    { tab: 'staff-attendance', label: 'My Attendance', icon: ScanFace },
    { tab: 'staff-live-salary', label: 'Live Salary Tracker', icon: Calculator },
    { tab: 'staff-leave', label: 'Apply for Leave', icon: CalendarDays },
    { tab: 'staff-leave-calendar', label: 'Leave Calendar', icon: Calendar },
    { tab: 'staff-points', label: 'My Points', icon: Award },
    { tab: 'staff-expense-claims', label: 'Expenses & Incentives', icon: IndianRupee },
    { tab: 'staff-notifications', label: 'Notifications', icon: Bell },
    { tab: 'staff-resignation', label: 'My Resignation', icon: FileWarning },
    { tab: 'staff-salary-history', label: 'My Salary History', icon: History },
    { tab: 'staff-profile', label: 'My Profile', icon: UserCheck },
    { tab: 'staff-bank-details', label: 'Bank Account & Request', icon: Banknote },
    { tab: 'staff-terms', label: 'Terms & Policies', icon: BookOpen },
    { tab: 'staff-help', label: 'Help / Contact TL & HR', icon: HelpCircle },
  ];

  const postExitNavItems: { tab: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { tab: 'staff-resignation', label: 'Exit Docs & Rejoin', icon: FileWarning },
    { tab: 'staff-salary-history', label: 'Salary Slips', icon: History },
    { tab: 'staff-terms', label: 'Terms & Policies', icon: BookOpen },
  ];

  const visibleStaffItems = isPostExit ? postExitNavItems : staffNavItems;

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 top-[calc(4rem+env(safe-area-inset-top))] z-30 bg-slate-900/50 backdrop-blur-xs lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <aside
        className={`fixed top-[calc(4rem+env(safe-area-inset-top))] bottom-0 left-0 z-40 flex w-72 max-w-[85vw] shrink-0 select-none flex-col justify-between overflow-y-auto bg-slate-50 pt-4 pb-[calc(1rem+env(safe-area-inset-bottom))] transition-transform duration-200 ease-out dark:bg-slate-950 border-r border-slate-200 dark:border-slate-800 lg:static lg:z-auto lg:w-64 lg:translate-x-0 lg:py-4 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-3 space-y-6">
          <div className="flex items-center justify-between px-3 lg:hidden">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
              Menu
            </span>
            <button
              onClick={onClose}
              aria-label="Close navigation menu"
              className="p-1 rounded text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div>
          <div className="px-3 mb-2 text-[11px] font-semibold tracking-wider uppercase text-slate-400 dark:text-slate-500">
            {isManagement ? 'Management Console' : isPostExit ? 'Post-Exit Portal' : 'Employee Self-Service'}
          </div>
          <nav className="space-y-1">
            {isManagement
              ? managementNavItems
                  .filter((item) => (!item.adminOnly || role === 'SUPER_ADMIN') && (!item.hrOnly || role === 'HR'))
                  .map((item) => {
                  const Icon = item.icon;
                  const isActive = currentTab === item.tab;
                  const postExitNavItems: { tab: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { tab: 'staff-resignation', label: 'Exit Docs & Rejoin', icon: FileWarning },
    { tab: 'staff-salary-history', label: 'Salary Slips', icon: History },
    { tab: 'staff-terms', label: 'Terms & Policies', icon: BookOpen },
  ];

  const visibleStaffItems = isPostExit ? postExitNavItems : staffNavItems;

  return (
                    <button
                      key={item.tab}
                      onClick={() => onSelectTab(item.tab)}
                      className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left ${
                        isActive
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-semibold'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                      {item.isTemp && (
                        <span className="ml-auto text-[10px] px-1.5 py-0.2 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 font-mono font-semibold">
                          Temp
                        </span>
                      )}
                      {item.adminOnly && (
                        <span className="ml-auto text-[10px] px-1.5 py-0.2 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-mono">
                          Admin
                        </span>
                      )}
                    </button>
                  );
                })
              : visibleStaffItems.map((item) => {
                  const Icon = item.icon;
                  const isActive = currentTab === item.tab;
                  const postExitNavItems: { tab: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { tab: 'staff-resignation', label: 'Exit Docs & Rejoin', icon: FileWarning },
    { tab: 'staff-salary-history', label: 'Salary Slips', icon: History },
    { tab: 'staff-terms', label: 'Terms & Policies', icon: BookOpen },
  ];

  const visibleStaffItems = isPostExit ? postExitNavItems : staffNavItems;

  return (
                    <button
                      key={item.tab}
                      onClick={() => onSelectTab(item.tab)}
                      className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium transition-colors text-left ${
                        isActive
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-semibold'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
          </nav>
        </div>
      </div>

      <div className="px-6 pt-4 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-400 dark:text-slate-600">
        <div>Topclues Solutions Pvt. Ltd.</div>
        <div className="mt-0.5">Version 1.0 · India (₹ INR)</div>
      </div>
      </aside>
    </>
  );
};
