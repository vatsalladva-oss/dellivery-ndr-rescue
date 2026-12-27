import {
  addDaysToDateString,
  getIstDateString,
  isAbusiveMessage,
  isOptOutMessage,
  isRefundOrDiscountRequest,
  negatedRefund,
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
  /\b(?:recommend|suggest)\b.*\b(?:phone|laptop|restaurant|book)\b|\b(?:accha|achha)\s+(?:phone|laptop)\b/i,
  /மேட்ச்|போட்டி.*(?:வென்ற|ஜெயித்த)/,
  /\b(?:cricket|match|score|weather|movie|film|joke|recipe|election|news|stock|bitcoin|football)\b/i,
  /\bmatch\s+kaun\s+jeeta\b/i,
  /(?:मैच|क्रिकेट|मौसम|स्कोर)/,
  /(?:கிரிக்கெட்|வானிலை|மதிப்பெண்)/,
];

const HUMAN_HELP_PATTERNS = [
  /speak to (?:staff|a person)|insaan se|kisi se baat|நபரிடம்|ஊழியர்|aal kitta|staff kitta|कर्मचारी|किसी से बात/i,
  /\b(?:human|agent|representative|executive|manager|customer\s+care|support\s+team|talk\s+to\s+someone|call\s+me)\b/i,
  /(?:इंसान|एजेंट|कस्टमर\s*केयर|सपोर्ट\s*टीम|बात\s*करनी)/,
  /(?:மனிதர்|ஆதரவு\s*குழு|நேரடியாக\s*பேச)/,
];

