# TODO — Anti-Cheat Mobile PWA Camera & GPS Attendance Punching

> **Plan Reference:** `implementation_plan.md`  
> **Target Date:** 2026-12-11

---

## Phase 1 — Database, Storage & Anti-Cheat RPCs
- [ ] Create `supabase/migrations/20261212100000_attendance_anti_cheat_system.sql`:
  - [ ] Add `office_latitude`, `office_longitude`, `office_geofence_meters` (default `150`), `office_public_ips` (`text[]`), and `allow_flagged_punches` (`boolean`) to `public.company_settings`.
  - [ ] Create `public.staff_devices` (`staff_id` PK, `device_token_hash`, `device_label`, `bound_at`, `last_used_at`) with `is_management()` RLS for viewing/resetting bound phones.
  - [ ] Create `public.attendance_punches` (`id`, `staff_id`, `work_date`, `punch_type` [`IN`, `OUT`, `BREAK_START`, `BREAK_END`], `punched_at`, `selfie_path`, `liveness_score`, `latitude`, `longitude`, `accuracy_meters`, `distance_meters`, `client_ip`, `ip_matched`, `device_matched`, `trust_status` [`VERIFIED`, `FLAGGED`, `SUSPICIOUS`], `flag_reasons`, `late_minutes`, `early_leave_minutes`, `extra_minutes`, `note`).
  - [ ] Lock down `attendance_punches` RLS: Staff `SELECT` own rows only, Management `SELECT` all rows, **no** direct client `INSERT`/`UPDATE`/`DELETE`.
  - [ ] Create private Supabase Storage bucket `attendance-selfies` with scoped upload/read policies.
  - [ ] Implement `punch_attendance(...)` `SECURITY DEFINER` RPC (server IST `now()`, state-machine guard, Haversine distance, 10-min grace late calculation, early/extra minutes, risk scoring).
  - [ ] Implement `get_monthly_attendance_summary(p_month text)` RPC for Payroll sync.

---

## Phase 2 — Server-Side Verification API (`api/`)
- [ ] Create `api/punch.ts` (Vercel Serverless Function + mount in `vite.config.ts` dev middleware):
  - [ ] Verify Supabase JWT (`Authorization: Bearer <token>`).
  - [ ] Extract real client public IP (`x-forwarded-for` / `x-real-ip`).
  - [ ] Validate `staff_devices` binding (1 phone = 1 staff; block or flag `NEW_DEVICE`).
  - [ ] Call `punch_attendance(...)` RPC with server-verified IP and device status.
  - [ ] Send real-time Brevo email alert via `/api/send-email` to HR & CEO when a punch is `FLAGGED` or `SUSPICIOUS`.
- [ ] Create `src/lib/attendanceCalculator.ts` + `src/lib/attendanceCalculator.test.ts` (Haversine distance, 10-min grace, liveness pixel-diff, IP match, risk scoring).

---

## Phase 3 — Mobile Camera, Liveness & GPS Capture (`src/components/attendance/`)
- [ ] Create `src/components/attendance/MobilePunchModal.tsx`:
  - [ ] Live front camera stream (`navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' } })`, no gallery upload).
  - [ ] 2-frame liveness capture (`800ms` apart) + minimum brightness check (rejects covered/black camera & static printed photo).
  - [ ] High-accuracy GPS capture (`enableHighAccuracy: true`) + synthetic `accuracy <= 0` rejection.
  - [ ] Live distance badge (`At Office` vs `Outside Office — Reason Required`).
  - [ ] Compress selfie JPEG (`~70 KB`) and upload to `attendance-selfies`.

---

## Phase 4 — Staff & HR/CEO Pages (`src/pages/`)
- [ ] Create `src/pages/staff/StaffAttendancePage.tsx` and add **Punch In / Break / Punch Out** card to `src/pages/staff/StaffDashboardPage.tsx`.
- [ ] Create `src/pages/admin/AttendancePage.tsx` (HR & CEO Live Attendance Board):
  - [ ] Daily status cards (`Present`, `Late`, `Not Punched In`, `On Leave`, `Flagged / Outside Office`).
  - [ ] Side-by-side **Punch Selfie vs Official Profile Photo** audit modal + Google Maps pin + IP match badge.
  - [ ] **"Sync Month to Draft Payroll"** action (`late_count`, `early_leave_hours`, `extra_hours`, `extra_break_hours`).
- [ ] Update `src/pages/admin/CompanySettingsPage.tsx`: add **"Set Current Location as Office"** and **"Add Current Office Wi-Fi IP"** buttons.
- [ ] Update `src/pages/admin/StaffListPage.tsx`: add **"Reset Bound Device"** button for HR/CEO when a staff member changes phones.
- [ ] Update `src/components/layout/Sidebar.tsx` and `src/App.tsx` with **My Attendance** (Staff) and **Attendance & Punches** (HR/CEO).

---

## Phase 5 — Verification & Deployment
- [ ] Run `npm run lint`, `npm test`, and `npm run build`.
- [ ] Push migration to Supabase and deploy to Vercel.
- [ ] Manually test live Mobile PWA Punch In/Out on Android Chrome & iOS Safari, Office IP match, and Flagged alert emails.
