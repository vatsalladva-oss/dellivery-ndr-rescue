export interface PiiContext {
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

  let text = inputText.replace(INJECTION_DELIMITER_REGEX, '[FILTERED_TAG]');

  // 1. Replace known structured PII values verbatim if echoed in free text.
  if (context.customerPhone && context.customerPhone.trim().length >= 6) {
    const phonePattern = new RegExp(escapeRegExp(context.customerPhone.trim()), 'gi');
    if (phonePattern.test(text)) {
      text = text.replace(phonePattern, (match) => store('PHONE', match));
    }
  }
  if (context.customerName && context.customerName.trim().length >= 2) {
    const namePattern = new RegExp(escapeRegExp(context.customerName.trim()), 'gi');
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

  return {
    redactedText: text,
    placeholders,
    piiDetected,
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
