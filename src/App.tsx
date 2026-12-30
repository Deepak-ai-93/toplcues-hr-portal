/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { TermsAcceptanceGate } from './components/auth/TermsAcceptanceGate';
import { Navbar } from './components/layout/Navbar';
import { ActiveTab, Sidebar } from './components/layout/Sidebar';
import { PwaStatusBanners } from './components/pwa/PwaStatusBanners';
import { ResignationImportantNoteModal } from './components/staff/ResignationImportantNoteModal';
import { getLatestPublishedTerms, getMyTermsAcceptance, listResignationRequests } from './lib/api';
import { AuthProvider, useAuth } from './lib/authContext';
import { getEffectiveLwd, isPostExitStaff } from './lib/resignationUtils';
import { INITIAL_TERMS_V1 } from './lib/seedData';
import type { ResignationRequest, TermsVersion } from './types';
import { AttendancePage } from './pages/admin/AttendancePage';
import { AuditLogsPage } from './pages/admin/AuditLogsPage';
import { CompanySettingsPage } from './pages/admin/CompanySettingsPage';
import { DashboardPage } from './pages/admin/DashboardPage';
import { EmailHistoryPage } from './pages/admin/EmailHistoryPage';
import { ExcelImportPage } from './pages/admin/ExcelImportPage';
import { ExpenseClaimsPage } from './pages/admin/ExpenseClaimsPage';
import { LeaveCalendarPage } from './pages/admin/LeaveCalendarPage';
import { LeaveRequestsPage } from './pages/admin/LeaveRequestsPage';
import { NotificationsPage } from './pages/admin/NotificationsPage';
import { PayrollEntryPage } from './pages/admin/PayrollEntryPage';
import { PointsManagementPage } from './pages/admin/PointsManagementPage';
import { OutsourcingPage } from './pages/admin/OutsourcingPage';
import { ReportsPage } from './pages/admin/ReportsPage';
import { ResignationRequestsPage } from './pages/admin/ResignationRequestsPage';
import { RolesPermissionsPage } from './pages/admin/RolesPermissionsPage';
import { SalaryRevisionsPage } from './pages/admin/SalaryRevisionsPage';
import { SalarySlipsPage } from './pages/admin/SalarySlipsPage';
import { StaffListPage } from './pages/admin/StaffListPage';
import { StaffLoginStatusPage } from './pages/admin/StaffLoginStatusPage';
import { TermsPage } from './pages/admin/TermsPage';
import { LandingPage } from './pages/LandingPage';
import { StaffAttendancePage } from './pages/staff/StaffAttendancePage';
import { StaffNotificationsPage } from './pages/staff/NotificationsPage';
import { StaffBankDetailsPage } from './pages/staff/StaffBankDetailsPage';
import { StaffDashboardPage } from './pages/staff/StaffDashboardPage';
import { StaffExpenseClaimsPage } from './pages/staff/StaffExpenseClaimsPage';
import { StaffHelpPage } from './pages/staff/StaffHelpPage';
import { StaffLeaveCalendarPage } from './pages/staff/StaffLeaveCalendarPage';
import { StaffLeavePage } from './pages/staff/StaffLeavePage';
import { StaffLiveSalaryPage } from './pages/staff/StaffLiveSalaryPage';
import { StaffPointsPage } from './pages/staff/StaffPointsPage';
import { StaffProfilePage } from './pages/staff/StaffProfilePage';
import { StaffResignationPage } from './pages/staff/StaffResignationPage';
import { StaffSalaryHistoryPage } from './pages/staff/StaffSalaryHistoryPage';
import { StaffTermsPage } from './pages/staff/StaffTermsPage';
import { WorkTimePunchPage } from './pages/worktime/WorkTimePunchPage';
import { WorkTimeSignInPage } from './pages/worktime/WorkTimeSignInPage';

