# Topclues HR Portal — Client Update & Testing Guide (2026-12-07)

## WhatsApp Message (Copy & Send)

```text
Hi Team,

Today's updates (07 Dec 2026) on the *Topclues HR & Payroll Portal* are live and pushed. Here is what was completed today and how to test it:

✅ *Completed Today (07 Dec 2026)*
1. *Deepak Account Updated to Staff + Dual-Email Login* — Moved `dbagada910@gmail.com` from Super Admin to the active Staff Directory and reset old leave records for a fresh start. Only this staff account can also log in using personal email `deeepakbagada25@gmail.com` (same Staff profile, leaves, and notifications).
2. *Instant HR & CEO Leave Alerts* — When any staff member applies for leave, both *HR* and *CEO (Super Admin)* immediately receive a real-time notification + live popup toast in the web app.
3. *Updated Leave Rules (CL → LWP, Post-7 PM → EL)* —
   • Normal future dates (e.g. applying on 7 Dec for 9 Dec+) automatically become *LWP* once monthly CL is used.
   • Same-day or post-7 PM next-day leave (e.g. applying on 7 Dec after 7 PM for 8 Dec) always shows & submits as *EL*.
4. *Two-Step Leave Approval (HR → CEO) with Real-Time Status* —
   • *Step 1 (HR):* Approves request → status updates live to *HR Approved (Awaiting CEO)*; staff & CEO are notified immediately.
   • *Step 2 (CEO):* Gives final approval → status updates live to *Final Approved*; staff & HR are notified immediately.
   • Live status appears on both *Staff Dashboard (Recent Leave Status)* and *My Leaves* without refreshing.
5. *PWA Installable App + Install Guides* — Portal can now be installed on Android, iPhone/iPad, and Windows/Mac directly from the browser (no App Store needed). Added *Download Topclues HR App (PWA)* instructions on the *Landing Page*, *Staff Dashboard*, and *Admin Dashboard*, plus auto-update & offline banners.
6. *Background Web Push Setup (Phase 2)* — Added `push_subscriptions` table, custom Service Worker (`src/sw.ts`), *Enable Push* toggle in the Notification Bell, and the `send-push-notification` Edge Function.

⏳ *One-Time Deployment Step (Background Push)*
• Deploy `send-push-notification` Edge Function in Supabase, set `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` secrets, add an `INSERT` Database Webhook on `public.notifications`, and set `VITE_VAPID_PUBLIC_KEY` in Vercel env.

---

🔍 *Quick Test Checklist*
1️⃣ *Staff (`dbagada910@gmail.com` or `deeepakbagada25@gmail.com`)*:
   • Log in → check *Recent Leave Status (Live)* on Dashboard and *My Leaves* (fresh history).
   • Apply for a future date after CL is used → verify it shows *LWP*; test post-7 PM next-day → verify it shows *EL*.
2️⃣ *HR & CEO*:
   • Watch for instant toast + bell notification on leave apply.
   • HR approves Step 1 (*HR Approved (Pending CEO)*) → CEO sees it and clicks *Final Approve (CEO)* → Staff dashboard updates live to *Final Approved*.
3️⃣ *PWA App Install*:
   • Click *Install App* in the top bar (or follow the guide on the Landing Page / Dashboard) to install *Topclues HR* on mobile or desktop.

Please test and share your feedback!
```
