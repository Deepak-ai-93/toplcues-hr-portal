/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Positive, non-judgmental mood & punch greeting generator for Topclues WorkTime.
 * Runs 100% locally on-device — NEVER stores or sends employee mood data to the database.
 */

import type { AttendancePunchType } from '../types';

export type FaceMood =
  | 'happy'
  | 'neutral'
  | 'sad'
  | 'surprised'
  | 'angry'
  | 'fearful'
  | 'disgusted';

export type GreetingLanguage = 'gujlish' | 'gujarati' | 'hindi' | 'english';

export interface WorkTimeGreeting {
  text: string;
  speakText: string;
  emoji: string;
  speechLang: string;
}

const LANG_CODE: Record<GreetingLanguage, string> = {
  gujlish: 'en-IN',
  gujarati: 'gu-IN',
  hindi: 'hi-IN',
  english: 'en-IN',
};

function firstNameOf(fullName: string): string {
  const first = (fullName || '').trim().split(/\s+/)[0];
  return first || 'friend';
}

function normalizeMood(mood?: string | null): 'happy' | 'neutral' | 'low' | 'surprised' {
  if (mood === 'happy') return 'happy';
  if (mood === 'surprised') return 'surprised';
  if (mood === 'sad' || mood === 'angry' || mood === 'fearful' || mood === 'disgusted') return 'low';
  return 'neutral';
}

