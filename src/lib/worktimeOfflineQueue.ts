/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * IndexedDB offline queue for Topclues WorkTime (Android Chrome & iOS Safari PWA).
 * Queues punches during brief Wi-Fi drops and syncs them automatically once online.
 */

import type { AttendancePunchType } from '../types';

const DB_NAME = 'topclues-worktime-offline';
const DB_VERSION = 1;
const STORE_NAME = 'pending_punches';

export interface QueuedWorkTimePunch {
  id: string;
  staffId: string;
  punchType: AttendancePunchType;
  method: 'FACE' | 'PIN_FALLBACK';
  pin?: string;
  faceMatchScore?: number;
  livenessScore?: number;
  selfieBlob?: Blob | null;
  offlineQueuedAt: string;
  note?: string;
}

function openQueueDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueOfflinePunch(item: QueuedWorkTimePunch): Promise<void> {
  const db = await openQueueDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listOfflinePunches(): Promise<QueuedWorkTimePunch[]> {
  const db = await openQueueDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result as QueuedWorkTimePunch[]) || []);
    req.onerror = () => reject(req.error);
  });
}

export async function removeOfflinePunch(id: string): Promise<void> {
  const db = await openQueueDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
