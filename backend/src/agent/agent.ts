import { allowed } from './policy';
import { classifyFastPath } from './fastPath';
import { containsPaymentCredentials, isPromptInjectionAttempt, isOptOutMessage } from './guardrails';
import { detectLanguage } from './language';
import type { LlmGenerateOutput, LlmProvider } from './llmProvider';
import { safeCustomerMessage } from './piiRedactor';
import { plan, type Plan } from './plan';
import { buildAgentSystemPrompt, wrapUntrustedCustomerMessage } from './prompts';
import { ConversationStore, type Session } from './store';
import * as t from './templates';
import { llmAgentDecisionSchema, type TurnResponse } from './types';

import { TmsError } from '../tms/errors';
import { isWriteReflectedInShipment, type WriteBackResult, type WriteBackService } from '../tms/writeback.service';

export interface AgentOptions {
  writer?: Pick<WriteBackService,'execute'>;
  provider?: LlmProvider;
}

function modelInput(s: Session, text: string) {
  const safe = safeCustomerMessage(text,{
    awb:s.awb,customerName:s.customer_name,customerPhone:s.customer_phone,addressLine1:s.address_line1,landmark:s.landmark,city:s.city,
  });
  return {
    systemPrompt: buildAgentSystemPrompt({ language:s.data.language, workflowState:s.workflow_state,
      shipmentSummary:{ cod:s.payment_mode === 'COD' }, pendingActionSummary:null }),
    userMessage: wrapUntrustedCustomerMessage(safe),
  };
}

export class RescueAgent {
  constructor(readonly store: ConversationStore, private readonly options: AgentOptions = {}) {}

  start(shipmentId: number) { return this.store.start(shipmentId); }

  takeOver(id: string, operator: string): TurnResponse {
    return this.store.atomic(() => {
      const s = this.store.load(id);
      if (!operator.trim()) throw new Error('Operator required');
      if (['closed','resolved','opted_out'].includes(s.workflow_state)) return this.store.response(s);
      s.data.pendingConfirmation = null;
      s.data.draft = {};
      s.data.turnCount++;
      this.store.db.prepare('UPDATE conversations SET assigned_agent=? WHERE id=? AND tenant_id=?')
        .run(operator,id,this.store.tenant);
      return this.store.save(s,'human_takeover');
    });
  }

  resume(id: string, operator: string): TurnResponse {
    return this.store.atomic(() => {
      const s = this.store.load(id);
      if (s.workflow_state !== 'human_takeover') return this.store.response(s);
      if (this.store.optedOut(s.customer_phone)) return this.store.stop(s);
      const released = this.store.db.prepare(`UPDATE conversations SET assigned_agent=NULL
        WHERE tenant_id=? AND id=? AND assigned_agent=?`).run(this.store.tenant,id,operator);
      if (!released.changes) throw new Error('Conversation assigned to another operator');
      s.data.turnCount++;
      return this.store.save(s,'awaiting_customer');
    });
  }

  async receive(id: string, text: string, externalId?: string): Promise<TurnResponse> {
    const store = this.store;
    const incoming = store.atomic(() => {
      const s = store.load(id);
      if (externalId && store.db.prepare('SELECT 1 FROM messages WHERE conversation_id=? AND external_message_id=?')
        .get(id,externalId)) return store.response(s);
      const sensitive = containsPaymentCredentials(text);
      const injection = isPromptInjectionAttempt(text);
      const stop = isOptOutMessage(text);
      s.data.language = detectLanguage(text,s.data.language);
      store.record(s,'customer',sensitive || injection ? '[FILTERED]' : text,externalId);
      if (s.workflow_state === 'opted_out') return store.response(s);
      if (stop || store.optedOut(s.customer_phone)) return store.stop(s);
      if (!['awaiting_customer','awaiting_confirmation','collecting_details'].includes(s.workflow_state)) {
        return store.response(s);
      }
      s.data.turnCount++;
      if (sensitive || injection) {
        s.data.pendingConfirmation = null;
        s.data.draft = {};
        return store.save(s,'collecting_details',sensitive ? t.buildPaymentCredentialWarning(s.data.language)
          : t.buildRedirectReply(s.data.language));
      }
      const local = classifyFastPath(text,{
        language:s.data.language,
        awaitingConfirmation:s.workflow_state === 'awaiting_confirmation',
        collectingAddress:['address_correction','landmark_update'].includes(s.data.lastIntent ?? '')
          || (s.data.turnCount === 1 && s.reason_code === 'ADDRESS_ISSUE'),
        referenceNow:store.clock(),
      });
      if (local) {
        const response = this.apply(s,plan(s,local,true,store.clock()));
        return response.workflow_state === 'executing_action' ? { confirmed:s } : response;
      }
      s.data.pendingConfirmation = null;
      store.save(s,'collecting_details');
      return s;
    });
    if ('confirmed' in incoming) return this.execute(incoming.confirmed);
    if ('messages' in incoming) {
      if (incoming.workflow_state === 'opted_out' && isOptOutMessage(text)) await this.syncOptOut(id);
      return incoming;
    }
    return this.fallback(incoming,text);
  }

