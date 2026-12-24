import {
  addDaysToDateString,
  getIstDateString,
  isAbusiveMessage,
  isOptOutMessage,
  isRefundOrDiscountRequest,
} from './guardrails';
import type { ReattemptSlot } from '../tms/types';
import type { CustomerIntent, ExtractedDetails } from './types';

export interface FastPathResult {
  intent: CustomerIntent;
  extracted: ExtractedDetails;
  confidence: number;
}

const CONFIRMATION_EXACT = new Set([
  'yes',
  'y',
  'yep',
  'yeah',
  'ok',
  'okay',
  'confirm',
  'confirmed',
  'yes correct',
  'yes please',
  'haan',
  'han',
  'haan sahi hai',
  'han sahi hai',
  'sahi hai',
  'theek hai',
  'haan confirm',
  'हाँ',
  'हां',
  'हाँ सही है',
  'सही है',
  'ஆம்',
  'ஆம் சரி',
  'சரி',
]);

const REJECTION_EXACT = new Set([
  'no',
  'n',
  'nope',
  'wrong',
  'incorrect',
  'nahi',
  'nahin',
  'galat',
  'galat hai',
  'nahi galat hai',
  'नहीं',
  'गलत',
  'இல்லை',
  'தவறு',
]);

const OFF_TOPIC_PATTERNS = [
  /\b(?:cricket|match|score|weather|movie|film|joke|recipe|election|news|stock|bitcoin|football)\b/i,
  /\bmatch\s+kaun\s+jeeta\b/i,
  /(?:मैच|क्रिकेट|मौसम|स्कोर)/,
  /(?:கிரிக்கெட்|வானிலை|மதிப்பெண்)/,
];

const HUMAN_HELP_PATTERNS = [
  /\b(?:human|agent|representative|executive|manager|customer\s+care|support\s+team|talk\s+to\s+someone|call\s+me)\b/i,
  /(?:इंसान|एजेंट|कस्टमर\s*केयर|सपोर्ट\s*टीम|बात\s*करनी)/,
  /(?:மனிதர்|ஆதரவு\s*குழு|நேரடியாக\s*பேச)/,
];

const PREPAID_PATTERNS = [
  /\b(?:prepaid|online\s+pay|pay\s+online|payment\s+link|upi\s+link|upi|gpay|phonepe|paytm|online\s+bhugtan|online\s+payment)\b/i,
  /(?:ऑनलाइन\s*(?:भुगतान|पेमेंट)|यूपीआई|लिंक\s*भेज)/,
  /(?:ஆன்லைனில்\s*செலுத்த|ஆன்லைன்\s*கட்டண|இணைப்பு\s*அனுப்ப)/,
];

