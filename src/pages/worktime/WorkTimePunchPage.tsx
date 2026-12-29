/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Topclues WorkTime — Full-screen Face-Scan Attendance PWA
 * Compatible with BOTH Android Chrome (Screen Pinning) & iOS Safari (Guided Access / Home Screen PWA).
 */

import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  Coffee,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  Sun,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  getWorkTimeRoster,
  recordWorkTimePunch,
  uploadAttendanceSelfie,
  verifyWorkTimePinAndPunch,
} from '../../lib/api';
import { formatIstTime } from '../../lib/attendanceCalculator';
import { useAuth } from '../../lib/authContext';
import {
  captureMiniGrayFrame,
  compressSelfieToJpeg,
  computeFrameBrightness,
  computeFrameMotionScore,
  ensureFaceModelsLoaded,
  evaluateFaceGuidance,
  extractFaceDescriptor,
  getClosestFaceDistance,
  matchFaceDescriptor,
  type FaceGuidance,
} from '../../lib/faceRecognition';
import {
  enqueueOfflinePunch,
  listOfflinePunches,
  removeOfflinePunch,
} from '../../lib/worktimeOfflineQueue';
import { pickWorkTimeGreeting, type FaceMood, type GreetingLanguage } from '../../lib/worktimeGreetings';
import {
  getStoredGreetingLanguage,
  getStoredVoiceMuted,
  setStoredGreetingLanguage,
  setStoredVoiceMuted,
  speakWorkTimeGreeting,
  unlockSpeechOnUserTap,
} from '../../lib/worktimeVoice';
import type {
  AttendancePunchType,
  WorkTimeRosterMember,
  WorkTimeSettings,
} from '../../types';

interface WorkTimePunchPageProps {
  onExitToPortal?: () => void;
}

const ACTION_META: Record<
  AttendancePunchType,
  { label: string; short: string; color: string; icon: React.ComponentType<{ className?: string }> }
> = {
  IN: { label: 'Punch IN', short: 'IN', color: 'bg-emerald-600 hover:bg-emerald-500', icon: LogIn },
  BREAK_START: { label: 'Start Break', short: 'BREAK', color: 'bg-amber-600 hover:bg-amber-500', icon: Coffee },
  BREAK_END: { label: 'End Break', short: 'RESUME', color: 'bg-sky-600 hover:bg-sky-500', icon: Coffee },
  OUT: { label: 'Punch OUT', short: 'OUT', color: 'bg-rose-600 hover:bg-rose-500', icon: LogOut },
};

const DEFAULT_WORKTIME_SETTINGS: WorkTimeSettings = {
  companyName: 'Topclues Solutions',
  faceMatchThreshold: 0.48,
  pinFallbackEnabled: true,
  autoResetSeconds: 3,
  worktimeEnabled: true,
};

function playChime(ctxRef: React.MutableRefObject<AudioContext | null>, ok: boolean) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!ctxRef.current) ctxRef.current = new AudioCtx();
    const ctx = ctxRef.current;
    if (ctx.state === 'suspended') void ctx.resume();

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(ok ? 660 : 280, ctx.currentTime);
    if (ok) osc.frequency.setValueAtTime(880, ctx.currentTime + 0.09);
    gain.gain.setValueAtTime(0.18, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
  } catch {
    // Ignore audio errors on restricted devices
  }
}

