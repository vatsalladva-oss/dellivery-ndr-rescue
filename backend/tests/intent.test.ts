import { expect, it } from 'vitest';
import { detectLanguage } from '../src/agent/language';
import { classifyFastPath } from '../src/agent/fastPath';

it.each([
  ['tomorrow morning', 'en', 'morning'],
  ['कल सुबह', 'hi', 'morning'],
  ['kal shaam', 'hinglish', 'evening'],
  ['நாளை மதியம்', 'ta', 'afternoon'],
])('recognizes %s', (text, lang, slot) => {
  expect(detectLanguage(text)).toBe(lang);
  expect(classifyFastPath(text, { collectingAddress: false, awaitingConfirmation: false }))
    .toMatchObject({ intent: 'reattempt_scheduling', extracted: { slot, dayOffset: 1 } });
});