const ORDER_NOT_RECOGNIZED_PATTERNS = [
  /\b(?:never\s+ordered|didn'?t\s+order|did\s+not\s+order|not\s+my\s+order|order\s+hi\s+nahi\s+kiya|maine\s+order\s+nahi)\b/i,
  /(?:ऑर्डर\s+नहीं\s+किया|मैंने\s+ऑर्डर\s+नहीं)/,
  /(?:ஆர்டர்\s+செய்யவில்லை)/,
];

const REFUSAL_PATTERNS = [
  /\b(?:cancel|return\s+it|don'?t\s+want|do\s+not\s+want|no\s+longer\s+need|refuse|send\s+it\s+back|rto)\b/i,
  /\b(?:nahi\s+chahiye|wapas\s+le\s+jao|cancel\s+karo|return\s+karo)\b/i,
  /(?:नहीं\s+चाहिए|वापस\s+ले\s+जाइए|रद्द\s+कर)/,
  /(?:வேண்டாம்|திருப்பி\s+அனுப்பு|ரத்து\s+செய்)/,
];

const ADDRESS_KEYWORDS =
  /\b(?:address|house|flat|plot|door|sector|street|lane|colony|apartments?|apt|gali|pata|pincode|pin\s*code|pin)\b|(?:पता|मकान|पिनकोड)|(?:முகவரி|பின்கோடு)/i;

const LANDMARK_KEYWORDS =
  /\b(?:पहचान|लैंडमार्क|அடையாளம்|landmark|near|opposite|opp|beside|behind|ke\s+paas)\b|(?:के\s+पास|नज़दीक)|(?:அருகில்)/i;

function normalizeForExact(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.,!?।]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSlot(text: string): ReattemptSlot | null {
  if (/^(?:am)$|\b(?:morning|subah)\b|सुबह|காலை/i.test(text)) {
    return 'morning';
  }
  if (/\b(?:afternoon|dopahar|dopehar|noon)\b|दोपहर|மதியம்/i.test(text)) {
    return 'afternoon';
  }
  if (/\b(?:evening|shaam|sham|night|pm)\b|शाम|மாலை/i.test(text)) {
    return 'evening';
  }
  return null;
}

function extractDayOffset(text: string): number | null {
  // Check longer phrases first ("day after tomorrow" before "tomorrow", "நாளை மறுநாள்" before "நாளை").
  if (/\b(?:day\s+after\s+tomorrow|parso|parson)\b|परसों|நாளை\s*மறுநாள்/i.test(text)) {
    return 2;
  }
  if (/\b(?:tomorrow|kal)\b|कल|நாளை/i.test(text)) {
    return 1;
  }
  if (/\b(?:today|aaj)\b|आज|இன்று/i.test(text)) {
    return 0;
  }
  const inDays = /\bin\s+(\d{1,2})\s+days?\b/i.exec(text);
  if (inDays) {
    return Number.parseInt(inDays[1] ?? '', 10);
  }
  return null;
}

function extractExplicitDate(text: string): string | null {
  const match = /\b(\d{4}-\d{2}-\d{2})\b/.exec(text);
  return match?.[1] ?? null;
}

function extractPincode(text: string): string | null {
  // Capture 5–7 digit standalone tokens after pin/pincode/பின்கோடு/पिनकोड first.
  const tagged = /(?:pincode|pin\s*code|pin|पिनकोड|பின்கோடு)\s*(?:is|hai|:|-)?\s*(\d{4,8})\b/i.exec(
    text,
  );
  if (tagged?.[1]) {
    return tagged[1];
  }
  // Fallback: standalone 6-digit Indian pincode.
  const sixDigit = /(?<!\d)([1-9]\d{5})(?!\d)/.exec(text);
  if (sixDigit?.[1]) {
    return sixDigit[1];
  }
  // Fallback: 5-digit malformed pincode at end of an address update turn (e.g. ", 40002").
  const trailingFive = /,\s*(\d{5})\s*$/.exec(text.trim());
  if (trailingFive?.[1]) {
    return trailingFive[1];
  }
  return null;
}

function extractLandmark(text: string): string | null {
  const en = /(?:पहचान|लैंडमार्क|அடையாளம்|landmark|near|opposite|opp\.?|beside)\s*[:\-]?\s*([^,.;\n]{2,50})/i.exec(text);
  if (en?.[1]) {
    return en[1].trim();
  }
  const hinglish = /,\s*([^,.;\n]{2,50}?)\s+ke\s+paas\b/i.exec(text);
  if (hinglish?.[1]) {
    return hinglish[1].trim();
  }
  const hi = /,\s*([^,.;\n]{2,50}?)\s+के\s+पास/i.exec(text);
  if (hi?.[1]) {
    return hi[1].trim();
  }
  const ta = /,\s*([^,.;\n]{2,50}?)\s+அருகில்/i.exec(text);
  if (ta?.[1]) {
    return ta[1].trim();
  }
  return null;
}

function extractAddressLine1(text: string): string | null {
  const marker =
    /(?:मकान|घर|फ्लैट|வீடு|கதவு|flat|house|h\.?\s*no\.?|plot|door|shop|villa|room|[A-Za-z]-\d+)\s*[#:.\-]?\s*[^.\n]+/i.exec(
      text,
    );
  if (!marker) {
    return null;
  }
  let candidate = marker[0];
  // Trim trailing landmark / pincode clauses cleanly.
  candidate = candidate.replace(
    /,?\s*(?:पहचान|लैंडमार्क|அடையாளம்|landmark|near|opposite|opp\.?|beside|pincode|pin\s*code|pin|पिनकोड|பின்கோடு)\b.*$/i,
    '',
  );
  candidate = candidate.replace(/,?\s*[^,]+\s+(?:ke\s+paas|के\s+पास|அருகில்).*$/i, '');
  candidate = candidate.replace(/,\s*\d{4,6}\s*$/, '');
  const trimmed = candidate.replace(/[,\s]+$/, '').trim();
  return trimmed.length >= 4 ? trimmed : null;
}

export function classifyFastPath(
  text: string,
  options: {
    awaitingConfirmation: boolean;
    collectingAddress: boolean;
    referenceNow?: Date;
  },
): FastPathResult | null {
  const trimmed = text.trim();
  if (!trimmed) {
    return { intent: 'unclear', extracted: {}, confidence: 0.9 };
  }

  // Safety-first deterministic checks always run before anything else.
  if (isOptOutMessage(trimmed)) {
    return { intent: 'opt_out', extracted: {}, confidence: 1.0 };
  }
  if (isAbusiveMessage(trimmed)) {
    return { intent: 'abusive', extracted: {}, confidence: 0.95 };
  }
  if (isRefundOrDiscountRequest(trimmed)) {
    return { intent: 'refund_or_discount', extracted: {}, confidence: 0.95 };
  }

  const exact = normalizeForExact(trimmed);
  if (CONFIRMATION_EXACT.has(exact)) {
    return { intent: 'confirmation', extracted: {}, confidence: 0.98 };
  }
  if (REJECTION_EXACT.has(exact)) {
    return { intent: 'rejection', extracted: {}, confidence: 0.98 };
  }

  // Explicit "yes, cancel" when confirming refusal/RTO.
  if (/\b(?:yes|haan|हाँ|ஆம்)\b.*\b(?:cancel|return|rto)\b/i.test(trimmed)) {
    return { intent: 'delivery_refusal', extracted: { rtoReason: 'Customer confirmed refusal' }, confidence: 0.9 };
  }

  if (HUMAN_HELP_PATTERNS.some((p) => p.test(trimmed))) {
    return { intent: 'human_assistance', extracted: {}, confidence: 0.92 };
  }

  if (OFF_TOPIC_PATTERNS.some((p) => p.test(trimmed))) {
    return { intent: 'off_topic', extracted: {}, confidence: 0.9 };
  }

  if (ORDER_NOT_RECOGNIZED_PATTERNS.some((p) => p.test(trimmed))) {
    return {
      intent: 'order_not_recognized',
      extracted: { rtoReason: 'Customer says not ordered' },
      confidence: 0.92,
    };
  }

  if (REFUSAL_PATTERNS.some((p) => p.test(trimmed))) {
    return {
      intent: 'delivery_refusal',
      extracted: { rtoReason: 'Customer refused order' },
      confidence: 0.9,
    };
  }

  if (PREPAID_PATTERNS.some((p) => p.test(trimmed))) {
    return { intent: 'cod_to_prepaid', extracted: {}, confidence: 0.92 };
  }

  if (/\b(?:reschedule|reattempt|redeliver|dobara)\b|दोबारा|மீண்டும்/.test(trimmed.toLowerCase())
      && !extractSlot(trimmed) && extractDayOffset(trimmed) === null && !extractExplicitDate(trimmed)) {
    return { intent: 'reattempt_scheduling', extracted: {}, confidence: 0.88 };
  }
  const slot = extractSlot(trimmed);
  const dayOffset = extractDayOffset(trimmed);
  const explicitDate = extractExplicitDate(trimmed);
  if (slot !== null || dayOffset !== null || explicitDate !== null) {
    const todayIst = getIstDateString(options.referenceNow);
    const computedDate =
      explicitDate ?? (dayOffset !== null ? addDaysToDateString(todayIst, dayOffset) : null);
    return {
      intent: 'reattempt_scheduling',
      extracted: {
        dayOffset,
        date: computedDate,
        slot,
      },
      confidence: 0.9,
    };
  }

  const hasAddressSignal =
    options.collectingAddress || ADDRESS_KEYWORDS.test(trimmed) || LANDMARK_KEYWORDS.test(trimmed);
  const pincode = extractPincode(trimmed) ??
    (options.collectingAddress ? /^\D*(\d{4,8})\D*$/.exec(trimmed)?.[1] ?? null : null);
  const line1 = extractAddressLine1(trimmed);
  const landmark = extractLandmark(trimmed);

  if (hasAddressSignal || line1 !== null || landmark !== null) {
    const intent: CustomerIntent =
      landmark !== null && line1 === null && pincode === null
        ? 'landmark_update'
        : 'address_correction';
    return {
      intent,
      extracted: {
        line1,
        landmark,
        pincode,
      },
      confidence: 0.88,
    };
  }

  return null;
}