const MESSAGES: Record<GreetingLanguage, Record<string, Array<{ text: string; emoji: string }>>> = {
  gujlish: {
    'IN:happy': [
      { text: 'Wah {name}, aje full happy mood chhe! Mast day jashe!', emoji: '😄' },
      { text: 'Mast smile chhe {name}! Aje energy top par chhe!', emoji: '✨' },
      { text: 'Super vibe {name}! Have a great day ahead!', emoji: '🌟' },
    ],
    'IN:neutral': [
      { text: 'Good morning {name}! Aje mast lage chhe!', emoji: '😎' },
      { text: 'Welcome {name}! Ready to rock today!', emoji: '🚀' },
      { text: 'Saru aavya {name}! Have a productive day!', emoji: '🙌' },
    ],
    'IN:low': [
      { text: 'Hey {name}, aje ek mast chai piyo ne — easy day rakho!', emoji: '☕' },
      { text: 'Welcome {name}! Slow start chalse, full support chhe!', emoji: '💪' },
      { text: 'Good to see you {name}! Smile, badhu saru thase!', emoji: '😊' },
    ],
    'IN:surprised': [
      { text: 'Hey {name}, aje full energy chhe lagtu chhe!', emoji: '⚡' },
      { text: 'Welcome {name}! Ready for an awesome day!', emoji: '🎉' },
    ],
    BREAK_START: [
      { text: 'Chalo {name}, mast chai break enjoy karo!', emoji: '☕' },
      { text: 'Enjoy your break {name}, fresh thai ne aavjo!', emoji: '🍽️' },
    ],
    BREAK_END: [
      { text: 'Welcome back {name}! Fresh mind thi start!', emoji: '⚡' },
      { text: 'Back in action {name}! Let us finish strong!', emoji: '💪' },
    ],
    OUT: [
      { text: 'Shabash {name}! Ghare jaine aaram karo!', emoji: '🏠' },
      { text: 'Great work today {name}! See you tomorrow!', emoji: '👋' },
      { text: 'Mast kaam karyu {name}! Have a relaxing evening!', emoji: '🌇' },
    ],
  },
  gujarati: {
    'IN:happy': [
      { text: 'વાહ {name}, આજે ફુલ ખુશ લાગો છો! શુભ દિવસ!', emoji: '😄' },
      { text: 'મસ્ત સ્માઇલ છે {name}! આજનો દિવસ શાનદાર રહેશે!', emoji: '✨' },
    ],
    'IN:neutral': [
      { text: 'સુપ્રભાત {name}! આજે મસ્ત લાગે છે!', emoji: '😎' },
      { text: 'સ્વાગત છે {name}! આજનો દિવસ શુભ રહે!', emoji: '🙌' },
    ],
    'IN:low': [
      { text: 'આવો {name}, એક મસ્ત ચા પીઓ અને શાંતિથી શરૂઆત કરો!', emoji: '☕' },
      { text: 'બધું સરસ થશે {name}, તમારો દિવસ સારો રહે!', emoji: '😊' },
    ],
    'IN:surprised': [
      { text: 'વાહ {name}, આજે ફુલ એનર્જી છે!', emoji: '⚡' },
    ],
    BREAK_START: [
      { text: 'મસ્ત બ્રેક એન્જોય કરો {name}!', emoji: '☕' },
    ],
    BREAK_END: [
      { text: 'પાછા સ્વાગત છે {name}! ફ્રેશ માઇન્ડથી શરૂઆત!', emoji: '💪' },
    ],
    OUT: [
      { text: 'શાબાશ {name}! ઘરે જઈને આરામ કરો!', emoji: '🏠' },
      { text: 'સરસ કામ કર્યું {name}! કાલે મળીએ!', emoji: '👋' },
    ],
  },
  hindi: {
    'IN:happy': [
      { text: 'वाह {name}, आज फुल खुश मूड है! दिन शानदार जाएगा!', emoji: '😄' },
      { text: 'बढ़िया मुस्कान है {name}! आज कमाल का दिन होगा!', emoji: '✨' },
    ],
    'IN:neutral': [
      { text: 'गुड मॉर्निंग {name}! आज मस्त लग रहे हो!', emoji: '😎' },
      { text: 'स्वागत है {name}! आपका दिन शुभ हो!', emoji: '🙌' },
    ],
    'IN:low': [
      { text: 'आइए {name}, एक अच्छी चाय लीजिए और आराम से शुरुआत करें!', emoji: '☕' },
      { text: 'सब अच्छा होगा {name}, हम सब साथ हैं!', emoji: '😊' },
    ],
    'IN:surprised': [
      { text: 'अरे वाह {name}, आज फुल एनर्जी है!', emoji: '⚡' },
    ],
    BREAK_START: [
      { text: 'मस्त ब्रेक एन्जॉय कीजिए {name}!', emoji: '☕' },
    ],
    BREAK_END: [
      { text: 'वापसी पर स्वागत है {name}!', emoji: '💪' },
    ],
    OUT: [
      { text: 'शाबाश {name}! घर जाकर आराम कीजिए!', emoji: '🏠' },
      { text: 'बढ़िया काम किया {name}! कल मिलते हैं!', emoji: '👋' },
    ],
  },
  english: {
    'IN:happy': [
      { text: 'Awesome smile {name}! Looks like a great day ahead!', emoji: '😄' },
      { text: 'Love the positive energy {name}! Welcome in!', emoji: '✨' },
    ],
    'IN:neutral': [
      { text: 'Good morning {name}! Looking sharp today!', emoji: '😎' },
      { text: 'Welcome {name}! Have a productive day!', emoji: '🚀' },
    ],
    'IN:low': [
      { text: 'Welcome {name}! Grab a warm cup of chai and take it easy today!', emoji: '☕' },
      { text: 'Great to see you {name}! Hope your day gets even better!', emoji: '😊' },
    ],
    'IN:surprised': [
      { text: 'Big energy today {name}! Welcome in!', emoji: '⚡' },
    ],
    BREAK_START: [
      { text: 'Enjoy your break {name}! Recharge well!', emoji: '☕' },
    ],
    BREAK_END: [
      { text: 'Welcome back {name}! Ready for round two!', emoji: '💪' },
    ],
    OUT: [
      { text: 'Great job today {name}! Have a relaxing evening!', emoji: '🏠' },
      { text: 'See you tomorrow {name}! Travel safe!', emoji: '👋' },
    ],
  },
};

const lastPickedByKey = new Map<string, number>();

export function pickWorkTimeGreeting(params: {
  fullName: string;
  punchType: AttendancePunchType;
  mood?: FaceMood | null;
  language?: GreetingLanguage;
  randomFn?: () => number;
}): WorkTimeGreeting {
  const language: GreetingLanguage = params.language && MESSAGES[params.language] ? params.language : 'gujlish';
  const name = firstNameOf(params.fullName);
  const bucketKey =
    params.punchType === 'IN'
      ? `IN:${normalizeMood(params.mood)}`
      : params.punchType;

  const pool = MESSAGES[language][bucketKey] || MESSAGES[language]['IN:neutral'];
  const historyKey = `${language}:${bucketKey}`;
  const prevIdx = lastPickedByKey.get(historyKey);
  const rand = params.randomFn ? params.randomFn() : Math.random();

  let idx = Math.floor(Math.max(0, Math.min(0.9999, rand)) * pool.length);
  if (pool.length > 1 && prevIdx === idx) {
    idx = (idx + 1) % pool.length;
  }
  lastPickedByKey.set(historyKey, idx);

  const chosen = pool[idx];
  const text = chosen.text.replace('{name}', name);

  return {
    text,
    speakText: text,
    emoji: chosen.emoji,
    speechLang: LANG_CODE[language],
  };
}
