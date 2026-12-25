/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Free, open-standard Web Speech API voice player for Topclues WorkTime.
 * Compatible with BOTH Android Chrome & iOS Safari PWAs.
 */

import type { GreetingLanguage, WorkTimeGreeting } from './worktimeGreetings';

const MUTE_KEY = 'topclues_worktime_voice_muted';
const LANG_KEY = 'topclues_worktime_voice_lang';

export function getStoredVoiceMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setStoredVoiceMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

export function getStoredGreetingLanguage(): GreetingLanguage {
  try {
    const val = localStorage.getItem(LANG_KEY);
    if (val === 'gujlish' || val === 'gujarati' || val === 'hindi' || val === 'english') return val;
  } catch {
    // ignore
  }
  return 'gujlish';
}

export function setStoredGreetingLanguage(lang: GreetingLanguage): void {
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    // ignore
  }
}

function selectBestVoice(targetLang: string): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;

  const exact = voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase());
  if (exact) return exact;

  const prefix = targetLang.split('-')[0].toLowerCase();
  const byPrefix = voices.find((v) => v.lang.toLowerCase().startsWith(prefix));
  if (byPrefix) return byPrefix;

  // Fallback chain: gu-IN -> hi-IN -> en-IN -> en-*
  for (const fallback of ['hi-IN', 'en-IN', 'en-GB', 'en-US']) {
    const found = voices.find((v) => v.lang.toLowerCase() === fallback.toLowerCase());
    if (found) return found;
  }
  return null;
}

export function unlockSpeechOnUserTap(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    // Warm up voice list on iOS Safari & Android Chrome
    window.speechSynthesis.getVoices();
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }
  } catch {
    // ignore
  }
}

export function speakWorkTimeGreeting(greeting: WorkTimeGreeting, muted: boolean = false): void {
  if (muted) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

  try {
    // Cancel any previous greeting so rapid morning punches never talk over each other
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(greeting.speakText);
    utter.lang = greeting.speechLang;
    utter.rate = 0.96;
    utter.pitch = 1.04;
    utter.volume = 1;

    const bestVoice = selectBestVoice(greeting.speechLang);
    if (bestVoice) utter.voice = bestVoice;

    window.speechSynthesis.speak(utter);
  } catch {
    // Fail silently if speech synthesis is blocked
  }
}
