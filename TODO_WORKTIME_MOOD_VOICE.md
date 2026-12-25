# TODO — Topclues WorkTime: Live Mood Greeting & Voice Compliments

Goal:
When an employee scans their face on **Topclues WorkTime**, detect their **live expression** (`happy`, `neutral`, `sad`, `surprised`, etc.) purely on-device (never stored in HR reports), show a warm greeting on screen, and **speak a friendly Gujarati / Hinglish / English message out loud** — e.g. *"Aje mast lage chhe!"*, *"Wah, full happy mood!"*, *"Ek mast chai piyo ne!"*.

> **Important Privacy & Culture Rule:**
> - **Never save mood data to the database** — analyze live only to pick a fun greeting.
> - **Never announce negative labels out loud** (never say *"You look sad/angry"* in front of coworkers). Always keep the message warm, funny, or encouraging!

---

## Decisions to Confirm
- [x] **Greeting language:** Switchable live on device — **Gujlish Mix** default (*"Aje mast lage chhe!"*), plus **Gujarati**, **Hindi**, and **English**.
- [x] **Voice method:** **Option B (100% Free & Open-Source)** — Web Speech API (`speechSynthesis`, picks best available `gu-IN` → `hi-IN` → `en-IN` voice) with zero API cost; optional MP3 clips can be added later if iPhone Gujarati pronunciation needs studio voice.
- [x] **Expression sensitivity:** Only positive/warm lines for `happy` / `neutral` / `low-energy` / `surprised` — never speaks negative labels (`sad`, `angry`, `tired`, `ugly`).

---

## Phase 1 — Add Expression Model (Already Available Locally, ₹0/month)
- [x] Copy existing `face_expression_model-weights_manifest.json` (7 KB) and `face_expression_model.bin` (329 KB) from `node_modules/@vladmandic/face-api/model/` into `public/models/`.
  - Auto-cached by the existing `CacheFirst` Workbox route for `/models/` in [src/sw.ts](file:///D:/Prakash/hr-topclues/src/sw.ts).
- [x] Update `ensureFaceModelsLoaded()` in [src/lib/faceRecognition.ts](file:///D:/Prakash/hr-topclues/src/lib/faceRecognition.ts) to lazy-load `faceapi.nets.faceExpressionNet.loadFromUri('/models')`.
- [x] Update `extractFaceDescriptor()` to chain `.withFaceExpressions()` and return the top expression + confidence score (only trust when confidence `>= 0.50`; otherwise default to `neutral`).

---

## Phase 2 — Greeting Engine (`src/lib/worktimeGreetings.ts`)
- [x] Create message library organized by **expression + punch type + time of day**:
  - **`IN` + `happy`:** *"Wah {firstName}! Full happy mood chhe aje!"*, *"Mast smile chhe, aje super day jashe!"*
  - **`IN` + `neutral`:** *"Good morning {firstName}! Aje mast lage chhe!"*, *"Welcome back {firstName}, let's rock today!"*
  - **`IN` + `sad` / low-energy:** *"Hey {firstName}, have a light & easy day — ek mast chai piyo ne!"*, *"Good to see you {firstName}, take it chill aje!"*
  - **`IN` + `surprised`:** *"Hey {firstName}, full energy chhe aje!"*
  - **`BREAK_START`:** *"Chalo {firstName}, mast lunch / chai break enjoy karo!"*
  - **`BREAK_END`:** *"Welcome back {firstName}! Fresh mind thi chalu!"*
  - **`OUT`:** *"Shabash {firstName}! Have a great evening, ghare jaine aaram karo!"*
  - **Special triggers (optional):** On-time punch streak, Monday motivation, Friday fun mood, Birthday greeting (if DOB exists).
- [x] Add **no-repeat shuffle** so the same phrase never plays twice in a row.
- [x] Add unit tests in `src/lib/worktimeGreetings.test.ts`.

---

## Phase 3 — Voice Playback (Android Chrome & iOS Safari Safe)
- [x] Create `src/lib/worktimeVoice.ts`:
  - [x] Unlock audio / `speechSynthesis` on first screen tap (required by **iOS Safari**).
  - [ ] Support **pre-recorded MP3 clips** from `public/audio/greetings/*.mp3` (with `CacheFirst` route in `src/sw.ts` so they play offline too). *(Optional enhancement later)*
  - [x] Support **`window.speechSynthesis` fallback** (`gu-IN` → `hi-IN` → `en-IN` best available voice selection).
  - [x] Respect mute toggle & cancel any previous utterance before speaking the next person in the morning queue.
  - [x] Keep every greeting short (**2–3 seconds max**) so morning queues stay fast!

---

## Phase 4 — WorkTime UI & Settings Integration
- [ ] **Company Settings** ([WorkTimeSettingsPanel.tsx](file:///D:/Prakash/hr-topclues/src/components/attendance/WorkTimeSettingsPanel.tsx)):
  - [ ] Toggle: **Enable Voice & Mood Greetings** (ON / OFF).
  - [ ] Selector: Language (`Gujlish Mix` / `Gujarati` / `English` / `Hindi`).
  - [ ] Volume slider or Quiet/Mute button.
  - [ ] Optional DB migration adding `worktime_voice_enabled`, `worktime_voice_language` to `public.company_settings`.
- [x] **WorkTime Punch Screen** ([WorkTimePunchPage.tsx](file:///D:/Prakash/hr-topclues/src/pages/worktime/WorkTimePunchPage.tsx)):
  - [x] Display the fun compliment right on the confirmation banner (with emoji/badge).
  - [x] Play the voice greeting immediately after successful punch confirmation (never slow down the punch RPC itself!).
  - [x] Add quick **🔊 / 🔇 Mute**, **Language**, and **Test Voice Greeting** controls inside the hidden Device Controls modal.

---

## Phase 5 — Testing on Real Phones
- [ ] Test **Android Chrome (PWA)** — verify natural voice playback, volume, queue overlap (10 rapid punches).
- [ ] Test **iOS Safari (Home Screen PWA)** — verify audio unlock after first tap, MP3 fallback quality for Gujarati phrases, and zero memory issues with `faceExpressionNet`.
- [x] Verify **no expression/mood data is ever sent to Supabase** (privacy check).
- [x] Run `npm test`, `npm run lint`, and `npm run build`.