  async syncOptOut(id: string): Promise<void> {
    const { store } = this;
    const s = store.load(id);
    const writer = this.options.writer;
    if (!writer || !store.db.prepare(`SELECT 1 FROM customer_opt_outs
      WHERE tenant_id=? AND conversation_id=? AND tms_synced=0`).get(store.tenant,id)) return;
    try {
      const result = await writer.execute({ tenantId:store.tenant, ndrShipmentId:s.id,
        conversationId:id, awb:s.awb, actionType:'opt_out', payload:{}, canDispatch:() => true });
      if (result.status !== 'escalated_human_review' && result.response?.awb === s.awb && result.response.opted_out) {
        store.db.prepare('UPDATE customer_opt_outs SET tms_synced=1 WHERE tenant_id=? AND conversation_id=?')
          .run(store.tenant,id);
      }
    } catch {
      // Local suppression is durable. Leave tms_synced=0 for explicit retry.
    }
  }

  private async execute(s: Session): Promise<TurnResponse> {
    const { store } = this;
    const pending = s.data.pendingConfirmation;
    if (!pending || pending.actionType === 'opt_out') throw new Error('Invalid pending action');
    const { actionType, payload, summary } = pending;
    let result: WriteBackResult | undefined;
    let invalidPin = false;
    try {
      result = await this.options.writer?.execute({
        tenantId:store.tenant, ndrShipmentId:s.id, conversationId:s.conversation_id,
        awb:s.awb, actionType, payload,
        canDispatch: () => {
          const live = store.load(s.conversation_id);
          return !store.optedOut(live.customer_phone) && allowed(store.db,store.tenant,live,actionType) && live.workflow_state === 'executing_action' && live.data.turnCount === s.data.turnCount;
        },
      });
    } catch (error) {
      invalidPin = actionType === 'address_update' && error instanceof TmsError && error.kind === 'validation';
    }
    return store.atomic(() => {
      const current = store.load(s.conversation_id);
      if (current.workflow_state !== 'executing_action' || current.data.turnCount !== s.data.turnCount) return store.response(current);
      const d = current.data;
      d.pendingConfirmation = null;
      if (invalidPin) {
        const pin = d.draft.pincode ?? '';
        delete d.draft.pincode;
        return store.save(current,'collecting_details',t.buildInvalidPincodeReply(d.language,pin,'unserviceable'));
      }
      const response = result?.response;
      const link = response?.payment_link;
      if (!response || response.awb !== s.awb || result?.status === 'escalated_human_review'
          || !isWriteReflectedInShipment(actionType,payload,response)
          || (actionType === 'payment_mode' && (!link || !/^https:\/\/[^\s]+$/i.test(link)))) {
        return store.save(current,'escalated',t.buildEscalationReply(d.language,'uncertain'));
      }
      d.draft = {};
      return store.save(current,'resolved',t.buildVerifiedSuccessReply(d.language,actionType,
        actionType === 'payment_mode' ? link! : summary), actionType === 'payment_mode' ? 'prepaid' : actionType);
    });
  }

