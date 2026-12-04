# Employee Shift Management System — Implementation Plan

**Repository:** `D:\Prakash\hr-topclues`  
**Target Roles:** `SUPER_ADMIN`, `HR` (full management) · `STAFF` (read-only own shift)  
**Stack:** React 19 + TypeScript + Tailwind CSS v4 + Supabase (Postgres, RLS, PL/pgSQL RPCs)

---

## 1. Overview & Goals

Enable **Super Admin** and **HR** to define multiple work shifts (e.g., `09:00–17:00`, `10:00–18:00`, `14:00–22:00`, Night Shift) and assign shifts to individual employees or groups of employees with effective dates and full history tracking.

### Key Capabilities
- **Shift Templates:** Create, edit, and activate/deactivate reusable shift definitions with start/end times, break duration, late grace period, working days, and overnight flag.
- **Per-Employee Shift Assignment:** Assign a shift to any active staff member with an `effective_from` date, automatically closing the previous open-ended assignment (`effective_to = effective_from - 1 day`).
- **Bulk Assignment:** Select multiple employees (e.g., a department or team) and assign a shift in one action.
- **Audit & Notifications:** Log every shift creation/assignment in `audit_logs` and notify the employee via `notifications` when their shift changes.
- **Employee Visibility:** Display each employee's current shift timing and working days on their **My Profile** / **My Dashboard** pages (read-only).

---

## 2. Database Schema & Migrations

**Migration file:** `supabase/migrations/20261204160000_shift_management.sql`

### 2.1 `public.shifts` (Master Shift Templates)
| Column | Type | Notes |
|---|---|---|
| `id` | `text primary key` | `gen_random_uuid()::text` |
| `code` | `text unique not null` | e.g., `DAY-9-5`, `MID-10-6`, `NIGHT` |
| `name` | `text not null` | e.g., `General Day (9 AM – 5 PM)` |
| `start_time` | `time not null` | e.g., `09:00:00` |
| `end_time` | `time not null` | e.g., `17:00:00` |
| `break_minutes` | `integer not null default 60` | Unpaid/scheduled break |
| `grace_minutes` | `integer not null default 15` | Late arrival grace window |
| `working_days` | `text[] not null default '{MON,TUE,WED,THU,FRI,SAT}'` | Allowed weekdays |
| `is_night_shift` | `boolean not null default false` | True when `end_time <= start_time` |
| `is_active` | `boolean not null default true` | Soft-disable unused shifts |
| `created_by` | `text not null` | Actor email |
| `created_at` | `timestamptz not null default now()` | |
| `updated_at` | `timestamptz not null default now()` | |

Seed default shift templates:
- `DAY-9-5`: `09:00` – `17:00` (General 9 to 5)
- `MID-10-6`: `10:00` – `18:00` (Mid Shift 10 to 6)
- `EVE-2-10`: `14:00` – `22:00` (Afternoon/Evening 2 to 10)

### 2.2 `public.staff_shifts` (Employee Shift Assignments & History)
| Column | Type | Notes |
|---|---|---|
| `id` | `text primary key` | `gen_random_uuid()::text` |
| `staff_id` | `text not null references public.staff(id) on delete cascade` | |
| `shift_id` | `text not null references public.shifts(id) on delete restrict` | |
| `effective_from` | `date not null` | Start date of this shift |
| `effective_to` | `date` | `null` = currently active |
| `notes` | `text` | Optional reason/remarks |
| `assigned_by` | `text not null` | Actor email |
| `created_at` | `timestamptz not null default now()` | |

Indexes:
- `(staff_id, effective_from desc)`
- `(staff_id) where effective_to is null`

### 2.3 RLS Policies
- `public.shifts`:
  - `SELECT`: any `authenticated` user.
  - `INSERT / UPDATE / DELETE`: `public.is_management()` (`SUPER_ADMIN` or `HR`).
- `public.staff_shifts`:
  - `SELECT`: `public.is_management()` OR `staff_id = public.my_staff_id()`.
  - `INSERT / UPDATE / DELETE`: `public.is_management()`.

