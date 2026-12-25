/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * In-browser face detection, 128-d embedding extraction, liveness check,
 * and selfie compression tuned for BOTH Android Chrome & iOS Safari PWAs.
 */

import * as faceapi from '@vladmandic/face-api';
import type { WorkTimeRosterMember } from '../types';
import type { FaceMood } from './worktimeGreetings';

const MODEL_URL = '/models';
let loadPromise: Promise<void> | null = null;
let loadedBackend: string | null = null;

export interface FaceExtractionResult {
  descriptor: number[];
  box: { x: number; y: number; width: number; height: number };
  landmarks: Array<{ x: number; y: number }>;
  brightness: number; // 0..255 average frame luminance
  score: number;
  expression: FaceMood;
  expressionScore: number;
}

export interface FaceMatchResult {
  member: WorkTimeRosterMember;
  distance: number;
  runnerUpDistance: number;
}

export async function ensureFaceModelsLoaded(): Promise<string> {
  if (loadPromise) {
    await loadPromise;
    return loadedBackend || 'webgl';
  }

  loadPromise = (async () => {
    const tf = (faceapi as unknown as { tf?: { setBackend?: (b: string) => Promise<boolean>; ready?: () => Promise<void>; getBackend?: () => string } }).tf;
    if (tf?.setBackend && tf?.ready) {
      // WebGL first for speed on Android Chrome & modern iOS Safari; graceful CPU fallback if WebGL context drops on iOS.
      for (const backend of ['webgl', 'cpu']) {
        try {
          await tf.setBackend(backend);
          await tf.ready();
          loadedBackend = tf.getBackend?.() || backend;
          break;
        } catch {
          // Try next backend
        }
      }
    }

    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
      faceapi.nets.faceLandmark68Net.loadFromUri(MODEL_URL),
      faceapi.nets.faceRecognitionNet.loadFromUri(MODEL_URL),
      faceapi.nets.faceExpressionNet.loadFromUri(MODEL_URL),
    ]);
  })();

  try {
    await loadPromise;
  } catch (err) {
    loadPromise = null;
    throw err;
  }
  return loadedBackend || 'webgl';
}

export function computeFrameBrightness(video: HTMLVideoElement | HTMLCanvasElement): number {
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = 48;
  sampleCanvas.height = 36;
  const ctx = sampleCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 128;
  try {
    ctx.drawImage(video, 0, 0, 48, 36);
    const { data } = ctx.getImageData(0, 0, 48, 36);
    let total = 0;
    for (let i = 0; i < data.length; i += 4) {
      total += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
    return Math.round(total / (data.length / 4));
  } catch {
    return 128;
  }
}

export async function extractFaceDescriptor(
  source: HTMLVideoElement | HTMLCanvasElement | HTMLImageElement,
  inputSize: 224 | 320 | 416 = 320
): Promise<FaceExtractionResult | null> {
  await ensureFaceModelsLoaded();

  const detection = await faceapi
    .detectSingleFace(
      source,
      new faceapi.TinyFaceDetectorOptions({ inputSize, scoreThreshold: 0.5 })
    )
    .withFaceLandmarks()
    .withFaceExpressions()
    .withFaceDescriptor();

  if (!detection) return null;

  let topMood: FaceMood = 'neutral';
  let topMoodScore = 0;
  if (detection.expressions) {
    const entries = Object.entries(detection.expressions) as Array<[FaceMood, number]>;
    for (const [mood, val] of entries) {
      if (typeof val === 'number' && val > topMoodScore) {
        topMoodScore = val;
        topMood = mood;
      }
    }
    if (topMoodScore < 0.5) {
      topMood = 'neutral';
    }
  }

  const brightness =
    source instanceof HTMLVideoElement || source instanceof HTMLCanvasElement
      ? computeFrameBrightness(source)
      : 128;

  const pts = detection.landmarks.positions.map((p) => ({ x: p.x, y: p.y }));
  return {
    descriptor: Array.from(detection.descriptor),
    box: {
      x: detection.detection.box.x,
      y: detection.detection.box.y,
      width: detection.detection.box.width,
      height: detection.detection.box.height,
    },
    landmarks: pts,
    brightness,
    score: detection.detection.score,
    expression: topMood,
    expressionScore: Math.round(topMoodScore * 1000) / 1000,
  };
}

export function euclideanDistance(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 1;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    const diff = a[i] - b[i];
    sum += diff * diff;
  }
  return Math.sqrt(sum);
}

export function matchFaceDescriptor(
  liveDescriptor: number[],
  roster: WorkTimeRosterMember[],
  threshold: number = 0.48
): FaceMatchResult | null {
  let bestMember: WorkTimeRosterMember | null = null;
  let bestDist = Infinity;
  let runnerUpDist = Infinity;

  for (const member of roster) {
    if (!member.descriptors || member.descriptors.length === 0) continue;
    let memberBest = Infinity;
    for (const stored of member.descriptors) {
      if (!Array.isArray(stored) || stored.length !== 128) continue;
      const d = euclideanDistance(liveDescriptor, stored);
      if (d < memberBest) memberBest = d;
    }
    if (memberBest < bestDist) {
      runnerUpDist = bestDist;
      bestDist = memberBest;
      bestMember = member;
    } else if (memberBest < runnerUpDist) {
      runnerUpDist = memberBest;
    }
  }

  if (!bestMember || bestDist > threshold) return null;
  // Guard against ambiguous near-ties between two enrolled staff members
  if (roster.length > 1 && runnerUpDist < Infinity && runnerUpDist - bestDist < 0.035 && bestDist > threshold * 0.78) {
    return null;
  }

  return {
    member: bestMember,
    distance: Math.round(bestDist * 10000) / 10000,
    runnerUpDistance: runnerUpDist === Infinity ? 1 : Math.round(runnerUpDist * 10000) / 10000,
  };
}

/**
 * Simple 2-frame liveness score combining normalized landmark shift
 * and pixel intensity delta (~600ms apart) to reject static printed photos.
 */
export function captureMiniGrayFrame(video: HTMLVideoElement): Uint8Array | null {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 48;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  try {
    ctx.drawImage(video, 0, 0, 64, 48);
    const { data } = ctx.getImageData(0, 0, 64, 48);
    const gray = new Uint8Array(64 * 48);
    for (let i = 0, j = 0; i < data.length; i += 4, j++) {
      gray[j] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    }
    return gray;
  } catch {
    return null;
  }
}

export function computeFrameMotionScore(a: Uint8Array | null, b: Uint8Array | null): number {
  if (!a || !b || a.length !== b.length) return 0;
  let diffSum = 0;
  for (let i = 0; i < a.length; i++) {
    diffSum += Math.abs(a[i] - b[i]);
  }
  const normalized = diffSum / (a.length * 40); // scale natural micro-movement into ~0.05..1.0
  return Math.min(1, Math.round(normalized * 10000) / 10000);
}

export async function compressSelfieToJpeg(
  video: HTMLVideoElement,
  maxWidth: number = 480,
  quality: number = 0.65
): Promise<Blob | null> {
  const vw = video.videoWidth || 640;
  const vh = video.videoHeight || 480;
  const scale = Math.min(1, maxWidth / vw);
  const w = Math.round(vw * scale);
  const h = Math.round(vh * scale);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.drawImage(video, 0, 0, w, h);
  return new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
  });
}
