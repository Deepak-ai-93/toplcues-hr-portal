/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import { pickWorkTimeGreeting } from './worktimeGreetings';

test('gujlish IN neutral includes friendly greeting with first name', () => {
  const g = pickWorkTimeGreeting({
    fullName: 'Raj Patel',
    punchType: 'IN',
    mood: 'neutral',
    language: 'gujlish',
    randomFn: () => 0,
  });
  assert.ok(g.text.includes('Raj'));
  assert.ok(g.text.includes('Aje mast lage chhe'));
});

test('negative moods NEVER mention sad, angry, ugly, or tired out loud', () => {
  for (const mood of ['sad', 'angry', 'fearful', 'disgusted'] as const) {
    for (const language of ['gujlish', 'gujarati', 'hindi', 'english'] as const) {
      const g = pickWorkTimeGreeting({
        fullName: 'Priya Shah',
        punchType: 'IN',
        mood,
        language,
        randomFn: () => 0.1,
      });
      const lower = g.text.toLowerCase();
      assert.equal(lower.includes('sad'), false);
      assert.equal(lower.includes('angry'), false);
      assert.equal(lower.includes('tired'), false);
      assert.equal(lower.includes('ugly'), false);
      assert.ok(g.text.length > 5);
    }
  }
});

test('no-repeat rotation avoids identical consecutive greeting in multi-item pool', () => {
  const first = pickWorkTimeGreeting({
    fullName: 'Keval',
    punchType: 'OUT',
    language: 'gujlish',
    randomFn: () => 0,
  });
  const second = pickWorkTimeGreeting({
    fullName: 'Keval',
    punchType: 'OUT',
    language: 'gujlish',
    randomFn: () => 0,
  });
  assert.notEqual(first.text, second.text);
});

test('break and out greetings work cleanly across all languages', () => {
  const brk = pickWorkTimeGreeting({ fullName: 'Darshna Vaghela', punchType: 'BREAK_START', language: 'english' });
  const out = pickWorkTimeGreeting({ fullName: 'Darshna Vaghela', punchType: 'OUT', language: 'hindi' });
  assert.ok(brk.text.includes('Darshna'));
  assert.ok(out.text.includes('Darshna'));
  assert.equal(out.speechLang, 'hi-IN');
});