### 2.4 PostgreSQL RPCs
- `assign_staff_shift(p_staff_id text, p_shift_id text, p_effective_from date, p_notes text default null) returns public.staff_shifts`
  - Verifies `public.is_management()`.
  - Validates staff is active and shift exists & is active.
  - Closes any overlapping open assignment (`set effective_to = p_effective_from - 1` where `effective_to is null` and `effective_from < p_effective_from`).
  - Inserts new `staff_shifts` record.
  - Inserts `audit_logs` (`ASSIGN_SHIFT`) and sends `SHIFT_ASSIGNED` notification to the employee.
- `bulk_assign_shift(p_staff_ids text[], p_shift_id text, p_effective_from date, p_notes text default null) returns integer`
  - Loops over `p_staff_ids` and calls `assign_staff_shift`, returning count assigned.

### 2.5 Notifications & Audit Extensions
- Extend `notifications.type` check constraint to include `'SHIFT_ASSIGNED'` and `entity_type` to include `'SHIFT'`.

---

## 3. Types, Utilities & API Layer

### 3.1 `src/types/index.ts`
- `Weekday = 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI' | 'SAT' | 'SUN'`
- `Shift` interface
- `StaffShiftAssignment` interface (with optional joined `shift?: Shift`)
- Add `'SHIFT'` to `AuditLogEntry['entityType']` and `'SHIFT_ASSIGNED'` to `NotificationType`

### 3.2 `src/lib/shiftUtils.ts`
- `formatShiftTime(hhmmss: string): string` (e.g., `09:00:00` → `09:00 AM`)
- `calculateShiftDurationMinutes(startTime: string, endTime: string, breakMinutes: number): number` (handles overnight shifts)
- `resolveActiveShiftForDate(assignments: StaffShiftAssignment[], isoDate: string): StaffShiftAssignment | null`

### 3.3 `src/lib/api.ts`
- `listShifts(activeOnly?: boolean): Promise<Shift[]>`
- `createShift(input): Promise<Shift>`
- `updateShift(id, patch): Promise<Shift>`
- `listStaffShifts(staffId?: string): Promise<StaffShiftAssignment[]>`
- `assignStaffShift(input: { staffId: string; shiftId: string; effectiveFrom: string; notes?: string }): Promise<StaffShiftAssignment>`
- `bulkAssignShift(input: { staffIds: string[]; shiftId: string; effectiveFrom: string; notes?: string }): Promise<number>`

---

## 4. Frontend Components & Pages

### 4.1 Admin / HR Views
- **`src/pages/admin/ShiftManagementPage.tsx`**
  - **Summary Cards:** Total Active Shifts, Staff Assigned, Unassigned Staff.
  - **Tab 1 — Staff Roster:** Searchable/filterable table of active staff with current shift badge, timings, working days, effective date, single-row **Assign / Change Shift** action, and multi-select **Bulk Assign Shift**.
  - **Tab 2 — Shift Templates:** Grid/table of shift definitions with **Create Shift**, **Edit**, and **Activate / Deactivate** actions.
  - **Tab 3 — Assignment History:** Chronological table of all shift changes across staff.
- **`src/components/admin/ShiftFormModal.tsx`**: Create/edit shift template (code, name, start/end time, break mins, grace mins, working days checkboxes, night shift toggle).
- **`src/components/admin/AssignShiftModal.tsx`**: Assign a shift to 1 or N selected staff members with `effectiveFrom` date and optional notes.

### 4.2 Existing Page Integrations
- **`src/pages/admin/StaffListPage.tsx`**: Show current shift pill in the staff table/directory.
- **`src/pages/staff/StaffProfilePage.tsx`**: Show "My Assigned Shift" card (shift name, timings, working days, effective date).
- **`src/components/layout/Sidebar.tsx` & `src/App.tsx`**: Add `Shift Management` (`shifts` tab) to Management Console for `SUPER_ADMIN` and `HR`.

---

## 5. Verification Plan

1. Push `20261204160000_shift_management.sql` via `npx supabase db push --db-url $env:SUPABASE_DB_URL`.
2. Add unit tests in `src/lib/shiftUtils.test.ts` covering day shifts, overnight shifts, break deductions, and active-shift date resolution.
3. Run `npm run lint` (`tsc --noEmit`), `npm test`, and `npm run build`.
4. Verify UI flows on `http://localhost:3000/` as `SUPER_ADMIN`, `HR`, and `STAFF`.
