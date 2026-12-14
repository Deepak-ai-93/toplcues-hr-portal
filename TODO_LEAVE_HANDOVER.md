# TODO – Leave Handover Task Assignment, Multi-Staff Selection & Reminder Follow-Up

Goal: Enhance the Leave System so that when any staff member applies for leave, they can assign handover tasks to **one or multiple staff members** via a staff dropdown, and ensure the **assigned staff members, HR, and CEO (Super Admin)** receive full handover task details, email alerts, and automated follow-up reminders.

---

## 1. Database Schema & RPCs (`supabase/migrations/`)
- [ ] **Create `public.leave_handovers` table**:
  - Columns:
    - `id text primary key`
    - `leave_request_id text not null references public.leave_requests(id) on delete cascade`
    - `assignee_staff_id text not null references public.staff(id)`
    - `task_summary text not null` (handover task details / instructions)
    - `status text not null default 'ASSIGNED'` (`ASSIGNED` | `ACKNOWLEDGED` | `COMPLETED` | `CANCELLED`)
    - `acknowledged_at timestamptz`
    - `completed_at timestamptz`
    - `reminder_sent_at timestamptz` (tracks follow-up reminder dispatch to prevent duplicates)
    - `created_at timestamptz not null default now()`
    - `updated_at timestamptz not null default now()`
  - Unique constraint on `(leave_request_id, assignee_staff_id)` and index on `(assignee_staff_id, status)`.
- [ ] **Row-Level Security (RLS) Policies**:
  - `SELECT`: Leave applicant, assigned handover staff (`assignee_staff_id = public.my_staff_id()`), `HR`, and `SUPER_ADMIN` can view handover rows.
  - `UPDATE`: Assigned handover staff can update `status` (`ACKNOWLEDGED` / `COMPLETED`) and timestamps; `HR` / `SUPER_ADMIN` have full visibility.
- [ ] **Staff Directory Lookup for Leave Modal**:
  - Ensure `STAFF` users have a safe read-only RPC (e.g. `list_active_colleagues()`) returning only `(id, employee_code, full_name, department, designation)` for active staff (without exposing salary/bank details) so the dropdown works securely under RLS.
- [ ] **Update Leave RPCs (`apply_leave`, `review_leave`, `cancel_leave`)**:
  - Extend `apply_leave` to accept `p_handovers jsonb default '[]'::jsonb` (array of `{ assignee_staff_id, task_summary }`).
  - Insert rows into `public.leave_handovers` inside the same transaction.
  - Trigger `create_notification` + email queue entries for:
    - **Each selected handover staff member** (with leave dates, applicant name, and their assigned handover task).
    - **HR & CEO (Super Admin)** (including the full list of handover assignees and tasks in the notification/email body).
  - On `review_leave` (HR Approve / CEO Final Approve / Reject) and `cancel_leave`:
    - Notify assigned handover staff of status changes (and mark `leave_handovers.status = 'CANCELLED'` if rejected/cancelled).
- [ ] **Add `acknowledge_leave_handover(p_handover_id text, p_status text)` RPC**:
  - Allows the assigned staff member to acknowledge or mark a handover task completed, notifying the applicant/HR/CEO.

---

## 2. Types & Frontend API (`src/types/index.ts`, `src/lib/api.ts`)
- [ ] **Types (`src/types/index.ts`)**:
  - Add `LeaveHandoverStatus = 'ASSIGNED' | 'ACKNOWLEDGED' | 'COMPLETED' | 'CANCELLED'`.
  - Add `LeaveHandover` interface (`id`, `leaveRequestId`, `assigneeStaffId`, `assigneeName?`, `assigneeCode?`, `taskSummary`, `status`, `acknowledgedAt?`, `completedAt?`, `reminderSentAt?`).
  - Extend `LeaveRequest` with optional `handovers?: LeaveHandover[]`.