export const WorkTimePunchPage: React.FC<WorkTimePunchPageProps> = ({ onExitToPortal }) => {
  const { role, signOutUser } = useAuth();
  const isMgmt = role === 'SUPER_ADMIN' || role === 'HR';

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wakeLockRef = useRef<{ release: () => Promise<void> } | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const prevFrameRef = useRef<Uint8Array | null>(null);
  const scanBusyRef = useRef(false);
  const lastFaceSeenAtRef = useRef<number>(0);
  const exitHoldTimerRef = useRef<number | null>(null);

  const [nowClock, setNowClock] = useState<Date>(() => new Date());
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);
  const [offlineCount, setOfflineCount] = useState<number>(0);
  const [modelsReady, setModelsReady] = useState<boolean>(false);
  const [backendLabel, setBackendLabel] = useState<string>('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [lowLightWarning, setLowLightWarning] = useState<boolean>(false);
  const [guidance, setGuidance] = useState<FaceGuidance>({
    status: 'NO_FACE',
    message: 'Stand in front of the camera',
    hint: 'Hold at arm’s length (40–70 cm) to punch automatically',
    distancePercent: 0,
    faceRatio: 0,
  });
  const [roster, setRoster] = useState<WorkTimeRosterMember[]>([]);
  const [settings, setSettings] = useState<WorkTimeSettings>(DEFAULT_WORKTIME_SETTINGS);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [failedAttempts, setFailedAttempts] = useState<number>(0);

  // Active matched employee waiting for punch confirmation (mood stays strictly local on-device!)
  const [matched, setMatched] = useState<{
    member: WorkTimeRosterMember;
    distance: number;
    liveness: number;
    action: AttendancePunchType;
    mood: FaceMood;
  } | null>(null);

  const [voiceMuted, setVoiceMuted] = useState<boolean>(() => getStoredVoiceMuted());
  const [greetingLang, setGreetingLang] = useState<GreetingLanguage>(() => getStoredGreetingLanguage());

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [confirmBanner, setConfirmBanner] = useState<{
    ok: boolean;
    title: string;
    subtitle: string;
    greetingText?: string;
    greetingEmoji?: string;
  } | null>(null);

  // 4-digit PIN fallback modal
  const [pinModalOpen, setPinModalOpen] = useState<boolean>(false);
  const [pinStaffId, setPinStaffId] = useState<string>('');
  const [pinValue, setPinValue] = useState<string>('');
  const [pinAction, setPinAction] = useState<AttendancePunchType>('IN');
  const [pinError, setPinError] = useState<string | null>(null);

  // Exit / sign-out prompt (hidden long-press on title)
  const [exitModalOpen, setExitModalOpen] = useState<boolean>(false);

  const unlockAudio = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
      if (audioCtxRef.current.state === 'suspended') void audioCtxRef.current.resume();
    } catch {
      // ignore
    }
    unlockSpeechOnUserTap();
  }, []);

  const refreshRoster = useCallback(async () => {
    try {
      const data = await getWorkTimeRoster();
      setRoster(data.staff || []);
      if (data.settings) setSettings(data.settings);
      setRosterError(null);
    } catch (err) {
      setRosterError(err instanceof Error ? err.message : 'Unable to load staff roster.');
    }
  }, []);

  const flushOfflineQueue = useCallback(async () => {
    if (!navigator.onLine) return;
    try {
      const queued = await listOfflinePunches();
      setOfflineCount(queued.length);
      for (const item of queued) {
        try {
          let selfiePath: string | undefined;
          if (item.selfieBlob) {
            selfiePath = await uploadAttendanceSelfie(item.staffId, item.selfieBlob, 'punch');
          }
          if (item.method === 'PIN_FALLBACK' && item.pin) {
            await verifyWorkTimePinAndPunch({
              staffId: item.staffId,
              pin: item.pin,
              punchType: item.punchType,
              selfiePath,
              offlineQueuedAt: item.offlineQueuedAt,
              note: item.note,
            });
          } else {
            await recordWorkTimePunch({
              staffId: item.staffId,
              punchType: item.punchType,
              faceMatchScore: item.faceMatchScore,
              livenessScore: item.livenessScore,
              selfiePath,
              offlineQueuedAt: item.offlineQueuedAt,
              note: item.note,
            });
          }
          await removeOfflinePunch(item.id);
        } catch {
          // Stop on transient network failure and retry later
          break;
        }
      }
      const remaining = await listOfflinePunches();
      setOfflineCount(remaining.length);
      if (queued.length > remaining.length) void refreshRoster();
    } catch {
      // IndexedDB unavailable in restricted private browsing
    }
  }, [refreshRoster]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(async () => {
    try {
      setCameraError(null);
      stopCamera();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.muted = true;
        videoRef.current.setAttribute('playsinline', 'true');
        await videoRef.current.play().catch(() => {});
      }
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? `Camera unavailable: ${err.message}. Allow camera permission in browser/app settings.`
          : 'Camera permission is required for face-scan attendance.'
      );
    }
  }, [stopCamera]);

  const requestWakeLock = useCallback(async () => {
    try {
      const nav = navigator as unknown as {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
      };
      if (nav.wakeLock?.request) {
        wakeLockRef.current = await nav.wakeLock.request('screen');
      }
    } catch {
      // Unsupported on older iOS (<16.4) — safe to ignore
    }
  }, []);

  // Clock tick
  useEffect(() => {
    const t = window.setInterval(() => setNowClock(new Date()), 1000);
    return () => window.clearInterval(t);
  }, []);

  // Online/offline listeners + queue sync
  useEffect(() => {
    const onOnline = () => {
      setIsOnline(true);
      void flushOfflineQueue();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    void listOfflinePunches().then((q) => setOfflineCount(q.length)).catch(() => {});
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [flushOfflineQueue]);

  // Boot models, roster, camera, and wake lock; handle iOS Safari visibility/pageshow recovery
  useEffect(() => {
    let mounted = true;
    void ensureFaceModelsLoaded()
      .then((backend) => {
        if (mounted) {
          setBackendLabel(backend);
          setModelsReady(true);
        }
      })
      .catch((err) => {
        if (mounted) {
          setRosterError(
            err instanceof Error ? `Face models failed to load: ${err.message}` : 'Face models failed to load.'
          );
        }
      });

    void refreshRoster();
    void startCamera();
    void requestWakeLock();
    const rosterTimer = window.setInterval(() => void refreshRoster(), 60_000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        const track = streamRef.current?.getVideoTracks()[0];
        if (!track || track.readyState === 'ended') void startCamera();
        void requestWakeLock();
        void flushOfflineQueue();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', onVisibility);

    return () => {
      mounted = false;
      window.clearInterval(rosterTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onVisibility);
      stopCamera();
      void wakeLockRef.current?.release().catch(() => {});
    };
  }, [flushOfflineQueue, refreshRoster, requestWakeLock, startCamera, stopCamera]);

  const clearOverlayCanvas = useCallback(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
  }, []);

  const drawFaceBoxOverlay = useCallback(
    (
      video: HTMLVideoElement,
      box: { x: number; y: number; width: number; height: number } | null,
      status: FaceGuidance['status'] | 'MATCHED',
      label?: string
    ) => {
      const canvas = overlayCanvasRef.current;
      if (!canvas) return;
      const cw = video.clientWidth;
      const ch = video.clientHeight;
      if (cw <= 0 || ch <= 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) {
        canvas.width = Math.round(cw * dpr);
        canvas.height = Math.round(ch * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      if (!box) return;

      const vw = video.videoWidth || cw;
      const vh = video.videoHeight || ch;
      // Match CSS `object-cover` scaling and `-scale-x-100` mirroring
      const scale = Math.max(cw / vw, ch / vh);
      const offsetX = (cw - vw * scale) / 2;
      const offsetY = (ch - vh * scale) / 2;

      const rawX = box.x * scale + offsetX;
      const rawW = box.width * scale;
      const mirroredX = cw - (rawX + rawW);
      const y = box.y * scale + offsetY;
      const h = box.height * scale;

      const colorMap: Record<FaceGuidance['status'] | 'MATCHED', string> = {
        MATCHED: '#34d399',
        READY: '#38bdf8',
        TOO_FAR: '#fbbf24',
        TOO_CLOSE: '#fbbf24',
        OFF_CENTER: '#fbbf24',
        LOW_LIGHT: '#f59e0b',
        OVEREXPOSED: '#f59e0b',
        UNRECOGNIZED: '#fb7185',
        NO_FACE: '#94a3b8',
      };
      const color = colorMap[status] || '#38bdf8';

      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      const corner = Math.max(16, Math.min(28, Math.min(rawW, h) * 0.22));
      const pad = 8;
      const x1 = mirroredX - pad;
      const y1 = y - pad;
      const x2 = mirroredX + rawW + pad;
      const y2 = y + h + pad;

      // Subtle full border
      ctx.globalAlpha = 0.25;
      ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);
      ctx.globalAlpha = 1;

      // Crisp corner brackets
      ctx.beginPath();
      ctx.moveTo(x1, y1 + corner); ctx.lineTo(x1, y1); ctx.lineTo(x1 + corner, y1);
      ctx.moveTo(x2 - corner, y1); ctx.lineTo(x2, y1); ctx.lineTo(x2, y1 + corner);
      ctx.moveTo(x1, y2 - corner); ctx.lineTo(x1, y2); ctx.lineTo(x1 + corner, y2);
      ctx.moveTo(x2 - corner, y2); ctx.lineTo(x2, y2); ctx.lineTo(x2, y2 - corner);
      ctx.stroke();

      if (label) {
        ctx.font = '600 12px ui-sans-serif, system-ui, -apple-system, sans-serif';
        const tw = ctx.measureText(label).width;
        const px = Math.max(8, Math.min(cw - tw - 24, x1 + (x2 - x1 - tw - 16) / 2));
        const py = Math.max(24, y1 - 10);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
        ctx.beginPath();
        ctx.roundRect(px, py - 18, tw + 16, 22, 11);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.fillText(label, px + 8, py - 3);
      }
    },
    []
  );

  // Continuous lightweight auto-face detection loop
  useEffect(() => {
    if (!modelsReady || matched || confirmBanner || pinModalOpen || exitModalOpen) {
      clearOverlayCanvas();
      return;
    }

    const timer = window.setInterval(async () => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || scanBusyRef.current) return;
      const enrolled = roster.filter((r) => r.hasFace && r.descriptors.length > 0);
      if (enrolled.length === 0) {
        clearOverlayCanvas();
        return;
      }

      scanBusyRef.current = true;
      try {
        const currentGray = captureMiniGrayFrame(video);
        const motionScore = computeFrameMotionScore(prevFrameRef.current, currentGray);
        prevFrameRef.current = currentGray;

        const extraction = await extractFaceDescriptor(video, 320, 0.45);
        if (!extraction) {
          const brightness = computeFrameBrightness(video);
          const nextGuidance = evaluateFaceGuidance({
            box: null,
            frameWidth: video.videoWidth || 640,
            frameHeight: video.videoHeight || 480,
            brightness,
          });
          setGuidance(nextGuidance);
          setLowLightWarning(nextGuidance.status === 'LOW_LIGHT' || nextGuidance.status === 'OVEREXPOSED');
          drawFaceBoxOverlay(video, null, 'NO_FACE');
          if (lastFaceSeenAtRef.current && Date.now() - lastFaceSeenAtRef.current > 8000) {
            setFailedAttempts(0);
            lastFaceSeenAtRef.current = 0;
          }
          return;
        }

        lastFaceSeenAtRef.current = Date.now();
        const threshold = settings.faceMatchThreshold || 0.48;
        const baseGuidance = evaluateFaceGuidance({
          box: extraction.box,
          frameWidth: video.videoWidth || 640,
          frameHeight: video.videoHeight || 480,
          brightness: extraction.brightness,
          threshold,
        });
        setLowLightWarning(baseGuidance.status === 'LOW_LIGHT' || baseGuidance.status === 'OVEREXPOSED');

        // Give distance/centering/lighting feedback first instead of penalizing bad-distance scans
        if (baseGuidance.status !== 'READY') {
          setGuidance(baseGuidance);
          drawFaceBoxOverlay(video, extraction.box, baseGuidance.status, baseGuidance.message);
          return;
        }

        const match = matchFaceDescriptor(extraction.descriptor, enrolled, threshold);
        if (!match) {
          const closest = getClosestFaceDistance(extraction.descriptor, enrolled);
          const missGuidance = evaluateFaceGuidance({
            box: extraction.box,
            frameWidth: video.videoWidth || 640,
            frameHeight: video.videoHeight || 480,
            brightness: extraction.brightness,
            unrecognizedDistance: closest,
            threshold,
          });
          setGuidance(missGuidance);
          drawFaceBoxOverlay(video, extraction.box, 'UNRECOGNIZED', 'Not recognized');
          setFailedAttempts((n) => Math.min(n + 1, 5));
          return;
        }

        drawFaceBoxOverlay(video, extraction.box, 'MATCHED', match.member.fullName);
        setGuidance({
          status: 'READY',
          message: `Matched — ${match.member.fullName}`,
          hint: `Confidence distance: ${match.distance.toFixed(2)}`,
          distancePercent: baseGuidance.distancePercent,
          faceRatio: baseGuidance.faceRatio,
        });
        setFailedAttempts(0);
        playChime(audioCtxRef, true);
        setMatched({
          member: match.member,
          distance: match.distance,
          liveness: motionScore > 0 ? motionScore : 0.15,
          action: match.member.suggestedNextPunch,
          mood: extraction.expression,
        });
      } catch {
        // Ignore single-frame errors
      } finally {
        scanBusyRef.current = false;
      }
    }, 650);

    return () => window.clearInterval(timer);
  }, [
    clearOverlayCanvas,
    confirmBanner,
    drawFaceBoxOverlay,
    exitModalOpen,
    matched,
    modelsReady,
    pinModalOpen,
    roster,
    settings.faceMatchThreshold,
  ]);

  async function handleConfirmPunch(overrideAction?: AttendancePunchType) {
    if (!matched || submitting) return;
    unlockAudio();
    const action = overrideAction || matched.action;
    const member = matched.member;
    setSubmitting(true);

    const video = videoRef.current;
    const selfieBlob = video ? await compressSelfieToJpeg(video, 480, 0.65) : null;
    const nowIso = new Date().toISOString();

    try {
      if (!navigator.onLine) throw new Error('OFFLINE');

      let selfiePath: string | undefined;
      if (selfieBlob) {
        selfiePath = await uploadAttendanceSelfie(member.staffId, selfieBlob, 'punch');
      }

      const result = await recordWorkTimePunch({
        staffId: member.staffId,
        punchType: action,
        faceMatchScore: matched.distance,
        livenessScore: matched.liveness,
        selfiePath,
      });

      const greeting = pickWorkTimeGreeting({
        fullName: member.fullName,
        punchType: action,
        mood: matched.mood,
        language: greetingLang,
      });
      if (voiceMuted) {
        playChime(audioCtxRef, true);
      } else {
        speakWorkTimeGreeting(greeting, false);
      }
      setMatched(null);
      setConfirmBanner({
        ok: true,
        title: `${member.fullName} — ${ACTION_META[action].label}`,
        subtitle: `Recorded at ${formatIstTime(result.punch.punchedAt)} (${result.punch.trustStatus})`,
        greetingText: greeting.text,
        greetingEmoji: greeting.emoji,
      });
      void refreshRoster();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (!navigator.onLine || msg === 'OFFLINE' || msg.toLowerCase().includes('fetch')) {
        await enqueueOfflinePunch({
          id: `${member.staffId}-${Date.now()}`,
          staffId: member.staffId,
          punchType: action,
          method: 'FACE',
          faceMatchScore: matched.distance,
          livenessScore: matched.liveness,
          selfieBlob,
          offlineQueuedAt: nowIso,
        }).catch(() => {});
        const remaining = await listOfflinePunches().catch(() => []);
        setOfflineCount(remaining.length);
        setMatched(null);
        setConfirmBanner({
          ok: true,
          title: `${member.fullName} — Saved Offline`,
          subtitle: `${ACTION_META[action].label} queued locally and will sync automatically when Wi-Fi returns.`,
        });
      } else {
        playChime(audioCtxRef, false);
        setMatched(null);
        setConfirmBanner({
          ok: false,
          title: 'Punch Not Recorded',
          subtitle: msg || 'Please try again.',
        });
      }
    } finally {
      setSubmitting(false);
      const resetMs = Math.max(2, settings.autoResetSeconds || 3) * 1000;
      window.setTimeout(() => setConfirmBanner(null), resetMs);
    }
  }

  async function handlePinSubmit(e: React.FormEvent) {
    e.preventDefault();
    unlockAudio();
    setPinError(null);
    if (!pinStaffId || !/^\d{4}$/.test(pinValue)) {
      setPinError('Select your name and enter your 4-digit PIN.');
      return;
    }
    setSubmitting(true);
    try {
      const video = videoRef.current;
      const selfieBlob = video ? await compressSelfieToJpeg(video, 480, 0.65) : null;
      let selfiePath: string | undefined;
      if (selfieBlob && navigator.onLine) {
        selfiePath = await uploadAttendanceSelfie(pinStaffId, selfieBlob, 'punch');
      }
      const result = await verifyWorkTimePinAndPunch({
        staffId: pinStaffId,
        pin: pinValue,
        punchType: pinAction,
        selfiePath,
      });
      const greeting = pickWorkTimeGreeting({
        fullName: result.staffName,
        punchType: pinAction,
        mood: 'neutral',
        language: greetingLang,
      });
      if (voiceMuted) {
        playChime(audioCtxRef, true);
      } else {
        speakWorkTimeGreeting(greeting, false);
      }
      setPinModalOpen(false);
      setPinValue('');
      setConfirmBanner({
        ok: true,
        title: `${result.staffName} — ${ACTION_META[pinAction].label} (PIN)`,
        subtitle: `Recorded at ${formatIstTime(result.punch.punchedAt)} · Flagged for HR review`,
        greetingText: greeting.text,
        greetingEmoji: greeting.emoji,
      });
      void refreshRoster();
      window.setTimeout(() => setConfirmBanner(null), 3500);
    } catch (err) {
      playChime(audioCtxRef, false);
      setPinError(err instanceof Error ? err.message : 'PIN verification failed.');
    } finally {
      setSubmitting(false);
    }
  }

  const enrolledCount = roster.filter((r) => r.hasFace).length;
  const istTimeStr = nowClock.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
  const istDateStr = nowClock.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

  const frameCornerColor = !modelsReady
    ? 'border-indigo-400/90'
    : enrolledCount === 0
    ? 'border-amber-400/90'
    : guidance.status === 'UNRECOGNIZED'
    ? 'border-rose-400/90'
    : guidance.status === 'TOO_FAR' ||
      guidance.status === 'TOO_CLOSE' ||
      guidance.status === 'OFF_CENTER' ||
      guidance.status === 'LOW_LIGHT' ||
      guidance.status === 'OVEREXPOSED'
    ? 'border-amber-400/90'
    : guidance.status === 'READY'
    ? 'border-sky-400/90'
    : 'border-emerald-400/90';

  const statusPillStyle =
    guidance.status === 'UNRECOGNIZED'
      ? 'bg-rose-600/85 border-rose-300/40 text-white'
      : guidance.status === 'TOO_FAR' ||
        guidance.status === 'TOO_CLOSE' ||
        guidance.status === 'OFF_CENTER' ||
        guidance.status === 'LOW_LIGHT' ||
        guidance.status === 'OVEREXPOSED'
      ? 'bg-amber-600/85 border-amber-300/40 text-white'
      : guidance.status === 'READY'
      ? 'bg-sky-600/85 border-sky-300/40 text-white'
      : 'bg-slate-950/75 border-white/15 text-white';

  return (
    <div
      onClick={unlockAudio}
      className="fixed inset-0 h-dvh w-screen overflow-hidden bg-black text-white select-none"
    >
      {/* Full-screen edge-to-edge live camera */}
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className="absolute inset-0 h-full w-full object-cover -scale-x-100"
      />
      {/* Live mirrored face tracking bounding box */}
      <canvas
        ref={overlayCanvasRef}
        className="pointer-events-none absolute inset-0 h-full w-full"
      />

      {/* Overlaid UI chrome */}
      <div
        className="relative z-10 h-full w-full flex flex-col"
        style={{
          paddingTop: 'env(safe-area-inset-top)',
          paddingBottom: 'env(safe-area-inset-bottom)',
          paddingLeft: 'env(safe-area-inset-left)',
          paddingRight: 'env(safe-area-inset-right)',
        }}
      >
        {/* Top Status Bar */}
        <div className="px-4 py-3 bg-slate-950/55 backdrop-blur-md border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div
            onPointerDown={() => {
              exitHoldTimerRef.current = window.setTimeout(() => setExitModalOpen(true), 1200);
            }}
            onPointerUp={() => {
              if (exitHoldTimerRef.current) window.clearTimeout(exitHoldTimerRef.current);
            }}
            onPointerLeave={() => {
              if (exitHoldTimerRef.current) window.clearTimeout(exitHoldTimerRef.current);
            }}
            className="cursor-pointer"
            title="Hold to open device controls"
          >
            <div className="text-sm font-bold tracking-tight flex items-center gap-2">
              <span>Topclues WorkTime</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-600/35 text-indigo-200 border border-indigo-400/40">
                {enrolledCount}/{roster.length} enrolled
              </span>
            </div>
            <div className="text-[10px] text-slate-300/90">
              {settings.companyName} · {backendLabel ? `AI: ${backendLabel}` : 'Loading AI...'}
            </div>
          </div>

          <div className="flex items-center gap-2 text-right">
            <div className="hidden sm:block">
              <div className="text-sm font-mono font-bold tabular-nums leading-none">{istTimeStr}</div>
              <div className="text-[10px] text-slate-300/90 mt-0.5">{istDateStr}</div>
            </div>
            <div
              className={`px-2 py-1 rounded-lg text-[10px] font-semibold flex items-center gap-1 ${
                isOnline ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/25' : 'bg-amber-500/25 text-amber-200 border border-amber-400/30'
              }`}
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              <span>{offlineCount > 0 ? `${offlineCount} queued` : isOnline ? 'Online' : 'Offline'}</span>
            </div>
            {isMgmt && onExitToPortal && (
              <button
                type="button"
                onClick={onExitToPortal}
                className="px-2.5 py-1 rounded-lg bg-slate-900/75 hover:bg-slate-800 border border-white/15 text-[11px] font-medium flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Portal
              </button>
            )}
          </div>
        </div>

        {/* Full-Screen Face Detection Frame */}
        <div className="relative flex-1 min-h-0">
          {!cameraError && !matched && !confirmBanner && (
            <div className="pointer-events-none absolute inset-3 sm:inset-5 flex flex-col justify-between">
              <div className="absolute inset-0 rounded-2xl border border-white/15">
                <span className={`absolute -top-0.5 -left-0.5 w-10 h-10 sm:w-14 sm:h-14 border-t-4 border-l-4 rounded-tl-2xl ${frameCornerColor}`} />
                <span className={`absolute -top-0.5 -right-0.5 w-10 h-10 sm:w-14 sm:h-14 border-t-4 border-r-4 rounded-tr-2xl ${frameCornerColor}`} />
                <span className={`absolute -bottom-0.5 -left-0.5 w-10 h-10 sm:w-14 sm:h-14 border-b-4 border-l-4 rounded-bl-2xl ${frameCornerColor}`} />
                <span className={`absolute -bottom-0.5 -right-0.5 w-10 h-10 sm:w-14 sm:h-14 border-b-4 border-r-4 rounded-br-2xl ${frameCornerColor}`} />
              </div>

              {/* Mobile Clock Overlay */}
              <div className="relative z-10 p-2 sm:p-0">
                <div className="sm:hidden inline-block px-3 py-1.5 rounded-xl bg-slate-950/65 backdrop-blur-md border border-white/15">
                  <div className="text-base font-mono font-bold tabular-nums leading-none flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-indigo-400" />
                    {istTimeStr}
                  </div>
                  <div className="text-[10px] text-slate-300 mt-0.5">{istDateStr}</div>
                </div>
              </div>

              {/* Kiosk distance meter & real-time guidance pill anchored at bottom */}
              <div className="relative z-10 pb-3 px-2 flex flex-col items-center gap-2 text-center">
                {modelsReady && enrolledCount > 0 && guidance.distancePercent > 0 && (
                  <div className="w-full max-w-[260px] px-3 py-1.5 rounded-xl bg-slate-950/70 backdrop-blur-md border border-white/15">
                    <div className="flex items-center justify-between text-[9px] uppercase tracking-wider text-slate-300 mb-1">
                      <span>Far</span>
                      <span className="text-emerald-300 font-semibold">Ideal Distance</span>
                      <span>Close</span>
                    </div>
                    <div className="relative h-2 rounded-full bg-white/15 overflow-hidden">
                      <div
                        className="absolute inset-y-0 bg-emerald-400/35"
                        style={{ left: '19%', width: '66%' }}
                      />
                      <div
                        className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full border-2 border-slate-950 shadow transition-all duration-150 ${
                          guidance.status === 'TOO_FAR' || guidance.status === 'TOO_CLOSE'
                            ? 'bg-amber-400'
                            : 'bg-emerald-400'
                        }`}
                        style={{ left: `${guidance.distancePercent}%` }}
                      />
                    </div>
                  </div>
                )}

                <div
                  className={`px-4 py-1.5 rounded-full backdrop-blur-md border text-xs font-semibold flex items-center gap-2 transition-colors ${
                    !modelsReady || enrolledCount === 0
                      ? 'bg-slate-950/75 border-white/15 text-white'
                      : statusPillStyle
                  }`}
                >
                  {!modelsReady ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-400" />
                      <span>Loading face recognition models...</span>
                    </>
                  ) : enrolledCount === 0 ? (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                      <span>No faces enrolled yet — enroll staff in HR Portal</span>
                    </>
                  ) : lowLightWarning ? (
                    <>
                      <Sun className="w-3.5 h-3.5" />
                      <span>{guidance.message}</span>
                    </>
                  ) : guidance.status === 'UNRECOGNIZED' ? (
                    <>
                      <AlertTriangle className="w-3.5 h-3.5" />
                      <span>{guidance.message}</span>
                    </>
                  ) : (
                    <>
                      <Camera className="w-3.5 h-3.5" />
                      <span>{guidance.message}</span>
                    </>
                  )}
                </div>

                {modelsReady && enrolledCount > 0 && guidance.hint && (
                  <div className="px-3 py-0.5 rounded-full bg-slate-950/65 text-[10px] text-slate-200 border border-white/10">
                    {guidance.hint}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Camera Error */}
          {cameraError && (
            <div className="absolute inset-0 bg-slate-950/95 flex flex-col items-center justify-center p-6 text-center space-y-4">
              <Camera className="w-12 h-12 text-rose-400" />
              <p className="text-sm text-slate-200 max-w-sm">{cameraError}</p>
              <button
                type="button"
                onClick={() => void startCamera()}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold flex items-center gap-1.5"
              >
                <RefreshCw className="w-4 h-4" />
                Retry Camera
              </button>
            </div>
          )}

          {/* Confirmation Banner */}
          {confirmBanner && (
            <div
              className={`absolute inset-0 flex flex-col items-center justify-center p-6 text-center ${
                confirmBanner.ok ? 'bg-emerald-950/92' : 'bg-rose-950/92'
              }`}
            >
              {confirmBanner.ok ? (
                <CheckCircle2 className="w-16 h-16 text-emerald-400 mb-3" />
              ) : (
                <AlertTriangle className="w-16 h-16 text-rose-400 mb-3" />
              )}
              <div className="text-2xl font-bold">{confirmBanner.title}</div>
              <div className="text-sm text-white/80 mt-1 max-w-md">{confirmBanner.subtitle}</div>
              {confirmBanner.greetingText && (
                <div className="mt-4 px-5 py-2.5 rounded-2xl bg-white/15 border border-white/25 text-base sm:text-lg font-semibold text-white max-w-md">
                  <span className="mr-2">{confirmBanner.greetingEmoji}</span>
                  {confirmBanner.greetingText}
                </div>
              )}
            </div>
          )}

          {/* Matched Employee Action Card */}
          {matched && !confirmBanner && (
            <div className="absolute inset-0 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-5 shadow-2xl space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-xs text-emerald-400 font-semibold">Face Matched</div>
                    <div className="text-xl font-bold">{matched.member.fullName}</div>
                    <div className="text-xs text-slate-400 font-mono">
                      {matched.member.employeeCode} · {matched.member.department}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMatched(null)}
                    className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {matched.member.lastPunchTypeToday && (
                  <div className="text-[11px] text-slate-300 bg-slate-800/80 px-3 py-1.5 rounded-lg">
                    Last today: <strong>{matched.member.lastPunchTypeToday}</strong> at{' '}
                    {formatIstTime(matched.member.lastPunchAtToday)}
                  </div>
                )}

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleConfirmPunch(matched.action)}
                  className={`w-full py-3.5 rounded-xl font-bold text-base text-white shadow-lg flex items-center justify-center gap-2 disabled:opacity-50 ${ACTION_META[matched.action].color}`}
                >
                  {submitting ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    (() => {
                      const Icon = ACTION_META[matched.action].icon;
                      return <Icon className="w-5 h-5" />;
                    })()
                  )}
                  <span>{ACTION_META[matched.action].label}</span>
                </button>

                <div className="grid grid-cols-4 gap-2">
                  {(['IN', 'BREAK_START', 'BREAK_END', 'OUT'] as AttendancePunchType[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleConfirmPunch(t)}
                      className={`py-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                        t === matched.action
                          ? 'bg-white text-slate-900 border-white'
                          : 'bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700'
                      }`}
                    >
                      {ACTION_META[t].short}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Bar: Roster Error + PIN Fallback */}
        <div className="px-4 py-3 bg-slate-950/60 backdrop-blur-md border-t border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div className="text-[11px] text-slate-200/90 truncate">
            {rosterError ? (
              <span className="text-rose-300">{rosterError}</span>
            ) : failedAttempts >= 2 ? (
              <span className="text-amber-300">Face not recognized — try PIN fallback →</span>
            ) : (
              <span>Hold top-left title to lock/exit device</span>
            )}
          </div>

          {settings.pinFallbackEnabled && (
            <button
              type="button"
              onClick={() => {
                setPinError(null);
                setPinValue('');
                if (!pinStaffId && roster.length > 0) setPinStaffId(roster[0].staffId);
                setPinModalOpen(true);
              }}
              className="px-3 py-1.5 rounded-xl bg-slate-900/75 hover:bg-slate-800 border border-white/15 text-xs font-semibold flex items-center gap-1.5 shrink-0"
            >
              <KeyRound className="w-3.5 h-3.5 text-amber-400" />
              Use 4-Digit PIN
            </button>
          )}
        </div>
      </div>

      {/* 4-Digit PIN Fallback Modal */}
      {pinModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-amber-400" />
                PIN Fallback Punch (Reviewed by HR)
              </h2>
              <button
                type="button"
                onClick={() => setPinModalOpen(false)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handlePinSubmit} className="space-y-3 text-xs">
              {pinError && (
                <div className="p-2.5 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-200">
                  {pinError}
                </div>
              )}
              <div>
                <label className="block text-slate-300 mb-1">Employee</label>
                <select
                  value={pinStaffId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setPinStaffId(id);
                    const m = roster.find((r) => r.staffId === id);
                    if (m) setPinAction(m.suggestedNextPunch);
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white"
                >
                  {roster.map((r) => (
                    <option key={r.staffId} value={r.staffId}>
                      {r.fullName} ({r.employeeCode}){r.hasPin ? '' : ' — No PIN'}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-300 mb-1">4-Digit PIN</label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={pinValue}
                    onChange={(e) => setPinValue(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="••••"
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white font-mono tracking-widest text-center text-base"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">Action</label>
                  <select
                    value={pinAction}
                    onChange={(e) => setPinAction(e.target.value as AttendancePunchType)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-white"
                  >
                    <option value="IN">Punch IN</option>
                    <option value="BREAK_START">Start Break</option>
                    <option value="BREAK_END">End Break</option>
                    <option value="OUT">Punch OUT</option>
                  </select>
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 font-semibold text-sm text-white disabled:opacity-50"
              >
                {submitting ? 'Verifying...' : 'Verify PIN & Punch (With Selfie)'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Hidden Device Controls Modal */}
      {exitModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 flex items-center justify-center p-4">
          <div className="w-full max-w-xs bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold">WorkTime Device Controls</h3>
            <div className="p-3 rounded-xl bg-slate-800/80 border border-slate-700 space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  const next = !voiceMuted;
                  setVoiceMuted(next);
                  setStoredVoiceMuted(next);
                }}
                className="w-full flex items-center justify-between text-left font-medium"
              >
                <span className="flex items-center gap-2">
                  {voiceMuted ? (
                    <VolumeX className="w-4 h-4 text-slate-400" />
                  ) : (
                    <Volume2 className="w-4 h-4 text-emerald-400" />
                  )}
                  Voice Greetings
                </span>
                <span className={voiceMuted ? 'text-slate-400' : 'text-emerald-400 font-semibold'}>
                  {voiceMuted ? 'OFF' : 'ON'}
                </span>
              </button>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Language</span>
                <select
                  value={greetingLang}
                  onChange={(e) => {
                    const next = e.target.value as GreetingLanguage;
                    setGreetingLang(next);
                    setStoredGreetingLanguage(next);
                  }}
                  className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-white text-[11px]"
                >
                  <option value="gujlish">Gujlish (Aje mast...)</option>
                  <option value="gujarati">ગુજરાતી</option>
                  <option value="hindi">हिन्दी</option>
                  <option value="english">English</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => {
                  unlockAudio();
                  const sample = pickWorkTimeGreeting({
                    fullName: 'Team',
                    punchType: 'IN',
                    mood: 'neutral',
                    language: greetingLang,
                  });
                  speakWorkTimeGreeting(sample, false);
                }}
                className="w-full py-1.5 rounded-lg bg-indigo-600/20 text-indigo-300 border border-indigo-500/30 font-medium"
              >
                Test Voice Greeting
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setExitModalOpen(false);
                void startCamera();
                void refreshRoster();
              }}
              className="w-full py-2 rounded-xl bg-slate-800 hover:bg-slate-700 font-medium"
            >
              Restart Camera &amp; Refresh Roster
            </button>
            {isMgmt && onExitToPortal && (
              <button
                type="button"
                onClick={() => {
                  setExitModalOpen(false);
                  onExitToPortal();
                }}
                className="w-full py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 font-semibold"
              >
                Back to HR Portal
              </button>
            )}
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="w-full py-2 rounded-xl bg-rose-600 hover:bg-rose-500 font-semibold"
            >
              Sign Out Device Account
            </button>
            <button
              type="button"
              onClick={() => setExitModalOpen(false)}
              className="w-full py-1.5 text-slate-400 hover:text-white"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