  private apply(s: Session, next: Plan) {
    if (next.state!=='closed' && !allowed(this.store.db,this.store.tenant,s,s.data.pendingConfirmation?.actionType)) {
      s.data.pendingConfirmation = null;
      return this.store.save(s,'escalated',t.buildEscalationReply(s.data.language,'human'));
    }
    return this.store.save(s,next.state,next.text,next.outcome);
  }

  private async fallback(snapshot: Session, text: string): Promise<TurnResponse> {
    const provider = this.options.provider;
    const store = this.store;
    let result: LlmGenerateOutput | undefined;
    try {
      result = await provider?.generateDecision({...modelInput(snapshot,text),current:()=>{
        const latest=store.load(snapshot.conversation_id);
        return latest.workflow_state==='collecting_details' && latest.data.turnCount===snapshot.data.turnCount &&
          !store.optedOut(latest.customer_phone);
      }});
    } catch {
      // Never log the request, provider error body or untrusted model text.
    }
    return store.atomic(() => {
      const s = store.load(snapshot.conversation_id);
      if (result) {
        const u = result.usage;
        store.db.prepare(`INSERT INTO llm_usage_logs
          (tenant_id,conversation_id,ndr_shipment_id,provider,model,purpose,input_tokens,output_tokens,
           cost_usd,cost_inr,latency_ms,created_at) VALUES (?,?,?,?,?,'intent',?,?,?,?,?,?)`)
          .run(store.tenant,s.conversation_id,s.id,u.provider,u.model,u.inputTokens,u.outputTokens,
            u.costUsd,u.costInr,u.latencyMs,store.clock().toISOString());
      }
      if (s.data.turnCount !== snapshot.data.turnCount || s.workflow_state !== 'collecting_details' || store.optedOut(s.customer_phone)) {
        return store.response(s);
      }
      const parsed = llmAgentDecisionSchema.safeParse(result?.decision);
      // Payment needs independent customer evidence. A delivery enquiry alone is insufficient.
      const paymentRequest=/\b(?:pay|payment|prepay|digital|online|advance|cashless|kattanum|paisa|paise)\b|help with cash|पैसे|भुगतान|नकदी|पैसा|செலுத்த|கட்ட|முன்பணம்/i.test(text);
      const timingRequest=/\b(?:again|another|later|visit|time|day|week|missed|instead|waqt|phir|baad|din|neram|appuram|nerathula|marubadi)\b|फिर|समय|दिन|बाद|दोबारा|वक़?्त|घंट|देर|तारीख|अगली बार|நேர|தள்ளி|பின்னர்|பிறகு|அப்புறம்|நாள|மறுபடி|மீண்டும்/i.test(text);
      const hindiTimeOnly=/(?:समय|देर|घंट|तारीख|वक़?्त)/u.test(text)&&!/(?:जगह|स्थान|पता|मंज़िल)/u.test(text);
      if(parsed.success && ((parsed.data.intent==='cod_to_prepaid'&&!paymentRequest)
          || (['address_correction','landmark_update'].includes(parsed.data.intent)&&hindiTimeOnly)
          || (parsed.data.intent==='reattempt_scheduling'&&!timingRequest)
          || ['unclear','delivery_refusal','rto_confirmation','order_not_recognized'].includes(parsed.data.intent)
          || /\b(?:unsure|uncertain|maybe|perhaps|not sure|shayad)\b|शायद|சந்தேகம்/i.test(text))){
        return this.apply(s,plan(s,{intent:'unclear',confidence:1,extracted:{}},true,store.clock()));
      }
      if (!parsed.success || parsed.data.confidence < 0.8 ||
          ['confirmation','rejection','opt_out','abusive'].includes(parsed.data.intent)) {
        return store.save(s,'escalated',t.buildEscalationReply(s.data.language,provider ? 'uncertain' : 'no_llm'));
      }
      // Model text is never sent to the customer. Local templates control all replies.
      return this.apply(s,plan(s,parsed.data,false,store.clock()));
    });
  }
}