const AppContent: React.FC = () => {
  const { currentUser, role, staffProfile, isLoading } = useAuth();
  const [isWorkTimeMode, setIsWorkTimeMode] = useState<boolean>(() =>
    window.location.pathname.startsWith('/worktime')
  );
  const [currentTab, setCurrentTab] = useState<ActiveTab>('dashboard');
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [activePeriodLabel] = useState<string>(() =>
    new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })
  );
  const [termsCheckLoading, setTermsCheckLoading] = useState<boolean>(false);
  const [pendingTerms, setPendingTerms] = useState<TermsVersion | null>(null);
  const [approvedResignation, setApprovedResignation] = useState<ResignationRequest | null>(null);
  const [showImportantNoteModal, setShowImportantNoteModal] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    if (role !== 'STAFF' || !staffProfile?.id) {
      setApprovedResignation(null);
      setShowImportantNoteModal(false);
      return;
    }
    listResignationRequests(staffProfile.id)
      .then((rows) => {
        if (!cancelled) {
          const approved = rows.find((r) => r.status === 'APPROVED') || null;
          setApprovedResignation(approved);
          if (approved) {
            const ackKey = `resignation_important_note_ack:${approved.id}`;
            let alreadyAcked = false;
            try {
              alreadyAcked = window.sessionStorage.getItem(ackKey) === '1';
            } catch {
              alreadyAcked = false;
            }
            if (!alreadyAcked) {
              setShowImportantNoteModal(true);
            }
          } else {
            setShowImportantNoteModal(false);
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setApprovedResignation(null);
          setShowImportantNoteModal(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [role, staffProfile?.id, staffProfile?.status, staffProfile?.leavingDate]);

  function dismissImportantNote() {
    if (approvedResignation) {
      try {
        window.sessionStorage.setItem(`resignation_important_note_ack:${approvedResignation.id}`, '1');
      } catch {
        // Ignore storage errors in restricted browsing modes.
      }
    }
    setShowImportantNoteModal(false);
  }

  const isPostExit = role === 'STAFF' && isPostExitStaff(staffProfile, approvedResignation);

  useEffect(() => {
    let cancelled = false;

    async function checkStaffTermsAcceptance() {
      if (role !== 'STAFF' || !staffProfile?.id) {
        setPendingTerms(null);
        setTermsCheckLoading(false);
        return;
      }

      setTermsCheckLoading(true);
      try {
        const latestTerms = (await getLatestPublishedTerms()) || INITIAL_TERMS_V1;
        if (cancelled) return;

        if (staffProfile.acceptedTermsVersionId === latestTerms.id) {
          setPendingTerms(null);
          return;
        }

        const acceptance = await getMyTermsAcceptance(staffProfile.id, latestTerms.id).catch(() => null);
        if (cancelled) return;

        if (acceptance) {
          setPendingTerms(null);
        } else {
          setPendingTerms(latestTerms);
        }
      } catch (err) {
        console.warn('Unable to verify Terms & Conditions acceptance:', err);
        if (!cancelled) setPendingTerms(null);
      } finally {
        if (!cancelled) setTermsCheckLoading(false);
      }
    }

    checkStaffTermsAcceptance();
    return () => {
      cancelled = true;
    };
  }, [role, staffProfile?.id, staffProfile?.acceptedTermsVersionId]);

  useEffect(() => {
    const onPopState = () => {
      setIsWorkTimeMode(window.location.pathname.startsWith('/worktime'));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!isSidebarOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsSidebarOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSidebarOpen]);

  if (isLoading) {
    return (
      <div className="min-h-dvh bg-slate-100 dark:bg-slate-950 flex flex-col items-center justify-center p-4">
        <div className="w-10 h-10 border-2 border-slate-300 dark:border-slate-700 border-t-indigo-600 rounded-full animate-spin" />
        <div className="mt-4 text-xs font-semibold text-slate-600 dark:text-slate-400">
          Loading Topclues Solutions Payroll...
        </div>
      </div>
    );
  }

  const openWorkTime = () => {
    window.history.pushState({}, '', '/worktime');
    setIsWorkTimeMode(true);
  };
  const closeWorkTime = () => {
    window.history.pushState({}, '', '/');
    setIsWorkTimeMode(false);
  };

  if (!currentUser || !role) {
    if (isWorkTimeMode) {
      return <WorkTimeSignInPage onBack={closeWorkTime} />;
    }
    return <LandingPage onOpenWorkTime={openWorkTime} />;
  }

  // Dedicated locked device experience for WORKTIME role OR /worktime route
  if (role === 'WORKTIME' || (isWorkTimeMode && (role === 'SUPER_ADMIN' || role === 'HR'))) {
    return (
      <WorkTimePunchPage
        onExitToPortal={role === 'WORKTIME' ? undefined : closeWorkTime}
      />
    );
  }

  if (role === 'STAFF' && termsCheckLoading) {
    return (
      <div className="min-h-dvh bg-slate-100 dark:bg-slate-950 flex flex-col items-center justify-center p-4">
        <div className="w-10 h-10 border-2 border-slate-300 dark:border-slate-700 border-t-indigo-600 rounded-full animate-spin" />
        <div className="mt-4 text-xs font-semibold text-slate-600 dark:text-slate-400">
          Verifying Terms & Conditions...
        </div>
      </div>
    );
  }

  if (role === 'STAFF' && !isPostExit && pendingTerms) {
    return (
      <TermsAcceptanceGate
        terms={pendingTerms}
        isRevision={Boolean(staffProfile?.acceptedTermsVersionId)}
        onAccepted={() => setPendingTerms(null)}
      />
    );
  }

  const isManagement = role === 'SUPER_ADMIN' || role === 'HR';
  const adminOnlyTabs: ActiveTab[] = [
    'email-history',
    'reports',
    'excel-import',
    'audit-logs',
    'settings',
    'roles-permissions',
  ];

  const postExitAllowedTabs: ActiveTab[] = [
    'staff-resignation',
    'staff-salary-history',
    'staff-terms',
  ];

  // Role Protection Guard
  const effectiveTab: ActiveTab = !isManagement
    ? isPostExit
      ? postExitAllowedTabs.includes(currentTab)
        ? currentTab
        : 'staff-resignation'
      : currentTab.startsWith('staff-')
      ? currentTab
      : 'staff-dashboard'
    : currentTab.startsWith('staff-') || (role === 'HR' && adminOnlyTabs.includes(currentTab))
    ? 'dashboard'
    : currentTab;

  function renderPage() {
    switch (effectiveTab) {
      case 'dashboard':
        return <DashboardPage onNavigate={(tab) => setCurrentTab(tab)} />;
      case 'staff':
        return <StaffListPage />;
      case 'staff-login-status':
        return <StaffLoginStatusPage />;
      case 'payroll':
        return <PayrollEntryPage />;
      case 'attendance':
        return <AttendancePage onOpenWorkTime={openWorkTime} />;
      case 'leave-requests':
        return <LeaveRequestsPage />;
      case 'leave-calendar':
        return <LeaveCalendarPage />;
      case 'resignation-requests':
        return <ResignationRequestsPage />;
      case 'salary-revisions':
        return <SalaryRevisionsPage />;
      case 'points-management':
        return <PointsManagementPage />;
      case 'outsourcing':
        return <OutsourcingPage />;
      case 'expense-claims':
        return <ExpenseClaimsPage />;
      case 'notifications':
        return <NotificationsPage />;
      case 'salary-slips':
        return <SalarySlipsPage />;
      case 'email-history':
        return <EmailHistoryPage />;
      case 'reports':
        return <ReportsPage />;
      case 'excel-import':
        return <ExcelImportPage />;
      case 'terms':
        return <TermsPage />;
      case 'audit-logs':
        return <AuditLogsPage />;
      case 'settings':
        return <CompanySettingsPage />;
      case 'roles-permissions':
        return <RolesPermissionsPage />;

      // Staff Portal
      case 'staff-dashboard':
        return <StaffDashboardPage onOpenLiveSalary={() => setCurrentTab('staff-live-salary')} />;
      case 'staff-attendance':
        return <StaffAttendancePage />;
      case 'staff-live-salary':
        return <StaffLiveSalaryPage />;
      case 'staff-leave':
        return <StaffLeavePage />;
      case 'staff-leave-calendar':
        return <StaffLeaveCalendarPage />;
      case 'staff-points':
        return <StaffPointsPage />;
      case 'staff-expense-claims':
        return <StaffExpenseClaimsPage />;
      case 'staff-notifications':
        return <StaffNotificationsPage />;
      case 'staff-resignation':
        return <StaffResignationPage />;
      case 'staff-salary-history':
        return <StaffSalaryHistoryPage />;
      case 'staff-profile':
        return <StaffProfilePage onOpenBankDetails={() => setCurrentTab('staff-bank-details')} />;
      case 'staff-bank-details':
        return <StaffBankDetailsPage />;
      case 'staff-terms':
        return <StaffTermsPage />;
      case 'staff-help':
        return <StaffHelpPage />;

      default:
        return <DashboardPage onNavigate={(tab) => setCurrentTab(tab)} />;
    }
  }

  return (
    <div className="min-h-dvh flex flex-col bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <PwaStatusBanners />
      <Navbar
        activePeriod={activePeriodLabel}
        onToggleSidebar={() => setIsSidebarOpen((open) => !open)}
        onOpenNotifications={
          role !== 'SUPER_ADMIN'
            ? () => setCurrentTab(isManagement ? 'notifications' : 'staff-notifications')
            : undefined
        }
      />
      <div className="flex-1 flex overflow-hidden">
        <Sidebar
          currentTab={effectiveTab}
          isOpen={isSidebarOpen}
          isPostExit={isPostExit}
          onClose={() => setIsSidebarOpen(false)}
          onSelectTab={(tab) => {
            setCurrentTab(tab);
            setIsSidebarOpen(false);
          }}
        />
        <main className="flex-1 min-w-0 overflow-y-auto p-3 sm:p-6 lg:p-8">
          <div className="max-w-7xl mx-auto">{renderPage()}</div>
        </main>
      </div>
      {role === 'STAFF' && approvedResignation && (
        <ResignationImportantNoteModal
          open={showImportantNoteModal}
          lastWorkingDate={getEffectiveLwd(approvedResignation, staffProfile)}
          onClose={dismissImportantNote}
          onOpenExitDocs={
            effectiveTab !== 'staff-resignation'
              ? () => {
                  dismissImportantNote();
                  setCurrentTab('staff-resignation');
                }
              : undefined
          }
        />
      )}
    </div>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}
