import type { SupportedLanguage } from './types';

const DEVANAGARI_PATTERN = /[\u0900-\u097F]/;
const TAMIL_PATTERN = /[\u0B80-\u0BFF]/;

const HINGLISH_MARKERS = [
  'kat gaya','kat gaye','do baar','pese','rupaye','rakam','lautao','chahata','daftar','makaan',
  'kar do','kijiye','bhugtan','samay','kripya','vaapas','baat','kab','paisa wapas','pakka','shayad',
  'mujhe','mujhko','hai','hain','karna','karni','meri','samajh','madad','chahta','chahti',
  'chahie','bhejwa','badal','naya','chahiye tha','karo na','kariye','mat karna','wapisi',
  'nahi',
  'nahin',
  'haan',
  'han',
  'kal',
  'parso',
  'aaj',
  'subah',
  'dopahar',
  'dopehar',
  'shaam',
  'sham',
  'chahiye',
  'sahi',
  'galat',
  'ghar',
  'paas',
  'pata',
  'bhej',
  'bhejo',
  'bhejna',
  'karo',
  'kardo',
  'kijiye',
  'dijiye',
  'de do',
  'le lunga',
  'le loonga',
  'wapas',
  'paisa',
  'paise',
  'cash nahi',
  'bhai',
  'bhaiya',
  'pagal',
  'kyun',
  'kya',
  'mera',
  'maine',
  'mein',
  'theek',
  'thik',
  'abhi',
  'band',
  'aao',
  'aana',
  'mat',
  'toh',
  'jeeta',
  'kaun',
  'baar',
  'pehchan',
  'kiya',
];

const ENGLISH_MARKERS = [
  'courier','shipment','parcel','visit','missed','reschedule','instead','available',
  'could','would','later','earlier','another','different','away','delayed',
  'please',
  'tomorrow',
  'morning',
  'afternoon',
  'evening',
  'address',
  'landmark',
  'pincode',
  'wrong',
  'missing',
  'deliver',
  'delivery',
  'cancel',
  'return',
  'ordered',
  'never',
  'correct',
  'travelling',
  'online',
  'prepaid',
  'cash',
  'discount',
  'refund',
  'useless',
  'idiots',
  'wasting',
  'cricket',
  'score',
  'help',
  'agent',
];

export function normalizePreferredLanguage(value: string | null | undefined): SupportedLanguage {
  if (!value) {
    return 'en';
  }
  const lowered = value.trim().toLowerCase();
  if (lowered === 'hi' || lowered === 'hindi') {
    return 'hi';
  }
  if (lowered === 'ta' || lowered === 'tamil') {
    return 'ta';
  }
  if (lowered === 'hinglish') {
    return 'hinglish';
  }
  return 'en';
}

export function detectLanguage(
  text: string,
  fallback: SupportedLanguage = 'en',
): SupportedLanguage {
  const trimmed = text.trim();
  if (!trimmed) {
    return fallback;
  }

  // Script detection is definitive for Devanagari and Tamil.
  if (TAMIL_PATTERN.test(trimmed)) {
    return 'ta';
  }
  if (DEVANAGARI_PATTERN.test(trimmed)) {
    return 'hi';
  }

  const lowered = trimmed.toLowerCase();
  // Roman Tamil words can coexist with English payment terms.
  if (/\b(?:kaasu|kattanum|anuppunga|panam|venum|vendam|vendaam|naalaiku|naalai|maalai|enakku|ennaku|puriyala|illai|maathunga|pannunga|pannatheenga|mugavari|thiruppi|kudunga|pesanum|venam|seyyavum|inniku|veetla|mudiyala|sari)\b/.test(lowered)) return 'ta';
  // Pure "STOP" preserves the customer's established language.
  if (/^(stop|yes|no|ok|okay|confirm)[.!?]*$/.test(lowered)) {
    return fallback;
  }

  let hinglishScore = 0;
  for (const marker of HINGLISH_MARKERS) {
    if (marker.includes(' ')) {
      if (lowered.includes(marker)) {
        hinglishScore += 2;
      }
    } else if (new RegExp(`\\b${marker}\\b`, 'i').test(lowered)) {
      hinglishScore += 1;
    }
  }

  let englishScore = 0;
  for (const marker of ENGLISH_MARKERS) {
    if (new RegExp(`\\b${marker}\\b`, 'i').test(lowered)) {
      englishScore += 1;
    }
  }

  if (hinglishScore > 0) {
    return 'hinglish';
  }
  if (englishScore > 0 && hinglishScore === 0) {
    return 'en';
  }

  return fallback;
}