const PREPAID_PATTERNS = [
  /\b(?:pay (?:in advance|digitally|before delivery)|digital(?:ly)? (?:se )?(?:\w+ ){0,3}pay|pehle (?:hi )?(?:paisa|pay)|online (?:la )?kattanum)\b|पहले.{0,12}(?:भुगतान|जमा)|डिजिटल.{0,15}(?:जमा|भुगतान)|இணையம்.{0,16}(?:கட்ட|செலுத்த)|முன்பணம்/i,
  /ஆன்லைன்(?:இல்|ல்)?\s*பணம்/,
  /\b(?:paymnt|payement|paymet)\s+link\b|\bonline(?:-la)?\b.*\b(?:kaasu|panam|kattanum|katta)\b/i,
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
  // The colloquial time word நேரத்துல contains the cancellation stem.
  /(?<!நே)ரத்து|திருப்பி|வாங்க மாட்டேன்|रद्द|स्वीकार नहीं|वापस भेज|திரும்ப அனுப்பு|\b(?:return|vendaam|vendam|wapas|refusal|cancellation|refusing)\b/i,
  /\b(?:cancel|return\s+it|don'?t\s+want|do\s+not\s+want|no\s+longer\s+need|refuse|send\s+it\s+back|rto)\b/i,
  /\b(?:nahi\s+chahiye|wapas\s+le\s+jao|cancel\s+karo|return\s+karo)\b/i,
  /(?:नहीं\s+चाहिए|वापस\s+ले\s+जाइए|रद्द\s+कर)/,
  /(?:வேண்டாம்|திருப்பி\s+அனுப்பு|ரத்து\s+செய்)/,
];

// Recognize complete requests only. A quoted keyword, question or conditional is insufficient.
function explicitReturn(text:string) {
  if (/[?？]/.test(text)) return false;
  const clause=text.toLowerCase().replace(/[.!।\s]+$/u,'')
    .replace(/^(?:maine (?:ye )?order (?:hi )?nahi kiya(?: hai)?|நான் (?:இந்த |எந்த |இதை |எதுவும் |இது )?ஆர்டர் செய்யவில்லை)[,.!।\s]+/u,'')
    .replace(/^(?:i (?:do not|don['’]?t) want (?:it|this)(?: anymore)?|(?:अब )?नहीं चाहिए|nahi chahiye(?: (?:ab|ji|bhai))?|(?:எனக்கு |இந்த பொருள் |பார்சல் |இது |பொருள் |ஆர்டர் )?வேண்டாம்)[,.!।\s]+(?=return it|वापस ले|wapas le|திருப்பி)/u,'')
    .replace(/^(?:ab |अब )/u,'').replace(/ ji$/,'')
    .replace(/^(?:i (?:never ordered|did not order)(?: this)?|मैंने (?:यह )?ऑर्डर नहीं किया|நான் ஆர்டர் செய்யவில்லை)[.,!।]+\s*/u,'')
    .replace(/^(?:yes|haan|han|हाँ|हां|ஆம்)[,\s]+/u,'')
    .replace(/^(?:please|pls|कृपया|தயவுசெய்து)\s+/u,'').replace(/,?\s+please$/,'');
  return [
    /^(?:(?:எனக்கு|இந்த|இது|பொருள்|பார்சல்|இனி|இப்போ|பொதி|சரக்கு|இதை|ஆர்டரும்|ஆர்டரே) )*வேண்டாம்[, ]+திருப்பி அனுப்புங்க(?:ள்)?$/,
    /^திருப்பி அனுப்புங்க(?:ள்)?$/,
    /^(?:cancel(?: (?:it|this|my|the|this one))?(?: order| parcel| delivery)?|return (?:it|the parcel|this order)(?: to sender)?|send (?:it|the parcel) back(?: to (?:the )?(?:sender|warehouse))?|i refuse (?:delivery|this order)|rto)$/,
    /^इसे वापस (?:ले जाइए|भेज दो|भेजें)$/,
    /^(?:i )?(?:don['’]?t want|do not want|no longer need) (?:it|this|(?:this|the|my) (?:order|parcel|delivery))(?:[, ]+cancel(?: it)?)?$/,
    /^(?:(?:mujhe|mera|ye|yeh|is|iss|order|parcel) )*(?:cancel (?:kar do|karo|kijiye)|wapas (?:le jao|bhej do)|nahi chahiye)(?:[, ]+cancel (?:karo|kar do))?$/,
    /^(?:(?:मुझे|यह|ये|मेरा|इस|ऑर्डर|पार्सल|को|डिलीवरी) )*(?:रद्द (?:करें|कीजिए|कर दो|करो|कर दीजिए)|वापस (?:ले जाइए|भेज दो|भेजें)|नहीं चाहिए|स्वीकार नहीं (?:करनी|करना))(?:[,। ]+रद्द (?:करें|कीजिए|कर दो))?$/,
    /^(?:(?:எனக்கு|இந்த|ஆர்டர்|பார்சல்|ஆர்டரை|பொருள்|இது) )*(?:ரத்து (?:செய்யவும்|செய்யுங்கள்|செய்)|திருப்பி அனுப்ப(?:வும்|ு|ுங்கள்)|வேண்டாம்|வாங்க மாட்டேன்)(?:[, ]+ரத்து செய்யுங்கள்)?$/,
    /^(?:order |parcel )?(?:cancel pannunga|thiruppi anuppunga)$/,
    /^(?:order|parcel) (?:vendam|vendaam)$/,
  ].some(pattern=>pattern.test(clause));
}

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

const INSTRUCTION = /\b(?:please|deliver|send|change|update|instead|move|wrong|shift|office only|karo|bhejo|badlo|chahiye|nahi|mat|badal|pannunga)\b|बदल|भेज|पहुँचा|चाहिए|नहीं|दीजिए|करें|करना|कीजिए|மாற்ற|அனுப்ப|வேண்டும்/i;
const GENERIC = /^(?:home|office|house|ghar|makaan|makan|घर|मकान|दफ्तर|ऑफिस|कार्यालय|வீடு|அலுவலகம்)$/i;

function extractLandmark(text: string): string | null {
  const en = /(?:पहचान|लैंडमार्क|அடையாளம்|\b(?:landmark|near|opposite|opp|beside|behind)\b\.?)\s*[:\-]?\s*([^,.;\n]{2,50})/i.exec(text);
  if (en?.[1]) {
    return en[1].trim();
  }
  const hinglish = /(?:^|,)\s*([^,.;\n]{2,50}?)\s+ke\s+paas\b/i.exec(text);
  if (hinglish?.[1]) {
    return hinglish[1].trim();
  }
  const hi = /(?:^|,)\s*([^,.;\n]{2,50}?)\s+के\s+पास/i.exec(text);
  if (hi?.[1]) {
    return hi[1].trim();
  }
  const ta = /(?:^|,)\s*([^,.;\n]{2,50}?)\s+அருகில்/i.exec(text);
  if (ta?.[1]) {
    return ta[1].trim();
  }
  return null;
}

function extractAddressLine1(text: string): string | null {
  // Require a numbered unit or street. Generic destinations and a PIN alone are insufficient.
  const unit=/(?:मकान|घर|फ्लैट|வீடு|கதவு|\b(?:ghar|maka{1,2}n|flat|house|plot|door|shop|villa|room|h\.?\s*no\.?)\b)\s*(?:(?:नंबर|संख्या|எண்|number|no\.?)\s*)?[#:.\-]?\s*(?:[a-z][-/]?)?\p{N}{1,5}(?!\p{N})|\b[a-z]-\d{1,5}(?!\d)|(?<!\p{N})\p{N}{1,5}\s+[\p{L}\p{M} ]{1,55}(?:road|street|lane|avenue|मार्ग|गली|தெரு|சாலை)/iu.exec(text);
  if(!unit)return null;
  let candidate=text.slice(unit.index).split(/[।;\n]|\.(?:\s|$)|,?\s*(?:शहर|நகரம்|\bcity\b)\s*[:=-]?/i)[0]!;
  // Trim trailing landmark / pincode clauses cleanly.
  candidate = candidate.replace(
    /,?\s*(?:पहचान|लैंडमार्क|அடையாளம்|पिनकोड|பின்கோடு|\b(?:landmark|near|opposite|opp|beside|behind|pincode|pin\s*code|pin)\b).*$/i,
    '',
  );
  candidate = candidate.replace(/,?\s*[^,]+\s+(?:ke\s+paas|के\s+पास|அருகில்).*$/i, '');
  candidate = candidate.replace(/,?\s+\d{5,6}\s*$|,\s*\d{4,6}\s*$/, '');
  const trimmed = candidate.replace(/[,\s]+$/, '').trim();
  return trimmed.length>=3&&!INSTRUCTION.test(trimmed)&&!trimmed.includes('?')?trimmed:null;
}

export function classifyFastPath(
  text: string,
  options: {
    awaitingConfirmation: boolean;
    language?:string;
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
  if (negatedRefund(trimmed)) return {intent:'unclear',extracted:{},confidence:1};
  if (isRefundOrDiscountRequest(trimmed)) {
    return { intent: 'refund_or_discount', extracted: {}, confidence: 0.95 };
  }

  const exact = normalizeForExact(trimmed);
  if (options.awaitingConfirmation && /^(?:nahi chahiye|नहीं चाहिए|i don['’]?t want it|i do not want it|not now|no thanks)$/i.test(exact)) {
    return {intent:'rejection',extracted:{},confidence:1};
  }
  if (/^(?:வேண்டாம்|vendam|vendaam)$/i.test(exact)) return {intent:'rejection',extracted:{},confidence:1};
  if (/[?？]/.test(trimmed) && (CONFIRMATION_EXACT.has(exact)||exact==='aam')) {
    return {intent:'unclear',extracted:{},confidence:1};
  }
  if (CONFIRMATION_EXACT.has(exact) || (options.language==='ta' && exact==='aam')) {
    return { intent: 'confirmation', extracted: {}, confidence: 0.98 };
  }
  if (REJECTION_EXACT.has(exact)) {
    return { intent: 'rejection', extracted: {}, confidence: 0.98 };
  }

  // Uncertainty takes precedence over action keywords, even with an open proposal.
  const workplace=/(?:कार्यस्थल|कार्यालय|दफ़?्तर|ऑफ़?िस|काम की जगह)/u;
  const targetWorkplace=workplace.test(trimmed)&&(
    /(?:कार्यस्थल|कार्यालय|दफ़?्तर|ऑफ़?िस|काम की जगह)\s*(?:में|पर|को|तक)?\s*(?:ही\s*)?(?:चाहिए|भेज|पहुंचा|पहुँचा|देना|डिलीवरी|मिलना)/u.test(trimmed)
    || /घर\s*(?:के बजाय|की जगह|से हटाकर|की बजाय)/u.test(trimmed)
  );
  const timingChange=/(?:समय|वक़?्त|तारीख)\s*(?:को\s*)?बदल|(?:थोड़ी|कुछ)\s+देर\s+बाद|(?:दूसरे|किसी और)\s+समय/u.test(trimmed);
  if ((targetWorkplace && (extractSlot(trimmed)||extractDayOffset(trimmed)!==null||extractExplicitDate(trimmed)))
     || /(?:समय|तारीख|वक़?्त).{0,14}(?:मत बदल|नहीं बदल|न बदल)|(?:बदलना|भेजना) नहीं/u.test(trimmed)
     || (workplace.test(trimmed)&&/(?: या |अथवा|शायद|तय नहीं|नहीं भेज|मत भेज|नहीं चाहिए|न भेज|पक्का नहीं)/u.test(trimmed))
     || (timingChange && (targetWorkplace || /(?:शायद|मत बदल|नहीं बदल|तय नहीं|पक्का नहीं)/u.test(trimmed)))) {
    return {intent:'unclear',extracted:{},confidence:1};
  }
  const unsure=/\b(?:uncertain|unsure|not sure|maybe|perhaps|undecided|haven['’]?t decided|might|shayad|pakka nahi)\b|शायद|तय नहीं|पक्का नहीं|சந்தேகம்|ஒருவேளை/i.test(trimmed);
  const changeCue=/\b(?:reschedule|change|postpone|deliver|delivery|visit|prepaid|pay|switch|move|cancel|return|retry)\b|डिलीवरी|बदल|रद्द|மாற்ற|ரத்து/i.test(trimmed)
    || !!extractSlot(trimmed)||extractDayOffset(trimmed)!==null||!!extractExplicitDate(trimmed);
  const alternatives=/(?:\b(?:or|either|ya)\b|या फिर| या |அல்லது)/i.test(trimmed);
  const cancellationDenied=/(?:\b(?:never|avoid|not|don't|don’t|won't|no)\b.{0,32}\b(?:cancel\w*|return\w*|rto)\b)|(?:cancel|return|wapas).{0,18}\b(?:mat|nahi|nahin)\b|(?:रद्द|वापस).{0,15}(?:मत|नहीं)|ரத்து.{0,18}(?:வேண்டாம்|இல்லை)/i.test(trimmed);
  // A denial of ordering followed by a separate explicit return command is not a veto.
  if((cancellationDenied && !explicitReturn(trimmed)) || (unsure && (changeCue||options.awaitingConfirmation)) ||
     (alternatives && changeCue) || /(?:keep|leave).{0,20}(?:unchanged|as is)|\b(?:not|don't|avoid)\s+(?:tomorrow|today|morning|evening|afternoon)\b/i.test(trimmed)){
    return {intent:'unclear',extracted:{},confidence:1};
  }
  if (/\b(?:confus\w*|samajh|pata nahi|puriyala|theriyala|doubt)\b|समझ नहीं|उलझन|புரிய|தெரியவில்லை|குழப்ப/i.test(trimmed)
    || (/(?:uncertain|unsure|not sure|maybe|perhaps|shayad|शायद)/i.test(trimmed) && (options.awaitingConfirmation || REFUSAL_PATTERNS.some(p=>p.test(trimmed))))
    || /^(?:yes|ok|okay|confirm|haan|हाँ|ஆம்|சரி)\s*\?/i.test(trimmed)
    || /(?:don['’]?t|do not|never|not|mat|nahi)\s+(?:want to |wish to )?(?:pay|switch|reschedule|change|deliver|update|convert)|(?:pay|prepaid|online|upi).{0,10}(?:nahi|mat karo)|(?:भुगतान|पेमेंट).{0,8}नहीं|(?:கட்டணம்|பணம்).{0,10}வேண்டாம்/i.test(trimmed)) {
    return { intent:'unclear',extracted:{},confidence:1 };
  }

  if (HUMAN_HELP_PATTERNS.some((p) => p.test(trimmed))) {
    return { intent: 'human_assistance', extracted: {}, confidence: 0.92 };
  }

  if (OFF_TOPIC_PATTERNS.some((p) => p.test(trimmed))) {
    return { intent: 'off_topic', extracted: {}, confidence: 0.9 };
  }

  // A clear cancellation request alongside a denial still needs a separate confirmation.
  const requestsReturn = explicitReturn(trimmed);
  if (!requestsReturn && ORDER_NOT_RECOGNIZED_PATTERNS.some((p) => p.test(trimmed))) {
    return {
      intent: 'order_not_recognized',
      extracted: { rtoReason: 'Customer says not ordered' },
      confidence: 0.92,
    };
  }

  if (!requestsReturn && REFUSAL_PATTERNS.some(p=>p.test(trimmed))) {
    return {intent:'unclear',extracted:{},confidence:1};
  }
  if (requestsReturn) {
    return {
      intent: 'delivery_refusal',
      extracted: { rtoReason: 'Customer refused order' },
      confidence: 0.9,
    };
  }

  if (PREPAID_PATTERNS.some((p) => p.test(trimmed))) {
    return { intent: 'cod_to_prepaid', extracted: {}, confidence: 0.92 };
  }

  if (/\b(?:reschedule|reattempt|redeliver|dobara|dubara|another visit|try again|deliver again|another day|marubadi)\b|दोबारा|फिर.{0,20}भेज|மீண்டும்|வேறு நாளில்/.test(trimmed.toLowerCase())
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
    options.collectingAddress || ADDRESS_KEYWORDS.test(trimmed) || LANDMARK_KEYWORDS.test(trimmed)
      || /wrong (?:delivery )?location|mugavari|डिलीवरी की जगह|இடத்தை மாற்ற|(?:புதிய|வேறு|பழைய) இட(?:ம்|த்தி|த்து).{0,32}மாற்ற/i.test(trimmed);
  const pincode = extractPincode(trimmed) ??
    (options.collectingAddress ? /^\D*(\d{4,8})\D*$/.exec(trimmed)?.[1] ?? null : null);
  const line1 = extractAddressLine1(trimmed);
  const raw=extractLandmark(trimmed)?.replace(/\s+(?:pin(?:code)?\s*)?\d{5,6}$/i,'').trim();
  const landmark=raw&&!INSTRUCTION.test(raw)&&!GENERIC.test(raw)?raw:null;
  const city=/(?:^|[,;]\s*)(?:city|शहर|நகரம்)\s*[:=-]?\s*([\p{L}\p{M} ]{2,40})(?=[,;।.]|$)/iu.exec(trimmed)?.[1]?.trim();
  const destination=GENERIC.test(trimmed)||/घर की जगह|पता बदल|मकान बदल|घर बदल|ऑफिस में भेज|(?:ghar|office|home).{0,22}(?:shift|badal|instead)|(?:change|switch|move|deliver|send).{0,24}(?:home|office)|வீட்டிலிருந்து|அலுவலகத்திற்கு/i.test(trimmed);

  const genericRequest=/(?:घर|मकान|दफ्तर|कार्यालय).{0,16}(?:पर भेज|पर डिलीवरी|की बजाय|की जगह|पहुंचा)|(?:office|ghar|maka{1,2}n) (?:par|pe) bhej/i.test(trimmed);
  if (hasAddressSignal || destination || targetWorkplace || genericRequest || city || line1 !== null || landmark !== null) {
    const intent: CustomerIntent =
      landmark !== null && line1 === null && pincode === null
        ? 'landmark_update'
        : 'address_correction';
    return {
      intent,
      extracted: {
        line1,
        ...(city&&!GENERIC.test(city)&&!INSTRUCTION.test(city)?{city}:{}),
        landmark,
        pincode,
      },
      confidence: 0.88,
    };
  }

  return null;
}