- [ ] **API Helpers (`src/lib/api.ts`)**:
  - Update `applyLeave(...)` to pass `p_handovers` to the `apply_leave` RPC.
  - Add `listActiveColleagues()` for the staff dropdown.
  - Add `listLeaveHandovers(leaveRequestIds?: string[])` and `listMyAssignedHandovers(staffId: string)`.
  - Add `updateLeaveHandoverStatus(handoverId: string, status: 'ACKNOWLEDGED' | 'COMPLETED')`.

---

## 3. Staff Apply Leave Modal & Staff Portal (`src/components/leave/`, `src/pages/staff/`)
- [ ] **Multi-Staff Handover Selector (`src/components/leave/StaffApplyLeaveModal.tsx`)**:
  - Add a **Handover Tasks & Colleagues** section:
    - Multi-select searchable dropdown of active staff members (excluding the applicant).
    - Selected staff appear as removable chips/cards.
    - Handover task input: allow writing a shared handover task or individual task instructions per selected staff member.
  - Validate that every selected handover staff member has a non-empty task description (and optionally require at least 1 handover assignee for full-day leaves, or allow `"No handover required"` toggle if applicable).
- [ ] **Staff Leave Page & Calendar (`src/pages/staff/StaffLeavePage.tsx`, `src/pages/staff/StaffLeaveCalendarPage.tsx`)**:
  - Show assigned handover staff + task status on the applicant's submitted leave rows.
  - Add a **"Handover Tasks Assigned to Me"** section/tab on `StaffLeavePage.tsx` so colleagues can see leaves handed over to them, view full task instructions, and click **Acknowledge** / **Mark Completed**.

---

## 4. Superadmin (CEO) & HR Visibility (`src/pages/admin/`)
- [ ] **Leave Requests Page (`src/pages/admin/LeaveRequestsPage.tsx`)**:
  - Display handover assignees count/names in the Leave Requests table.
  - Show the complete handover breakdown (staff name, employee code, task instructions, and acknowledgement status) inside the **Review / Details Modal** before HR or CEO approves.
- [ ] **Executive Dashboard (`src/pages/admin/DashboardPage.tsx`)**:
  - Include handover summary (assigned staff + task preview) in the **Leave Requests Queue** cards for quick CEO/HR review.
- [ ] **Team Leave Calendar (`src/pages/admin/LeaveCalendarPage.tsx`)**:
  - Show who is covering/handling handover tasks for each staff member on leave in the day-detail modal.

---

## 5. Email Dispatch & Automated Reminder Follow-Up (`api/send-email.ts`, `supabase/functions/`, `vercel.json`)
- [ ] **Rich Email Templates (`dispatchNotificationEmails` / `send-email`)**:
  - Include full handover task details (applicant, leave dates, handover assignees, and task descriptions) in emails sent to:
    1. Assigned handover staff member(s)
    2. HR
    3. CEO (`SUPER_ADMIN`)
- [ ] **Automated Follow-Up & Reminder Flow**:
  - Create a scheduled reminder job (e.g. Supabase Edge Function or `/api/leave-handover-reminders` triggered via `vercel.json` cron daily in morning IST):
    - **Pre-Leave / Start-Day Reminder**: Find `APPROVED` leaves starting today (or tomorrow) with active `leave_handovers` where `reminder_sent_at IS NULL`, and send a reminder notification + email to each assigned handover staff member (and CC/notify HR & CEO if unacknowledged).
    - **Unacknowledged Follow-Up**: Alert HR/CEO if an approved leave starts soon and a handover task is still `'ASSIGNED'` (not `'ACKNOWLEDGED'`).
    - **Return-to-Work Follow-Up**: Send a wrap-up reminder on the day after leave ends to the returning staff member and handover assignee(s) to confirm task handback (`COMPLETED`).

---

## 6. Testing & Verification
- [ ] Add unit tests for handover payload validation and formatting in `src/lib/leaveRules.test.ts`.
- [ ] Verify RLS policies (staff cannot see other staff's private salary/bank data via `list_active_colleagues()`).
- [ ] Run `npm run lint`, `npm test`, and `npm run build` after implementation.
