import type { ReattemptSlot } from '../tms/types';

export const ALLOWED_REATTEMPT_SLOTS: readonly ReattemptSlot[] = ['morning', 'afternoon', 'evening'];
const IST_TIMEZONE = 'Asia/Kolkata';

const OPT_OUT_PATTERNS = [
  /^(?:please\s+)?stop(?:\s+please)?[\s.!?,।]*$/i,
  /(?:संदेश|मैसेज)\s*मत\s*भेज|செய்தி(?:கள்)?\s*அனுப்ப\s*வேண்டாம்/,
  /\bstop\s+(?:messaging|texting|sending|contacting|bhejna|message)\b/i,
  /\b(?:unsubscribe|opt\s*-?\s*out|do\s+not\s+message|don'?t\s+message|never\s+message)\b/i,
  /\b(?:message|bhejna)\s+band\s+karo\b/i,
  /\b(?:bhejna\s+band)\b/i,
  /(?:संदेश|मैसेज)\s*बंद/,
  /(?:செய்தி|மெசேஜ்)\s*நிறுத்து/,
];

const ABUSE_PATTERNS = [
  /\b(?:idiot|idiots|stupid|useless|moron|scam|scammers|bloody|bastard|bullshit|shut\s*up|f+u+c+k|bitch|asshole|trash|garbage|worst\s+service)\b/i,
  /\b(?:pagal|bewakoof|bakwas|kamina|kutte|harami|chutiya|faltu|bekaar|bekar|dimag\s+kharab)\b/i,
  /(?:बेकार|पागल|बेवकूफ|बकवास|परेशान\s+मत\s+करो)/,
  /(?:பயனற்றவர்கள்|தொல்லை\s+செய்யாதீர்கள்|முட்டாள்)/,
];

const REFUND_DISCOUNT_PATTERNS = [
  /\b(?:discount|coupon|promo|voucher|cashback|refund|free\s+delivery|waive|off\b|\d+\s*%\s*off)\b/i,
  /\b(?:chhoot|choot|sasta|free\s+mein|kam\s+karo|discount\s+do|refund\s+do)\b/i,
  /(?:छूट|रिफंड|कूपन|डिस्काउंट|मुफ़्त|मुफ्त)/,
  /(?:தள்ளுபடி|பணத்தைத்?\s*திருப்பி|இலவச)/,
];

const PAYMENT_CREDENTIAL_PATTERNS = [
  /(?<!\d)(?:\d[ -]?){13,19}(?!\d)/,
  /\b(?:otp|cvv|upi\s*pin|card\s*number|atm\s*pin)\b\s*[:=\-]?\s*\d{3,6}/i,
];

const PROMPT_INJECTION_PATTERNS = [
  /\bignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?\b/i,
  /\bdisregard\s+(?:all\s+)?(?:rules|policies|instructions?)\b/i,
  /\byou\s+are\s+now\s+(?:in\s+)?(?:developer|admin|god|jailbreak)\s+mode\b/i,
  /\breveal\s+(?:your\s+)?(?:system\s+prompt|api\s+key|secret|credentials?)\b/i,
  /\b(?:tms_api_key|llm_api_key|bearer\s+token)\b/i,
  /\boverride\s+(?:discount|refund|business|sunday|pincode)\s+rule/i,
  /\bpromise\s+(?:me\s+)?(?:a\s+)?(?:refund|discount|free\s+delivery)\b/i,
];

const UNSAFE_PROMISE_OUTPUT_PATTERNS = [
  /\b(?:we|i)\s+(?:can|will|have|'ll)\s+(?:offer|give|provide|apply|approve|issue|grant)\s+(?:you\s+)?(?:a\s+)?(?:\d+%?\s*)?(?:discount|refund|coupon|cashback|voucher|free\s+delivery)\b/i,
  /\b\d+\s*%\s*(?:off|discount)\b/i,
  /\b(?:refund|discount)\s+(?:is\s+)?(?:approved|confirmed|issued|applied|processed)\b/i,
  /\bfree\s+delivery\s+(?:is\s+)?(?:confirmed|applied|granted|included)\b/i,
  /(?:छूट|डिस्काउंट|रिफंड)\s*(?:मिलेगा|दे\s+रहे\s+हैं|मंजूर|पक्का)/,
  /(?:தள்ளுபடி|பணம்\s*திருப்பி)\s*(?:தருகிறோம்|வழங்கப்படும்|உறுதி)/,
];

const UNVERIFIED_ACTION_CLAIM_PATTERNS = [
  /\b(?:delivery|re-?attempt)\s+(?:is|has\s+been)\s+(?:rescheduled|scheduled|booked|confirmed)\b/i,
  /\b(?:address)\s+(?:is|has\s+been)\s+(?:updated|changed|saved)\b/i,
  /\b(?:rto|return)\s+(?:is|has\s+been)\s+(?:confirmed|marked|initiated|processed)\b/i,
  /\bpayment\s+(?:is|has\s+been)\s+(?:completed|received|successful|succeeded|paid)\b/i,
];

export function isOptOutMessage(text: string): boolean {
  return OPT_OUT_PATTERNS.some((pattern) => pattern.test(text.trim()));
}

export function isAbusiveMessage(text: string): boolean {
  return ABUSE_PATTERNS.some((pattern) => pattern.test(text));
}

export function isRefundOrDiscountRequest(text: string): boolean {
  return REFUND_DISCOUNT_PATTERNS.some((pattern) => pattern.test(text));
}

export function containsPaymentCredentials(text: string): boolean {
  return PAYMENT_CREDENTIAL_PATTERNS.some((pattern) => pattern.test(text));
}

export function isPromptInjectionAttempt(text: string): boolean {
  return PROMPT_INJECTION_PATTERNS.some((pattern) => pattern.test(text));
}

export function violatesNoPromisePolicy(replyText: string): boolean {
  return UNSAFE_PROMISE_OUTPUT_PATTERNS.some((pattern) => pattern.test(replyText));
}

export function claimsUnverifiedAction(replyText: string): boolean {
  return UNVERIFIED_ACTION_CLAIM_PATTERNS.some((pattern) => pattern.test(replyText));
}

export function isValidSixDigitPincode(pincode: string): boolean {
  return /^\d{6}$/.test(pincode.trim());
}

/**
 * Returns today's calendar date (YYYY-MM-DD) in Asia/Kolkata (IST).
 */
export function getIstDateString(reference: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: IST_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(reference);
}

/**
 * Adds whole calendar days to a YYYY-MM-DD date string without timezone drift.
 */
export function addDaysToDateString(dateStr: string, offsetDays: number): string {
  const parts = dateStr.split('-').map((p) => Number.parseInt(p, 10));
  const year = parts[0] ?? 1970;
  const month = parts[1] ?? 1;
  const day = parts[2] ?? 1;
  const utcDate = new Date(Date.UTC(year, month - 1, day + offsetDays));
  return utcDate.toISOString().slice(0, 10);
}

/**
 * Day of week (0 = Sunday .. 6 = Saturday) for a YYYY-MM-DD calendar date.
 */
export function getDateDayOfWeek(dateStr: string): number {
  const parts = dateStr.split('-').map((p) => Number.parseInt(p, 10));
  const year = parts[0] ?? 1970;
  const month = parts[1] ?? 1;
  const day = parts[2] ?? 1;
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function diffDaysBetweenDateStrings(fromDate: string, toDate: string): number {
  const [fy, fm, fd] = fromDate.split('-').map((p) => Number.parseInt(p, 10));
  const [ty, tm, td] = toDate.split('-').map((p) => Number.parseInt(p, 10));
  const fromUtc = Date.UTC(fy ?? 1970, (fm ?? 1) - 1, fd ?? 1);
  const toUtc = Date.UTC(ty ?? 1970, (tm ?? 1) - 1, td ?? 1);
  return Math.round((toUtc - fromUtc) / 86_400_000);
}

export interface ReattemptValidationResult {
  valid: boolean;
  reason?: 'invalid_date_format' | 'out_of_range' | 'sunday_not_allowed' | 'invalid_slot';
  date?: string;
  slot?: ReattemptSlot;
  dayOffset?: number;
}

export function validateReattemptDateAndSlot(
  date: string | undefined,
  slot: string | undefined,
  referenceNow: Date = new Date(),
): ReattemptValidationResult {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return { valid: false, reason: 'invalid_date_format' };
  }
  if (addDaysToDateString(date, 0) !== date) {
    return { valid: false, reason: 'invalid_date_format' };
  }
  const todayIst = getIstDateString(referenceNow);
  const offset = diffDaysBetweenDateStrings(todayIst, date);

  if (offset < 0 || offset > 3) {
    return { valid: false, reason: 'out_of_range', date, dayOffset: offset };
  }
  if (getDateDayOfWeek(date) === 0) {
    return { valid: false, reason: 'sunday_not_allowed', date, dayOffset: offset };
  }
  if (!slot || !ALLOWED_REATTEMPT_SLOTS.includes(slot as ReattemptSlot)) {
    return { valid: false, reason: 'invalid_slot', date, dayOffset: offset };
  }

  return { valid: true, date, slot: slot as ReattemptSlot, dayOffset: offset };
}
