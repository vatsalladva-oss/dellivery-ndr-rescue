import {tamilContext} from './tamilContext'
export interface PiiContext {
  city?: string;
  awb?: string;
  customerName?: string;
  customerPhone?: string;
  addressLine1?: string;
  landmark?: string | null;
}

export interface RedactionResult {
  redactedText: string;
  placeholders: Map<string, string>;
  piiDetected: boolean;
}

const PHONE_REGEX = /(?<!\d)(?:\+?91[\s-]?)?[6-9]\d{9}(?!\d)/g;
const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z]{2,}\b/gi;
const CARD_LIKE_REGEX = /(?<!\d)(?:\d[ -]?){13,19}(?!\d)/g;
const OTP_CONTEXT_REGEX = /\b(otp|cvv|pin)\s*[:=\-]?\s*(\d{3,6})\b/gi;
const BEARER_REGEX = /Bearer\s+[A-Za-z0-9._~+/-]+=*/gi;
const SECRET_KV_REGEX =
  /\b(api[_-]?key|tms[_-]?api[_-]?key|llm[_-]?api[_-]?key|secret|token|password)\s*[:=]\s*[^\s,"';}&]+/gi;

// Common street/house address patterns inside free text (English, Hindi/Hinglish hints).
const FREE_TEXT_ADDRESS_REGEX =
  /\b(?:flat|house|h\.?\s*no\.?|plot|apt|apartment|door|shop|room|floor|villa)\s*[#:.\-]?\s*[A-Za-z0-9\/-]+(?:,\s*[^,.;\n]{2,40}){0,3}/gi;

// Strip prompt-control markers that untrusted user text might inject.
const INJECTION_DELIMITER_REGEX = /<\/?\s*(?:system|assistant|developer|customer_message|instruction)\b[^>]*>/gi;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function redactPiiForLlm(
  inputText: string,
  context: PiiContext = {},
): RedactionResult {
  return redactText(inputText,context,false);
}

// Operations validates ISO dates after masking. Never preserve numeric spans for the provider.
export function redactForOps(inputText:string,context:PiiContext):string {
  return redactText(inputText,context,true).redactedText;
}

function redactText(inputText:string,context:PiiContext,display:boolean):RedactionResult {
  const placeholders = new Map<string, string>();
  let piiDetected = false;
  let counter = 0;

  const store = (label: string, original: string): string => {
    piiDetected = true;
    counter += 1;
    const token = `[${label}_${counter}]`;
    placeholders.set(token, original);
    return token;
  };

  let text = inputText.normalize('NFKC').replace(INJECTION_DELIMITER_REGEX, '[FILTERED_TAG]');
  if (context.awb) text=text.replace(new RegExp(escapeRegExp(context.awb.normalize('NFKC')),'giu'), '[PRIVATE]');

  // 1. Replace known structured PII values verbatim if echoed in free text.
  if (context.customerPhone && context.customerPhone.trim().length >= 6) {
    const phonePattern = new RegExp(escapeRegExp(context.customerPhone.trim()), 'gi');
    if (phonePattern.test(text)) {
      text = text.replace(phonePattern, (match) => store('PHONE', match));
    }
  }
  if (context.customerName?.trim()) {
    const namePattern = new RegExp(context.customerName.normalize('NFKC').trim().split(/\s+/).map(escapeRegExp).join('\\s+'), 'giu');
    if (namePattern.test(text)) {
      text = text.replace(namePattern, (match) => store('CUSTOMER_NAME', match));
    }
  }
  if (context.addressLine1 && context.addressLine1.trim().length >= 4) {
    const addrPattern = new RegExp(escapeRegExp(context.addressLine1.trim()), 'gi');
    if (addrPattern.test(text)) {
      text = text.replace(addrPattern, (match) => store('ADDRESS', match));
    }
  }
  if (context.landmark && context.landmark.trim().length >= 3) {
    const landmarkPattern = new RegExp(escapeRegExp(context.landmark.trim()), 'gi');
    if (landmarkPattern.test(text)) {
      text = text.replace(landmarkPattern, (match) => store('LANDMARK', match));
    }
  }

  // 2. Redact free-text secrets, payment credentials, phone numbers, emails, and street addresses.
  text = text.replace(BEARER_REGEX, () => {
    piiDetected = true;
    return '[REDACTED_SECRET]';
  });
  text = text.replace(SECRET_KV_REGEX, (_match, key: string) => {
    piiDetected = true;
    return `${key}=[REDACTED_SECRET]`;
  });
  text = text.replace(OTP_CONTEXT_REGEX, (_match, label: string) => {
    piiDetected = true;
    return `${label}: [REDACTED_CREDENTIAL]`;
  });
  text = text.replace(CARD_LIKE_REGEX, () => {
    piiDetected = true;
    return '[REDACTED_CARD]';
  });
  text = text.replace(PHONE_REGEX, (match) => store('PHONE', match));
  text = text.replace(EMAIL_REGEX, (match) => store('EMAIL', match));
  text = text.replace(FREE_TEXT_ADDRESS_REGEX, (match) => store('ADDRESS', match));
  // A complete generic change request contains no address value. All other
  // "my address" clauses still go through the private-span rule below.
  if(!display)text=text.replace(/^\s*என்\s+முகவரியை\s+(மாற்றவும்|மாற்றுங்கள்|மாற்றுங்க|மாத்துங்க)\s*[.!?]?\s*$/u,'முகவரியை $1');

  text=text.replace(/\[(?:PHONE|EMAIL|ADDRESS|CUSTOMER_NAME|LANDMARK)_\d+\]|[^\[\]]+/gu, chunk=>chunk.startsWith('[')?chunk:chunk.replace(/(?:\b(?:name is|my name|recipient|name|awb|tracking(?: id)?|shipment id|address is|deliver to|mera naam|en peyar)\b|मेरा नाम|मेरा पता|என் பெயர்|என் முகவரி)\s*[:=#-]?\s*[^,;.!?।\n]+/giu,'[PRIVATE]')
    .replace(/\S+@\S+|\+?\p{N}(?:[\s().-]*\p{N}){2,}|(?:\b(?:sk-|AIza|AKIA)[\w-]+)|[\p{L}\p{N}_-]*\p{N}[\p{L}\p{N}_-]*/gu,
      value=>display&&/^\d{4}-\d{2}-\d{2}$/.test(value)?value:'[PRIVATE]')
    .replace(/[^,;.!?।\n]*(?:\b(?:street|road|lane|avenue|marg|nagar|colony|sector|building|gali|salai)\b|गली|मकान|सड़क|தெரு|சாலை)[^,;.!?।\n]*/giu,'[PRIVATE]'));
  return {
    redactedText: text,
    placeholders,
    piiDetected: piiDetected || text.includes('[PRIVATE]'),
  };
}

export function rehydratePlaceholders(
  text: string,
  placeholders: Map<string, string>,
): string {
  let output = text;
  for (const [token, original] of placeholders.entries()) {
    output = output.split(token).join(original);
  }
  return output;
}

/**
 * Produces a strictly non-PII summary of an NDR shipment safe to include in third-party LLM prompts.
 */
export function buildSafeLlmShipmentSummary(shipment: {
  brand: string;
  reason_code: string;
  courier_remark: string | null;
  attempt_no: number;
  payment_mode: string;
  cod_amount: number;
  city: string;
  pincode: string;
}): Record<string, unknown> {
  return {
    brand: shipment.brand,
    reason_code: shipment.reason_code,
    courier_remark: shipment.courier_remark ?? 'Not specified',
    attempt_no: shipment.attempt_no,
    payment_mode: shipment.payment_mode,
    cod_amount: shipment.cod_amount,
    city: shipment.city,
    pincode_length: shipment.pincode.length,
    customer_name: '[CUSTOMER]',
    customer_phone: '[REDACTED]',
    address_line1: '[REDACTED]',
  };
}

// Regex redaction alone cannot recognize every new address. Only transmit
// delivery vocabulary, never arbitrary free text or the pending payload.
const vocabulary = new Set((
  // Generic timing, destination and modal words only. Names and street spans are
  // masked before this projection, even when they overlap an approved word.
  'मेरे हमें हमारे आपका आप कृपया थोड़ी थोड़ा देर देरी बाद बाद में अभी पहले आगे अगले अगली घंटे घंटा दिन तारीख वक्त वक़्त समय अवधि दूसरा दूसरे अलग सुविधाजनक वैकल्पिक विकल्प बदलकर बदलाव रखा रख रखिए सकते सकती सके सकेंगे संभव होगा होगी जाए जाएगा आए आएँ आना उपलब्ध अनुपस्थित बाहर हूँ था थी थे लौटने तक के बीच दौरान जब तब इस बार बार फिर नया नई पुरानी पुराने पुराना सही जानकारी बदलनी बदलना बदलें बदल दीजिए दीजिये कर किया करने भेजें भेजना भेजिए पहुँचाना पहुंचाना पहुँचाने पहुंचाने पहुँचे आना लेना मिलना चाहिए चाहते चाहता चाहती सामान पार्सल पैकेट डिलीवरी वितरण डिलिवरी घर बजाय जगह काम दफ्तर दफ़्तर ऑफिस ऑफ़िस कार्यालय कार्यस्थल कार्यस्थल पर कंपनी में से वहीं वहाँ यहां यहाँ अब दूसरी चाहिए जरूरत ज़रूरत है नहीं न मत तय अनिश्चित शायद या अभी केवल बाद वाली वाला सुविधा अनुसार पाऊँगा आने देना ले सकूँ बार और कहाँ किस कब कुछ ज़रा जरा भी उपलब्धता ' +
  'பழைய புதிய இடம் இடத்திற்கு இடத்தில் இடத்தை போகிறது செல்ல சரியான தவறான மாற்றவும் அனுப்ப இடத்துக்கு அலுவலகத்திற்கு வீட்டிற்கு முகவரியை மாற்றுங்கள் மாறிவிட்டது அனுப்புங்கள் அனுப்பவேண்டும் ' +
  'unsure maybe uncertain confused understand what why how when where should which about for from to in on at of by and but or if only still just too now yet never without cannot sure cancel return keep stop did does until before rather than dont want take sender pay paid payment refund discount price charged cost less reimburse credited account available courier earlier different schedule move push delay visit bring try received receive missing missed decline clarify unsure arrangements collect possible arrange consent authorize unclear unsure tomorrow wait postpone ' +
  'mera meri mere mereko main maine is iss yeh ye ka ki ke ko se par aur ya nahi nahin na mat samajh aa raha rahi ab kya karna karni karo chahata chahta chahti pehle hi baad mein waqt ke liye badal galat sahi nakad bina nahi wapas dena bhejna phir chahiye samajh mushkil pareshan lena lena hoga sakta sakti hoon tha mil sakta kabhi kyun ' +
  'मैं इस मेरा मेरी क्या कैसे कब या और अभी तो फिर से में को के लिए की ही कोई नहीं मत न हाँ पहले बाद वापस करना करनी चाहता चाहती समझ आ रहा है मुझे नकदी डिजिटल तरीके जमा भुगतान स्वीकार रद्द रकम दाम कम जगह बदल समय दिन किसी और कल आज था भेज नहीं चाहिए देना लेना सामान कृपया मिल सकता हैं ' +
  'என் எனக்கு இந்த நான் இல்லை அல்ல அதை வேண்டாம் வேண்டும் கூடாது முடியாது என்ன எப்படி எப்போது வேறு நாளில் நாளை மறுபடியும் வர செலுத்திய வாங்கிய பொருளுக்காக கணக்கில் பணத்தை திருப்பி கொடுக்க பொருள் கட்ட கையில் முன்னரே விரும்புகிறேன் வருவதற்கு இணையம் வழியாகக் புரியவில்லை வேண்டும் செய்ய மாற்ற மட்டும் நேரம் வரும் கொஞ்சம் தெரியவில்லை தவறு ' +
  'enakku ennaku panam kaasu puriyala vendam vendaam illa illai venum eppo epdi enna panna pannunga pannatheenga munnaadi thiruppi kudunga kattanum naalai vaanga vera neram mudiyala marubadi ' +
  'i we my this it was is a the be can could would you please do dont not no need want help with ' +
  'package parcel shipment order purchase delivery deliver again another later time day next week ' +
  'available unavailable home office away missed visit come change update wrong location moved ' +
  'pay cash money short digital instead online send back refuse keep accept collect pickup ' +
  'soon urgent today tomorrow morning evening afternoon after before redelivery retry postpone ' +
  'mujhe paisa paise nahi hain hai kal aaj ghar bhejo chahiye dubara kab milega delivery ' +
  'मुझे पैसे नहीं हैं घर फिर भेजो आएगा कब ऑर्डर डिलीवरी பணம் இல்லை வீட்டில் மீண்டும் அனுப்பவும்'
).split(' '));

export function safeCustomerMessage(text:string, context:PiiContext):string {
  const {redactedText}=redactPiiForLlm(text,context);
  // Never release arbitrary strings. Keep punctuation, clause order and explicit gaps.
  if (/[\p{Cf}\p{Cs}]|https?:|(?:password|passcode|secret|api[ _-]?key|bearer|cvv|otp|card number|bank account|pin code|पासवर्ड|கடவுச்சொல்)|\b(?:token|credentials?|pin|iban|ifsc|upi id|access key)\b|(?:AIza|sk-)[\w-]{6,}/iu.test(text.normalize('NFKC'))) throw Error('Private input');
  const normalized=redactedText.toLowerCase().replace(/don['’]t/g,'do not').replace(/can['’]t/g,'cannot')
    .replace(/won['’]t/g,'will not').replace(/isn['’]t/g,'is not')
    .replace(/(?:didn|doesn|wouldn|shouldn|couldn)['’]t/g,'not');
  const identity=new Set([context.customerName,context.addressLine1,context.landmark,context.city]
    .flatMap(value=>value?.normalize('NFKC').toLowerCase().match(/[\p{L}\p{M}]+/gu)??[]));
  const parts=normalized.match(/\[[^\]]*\]|[\p{L}\p{M}]+|[.,?!;।]/gu)??[];
  let known=0,unknown=0;
  const safe=parts.map(word=>{
    if (word.startsWith('[')||identity.has(word)) return '[PRIVATE]';
    if (/^[.,?!;।]$/.test(word)) return word;
    if (vocabulary.has(word)) {known++; return word;}
    const label=tamilContext(word);
    if(label){known++;return label;}
    unknown++;
    return '[UNKNOWN]';
  }).join(' ').replace(/(?:\[UNKNOWN\] ){2,}/g,'[UNKNOWN] ');
  if(known<2 || unknown>known) throw Error('Insufficient safe context');
  return safe;
}
