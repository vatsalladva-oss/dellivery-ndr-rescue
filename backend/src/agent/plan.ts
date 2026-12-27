import type { Session } from './store';
import type { FastPathResult } from './fastPath';
import type { PendingConfirmation, WorkflowState } from './types';
import * as t from './templates';
import { addDaysToDateString, getIstDateString, isValidSixDigitPincode, validateReattemptDateAndSlot } from './guardrails';

export interface Plan { state: WorkflowState; text?: string; outcome?: string }

// Only the exact local classifier may authorize a previously presented payload.
export function plan(s: Session, decision: FastPathResult, local: boolean, now: Date): Plan {
  const d = s.data;
  const lang = d.language;
  const pending = d.pendingConfirmation;
  const { intent, extracted: x } = decision;
  const collect = (text: string): Plan => ({ state: 'collecting_details', text });
  const propose = (actionType: PendingConfirmation['actionType'], payload: PendingConfirmation['payload'],
    summary: string): Plan => {
    d.pendingConfirmation = { actionType, payload, summary, boundAt: now.toISOString() };
    return { state: 'awaiting_confirmation', text: t.buildConfirmationPrompt(lang, summary) };
  };
  if (local && intent === 'confirmation' && s.workflow_state === 'awaiting_confirmation' && pending) {
    if (pending.actionType === 'reattempt' && 'date' in pending.payload) {
      const check = validateReattemptDateAndSlot(pending.payload.date,pending.payload.slot,now);
      if (!check.valid) {
        d.pendingConfirmation = null;
        d.draft = {};
        return collect(t.buildInvalidReattemptReply(lang,check.reason ?? 'missing_details'));
      }
    }
    return { state: 'executing_action' };
  }
  d.pendingConfirmation = null;
  const address = intent === 'address_correction' || intent === 'landmark_update';
  const previousAddress = d.lastIntent === 'address_correction' || d.lastIntent === 'landmark_update';
  if (intent !== d.lastIntent && !(address && previousAddress)) d.draft = {};
  d.lastIntent = intent;
  const draft = d.draft;
  switch (intent) {
    case 'rejection':
      d.draft = {};
      return collect(t.buildRejectionReply(lang));
    case 'reattempt_scheduling': {
      // Only user details recognized by local parsing may become a dated proposal.
      if (!local) return collect(t.buildInvalidReattemptReply(lang,'missing_details'));
      if (x.date) draft.date = x.date;
      else if (x.dayOffset != null) draft.date = addDaysToDateString(getIstDateString(now),x.dayOffset);
      if (x.slot) draft.slot = x.slot;
      const check = validateReattemptDateAndSlot(draft.date,draft.slot,now);
      if (!check.valid || !draft.date || !draft.slot) {
        if (check.reason !== 'invalid_slot') delete draft.date;
        return collect(t.buildInvalidReattemptReply(lang,
          !draft.date && check.reason === 'invalid_date_format' ? 'missing_details' : check.reason ?? 'missing_details'));
      }
      const label = t.pick(lang,{ en:'Redelivery', hi:'दोबारा डिलीवरी', hinglish:'Dobara delivery', ta:'மீண்டும் டெலிவரி' });
      const slot = t.pick(lang,{
        en: draft.slot, hi: { morning:'सुबह', afternoon:'दोपहर', evening:'शाम' }[draft.slot],
        hinglish: { morning:'subah', afternoon:'dopahar', evening:'shaam' }[draft.slot],
        ta: { morning:'காலை', afternoon:'மதியம்', evening:'மாலை' }[draft.slot],
      });
      return propose('reattempt',{ date:draft.date, slot:draft.slot },[label,draft.date,slot].join(' '));
    }
    case 'address_correction':
    case 'landmark_update': {
      // A fresh, generic correction must not re-offer an earlier address by accident.
      if (!x.line1 && !x.landmark && !x.city && !x.pincode && pending?.actionType==='address_update') {
        delete draft.line1;
        delete draft.landmark;
        delete draft.pincode;
        delete draft.city;
      }
      for (const key of ['line1','landmark','pincode','city'] as const) {
        if (local && x[key]?.trim()) draft[key] = x[key]!.trim();
      }
      const { line1, landmark, pincode } = draft;
      if (pincode && !isValidSixDigitPincode(pincode)) {
        delete draft.pincode;
        return collect(t.buildInvalidPincodeReply(lang,pincode,'format'));
      }
      if (!line1 || !landmark || !pincode) {
        return collect(t.buildMissingAddressDetailsReply(lang,
          (['line1','landmark','pincode'] as const).filter(k => !draft[k])));
      }
      const label = t.pick(lang,{ en:'Update address', hi:'पता बदलें', hinglish:'Pata badlein', ta:'முகவரியை மாற்றவும்' });
      return propose('address_update',{ line1,landmark,pincode,city:draft.city??s.city },
        label);
    }
    case 'cod_to_prepaid':
      if (s.payment_mode !== 'COD') return collect(t.buildClarificationReply(lang));
      return propose('payment_mode',{ mode:'prepaid' },t.pick(lang,{
        en:'Switch COD to prepaid and request a payment link', hi:'COD से प्रीपेड में बदलें और भुगतान लिंक मंगाएँ',
        hinglish:'COD se prepaid karein aur payment link mangayein', ta:'முன்பண முறைக்கு மாற்றி கட்டண இணைப்பைக் கோரவும்',
      }));
    case 'order_not_recognized':
      if (!d.refusalClarified) {
        d.refusalClarified = true;
        return collect(t.buildOrderNotRecognizedReply(lang));
      }
      return collect(t.buildClarificationReply(lang));
    case 'delivery_refusal':
    case 'rto_confirmation':
      if (!local) return collect(t.buildClarificationReply(lang));
      return propose('rto',{ reason: 'Customer confirmed return' },t.pick(lang,{
        en:'Cancel and return this order to the sender', hi:'ऑर्डर रद्द कर वापस भेजें',
        hinglish:'Order cancel karke wapas bhejein', ta:'ஆர்டரை ரத்து செய்து திருப்பி அனுப்பவும்',
      }));
    case 'human_assistance': return { state:'escalated', text:t.buildEscalationReply(lang,'human') };
    case 'abusive': return { state:'closed', outcome:'close_politely', text:t.buildAbuseClose(lang) };
    case 'refund_or_discount': return collect(t.buildNoPromiseReply(lang));
    case 'off_topic': return collect(t.buildRedirectReply(lang));
    default: return collect(t.buildClarificationReply(lang));
  }
}
