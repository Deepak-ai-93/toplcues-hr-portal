# WhatsApp Status Update — Topclues HR Portal (2026-12-03)

Copy the text inside the block below and send it on WhatsApp.

```text
Topclues HR Portal - Status Update (3 Dec 2026)

DONE
- Domain: hr.topclues.in is connected and live.
- Super Admin role: configured in Supabase and role-based access is working.
- Database: all 9 migrations applied and verified (7 PM next-day EL-only rule, finalized payroll immutability, payroll rate history, leave edit RPC, staff self payroll access).
- Payroll management: HR/Super Admin can manage leaves (LWP, CL, EL), present days, extra break hours, early leave hours, extra hours/overtime, extra pay, holiday days/hours, and outdoor days. Salary recalculates live and there is a "Save & Update" button on the payroll grid.
- Staff records: add/edit staff, salary revision, resignation/rejoin, and bank details are available.

PENDING
- Demo staff: the 6 sample staff records (total Rs 1,33,000) are not added yet. This is the only item pending for the demo.

```

---

## Internal verification notes (do not send to client)

| Item | Status | Evidence |
|---|---|---|
| Domain `hr.topclues.in` | Reported connected | Confirmed by project owner |
| Super Admin role | Done | `user_roles`: `ceo@topclues.in`, `dbagada910@gmail.com` = `SUPER_ADMIN`; `unicorn@topclues.in`, `marketing@topclues.in` = `HR` |
| Migrations | Done | `supabase migration list` shows 9/9 local = remote; `db push --dry-run` = up to date |
| Demo staff | Pending | 0 demo staff rows; `supabase/demo/demo_seed.sql` not yet run (separate demo project required) |
| Live staff directory | 1 active record | `staff`: `TCS-104` Prakash Zinzuvadiya (`zinzuvadiyap50@gmail.com`, Active) |
| Payroll periods / records | Present | `2026-07` period, `Calculated`; 1 payroll record; 1 leave request |

### Why the Staff Directory can look empty

- The demo environment has no staff rows yet, so the demo Staff Directory is empty by design until the seed runs.
- On the live project there is currently **1 active staff** (`TCS-104`). A Super Admin / HR login should see that record. A Staff login only sees its own record (RLS `staff_select`).

### Payroll fields available for HR/Super Admin

`LWP`, `CL`, `EL`, `Late count`, `Extra break hours`, `Early leave hours`, `Extra pay`, `OT/extra hours`, `Holiday working days`, `Outdoor days`, `Holiday hours`, with live additions/deductions/net payout and the sticky **Save & Update** action bar.
