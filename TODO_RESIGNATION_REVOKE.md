# TODO — Resignation Revoke (Two-Step HR → CEO Approval)

Goal:
Allow an **approved resignation** (during notice period or post-exit) to be **revoked** through a **proper two-step approval workflow (`HR → CEO`)**, restoring the employee back to full `Active` portal access and preserving full audit history.

---

## Phase 1 — Database Schema, RLS & Two-Step RPCs
- [x] Extend `public.resignation_requests.status` check constraint to allow `'REVOKED'`.
- [x] Add `revoked_at timestamptz`, `revoked_by text`, `revoke_reason text` columns on `public.resignation_requests`.
- [x] Create `public.resignation_revokes` table:
  - `id`, `resignation_id`, `staff_id`, `requested_by_uid`, `requested_by_email`, `requested_by_role`, `initiator` (`SELF` / `ON_BEHALF`), `reason`
  - `status` (`PENDING_HR` / `PENDING_CEO` / `APPROVED` / `REJECTED` / `WITHDRAWN`)
  - `hr_reviewed_by`, `hr_reviewed_at`, `hr_note`
  - `ceo_reviewed_by`, `ceo_reviewed_at`, `ceo_note`
  - `rejected_by`, `rejected_at`, `rejection_stage`, `rejection_note`, `withdrawn_at`, `created_at`, `updated_at`
- [x] Enable RLS on `public.resignation_revokes` (Management + own staff `SELECT`; writes via `SECURITY DEFINER` RPCs only).
- [x] Add RPCs:
  - [x] `request_resignation_revoke(p_resignation_id, p_reason)` — validates resignation is `APPROVED`, prevents duplicate pending revokes, creates `PENDING_HR` request, notifies HR, logs audit entry.
  - [x] `review_resignation_revoke(p_revoke_id, p_decision, p_note)` — HR Step 1 (`PENDING_HR → PENDING_CEO`), CEO Step 2 (`PENDING_CEO → APPROVED`, marks resignation `'REVOKED'`, restores `staff.status = 'Active'`, clears `leaving_date` / `leaving_reason` / `exit_docs_expires_at`, notifies staff & HR, logs audit entry).
  - [x] `withdraw_resignation_revoke(p_revoke_id)` — requester or management cancels a pending revoke request.
- [x] Push migration to Supabase and verify schema & RPCs.

## Phase 2 — Types & API Layer
- [x] Extend `ResignationStatus` with `'REVOKED'` and add `revokedAt`, `revokedBy`, `revokeReason` to `ResignationRequest` in `src/types/index.ts`.
- [x] Add `ResignationRevokeStatus` and `ResignationRevoke` interfaces in `src/types/index.ts`.
- [x] Add `listResignationRevokes`, `requestResignationRevoke`, `reviewResignationRevoke`, `withdrawResignationRevoke` to `src/lib/api.ts`.

## Phase 3 — HR / CEO & Staff Portal UI
- [x] **HR & CEO Portal (`src/pages/admin/ResignationRequestsPage.tsx`):**
  - [x] Add `Revoked` status label, badge style, and filter option.
  - [x] Add **`Revoke Requests`** tab with live pending badge and two-step HR → CEO review modal.
  - [x] Add **`Request Revoke`** action inside approved resignation details modal (HR/CEO can initiate on behalf).
- [x] **Staff Portal (`src/pages/staff/StaffResignationPage.tsx`):**
  - [x] Add `Revoked` status label and badge style in history.
  - [x] Add **`Request Revoke`** button & modal on approved resignations (both during notice period and post-exit).
  - [x] Show active pending revoke timeline (`Submitted → HR Review → CEO Approval`) with **`Withdraw Revoke`** action.

## Phase 4 — Verify & Push
- [x] Run `npm run lint`, `npm test`, and `npm run build`.
- [x] Mark all items complete in `TODO_RESIGNATION_REVOKE.md`.
- [x] Commit and push only revoke-related files to `origin/main`.
