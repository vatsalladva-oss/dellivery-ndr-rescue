import {seal,openField} from '../privacy';
import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { normalizePreferredLanguage } from './language';
import { buildOptOutConfirmation, buildGreeting, buildConfirmationPrompt, buildReminderMessage } from './templates';
import { mapWorkflowStateToStatus, type ConversationStateData, type TurnResponse, type WorkflowState } from './types';

import { phoneKey } from '../utils/phone';

interface Shipment {
  id: number;
  awb: string;
  brand: string;
  reason_code: string;
  cod_amount: number;
  payment_mode: string;
  preferred_language: string | null;
  customer_name: string;
  customer_phone: string;
  address_line1: string;
  landmark: string | null;
  city: string;
  local_status: string;
}

export interface Session extends Shipment {
  channel: 'whatsapp' | 'eval';
  conversation_id: string;
  workflow_state: WorkflowState;
  data: ConversationStateData;
}

export class ConversationStore {
  constructor(readonly db: Database.Database, readonly tenant: string,
    readonly clock: () => Date = () => new Date(), readonly delayMs = 30 * 60_000,
    readonly channel: 'whatsapp' | 'eval' = 'whatsapp') {}

  atomic<T>(fn: () => T): T {
    return this.db.transaction(fn).immediate();
  }

  // Startup only. A crash may have occurred after dispatch. Never retry blindly.
  recoverInterrupted(): number {
    return this.atomic(() => {
      const rows = this.db.prepare(`SELECT id FROM conversations WHERE tenant_id=?
        AND channel=? AND workflow_state='executing_action'`).all(this.tenant,this.channel) as {id:string}[];
      for (const row of rows) {
        const s = this.load(row.id);
        s.data.pendingConfirmation = null;
        this.save(s,'escalated');
      }
      return rows.length;
    });
  }

  optedOut(phone: string): boolean {
    const key = phoneKey(phone);
    return Boolean(this.db.prepare('SELECT 1 FROM customer_opt_outs WHERE tenant_id=? AND customer_phone IN (?,?)')
      .get(this.tenant,key,phone));
  }

  stop(s: Session): TurnResponse {
    const now = this.clock().toISOString();
    const phone = s.customer_phone;
    const key = phoneKey(phone);
    const existing = this.optedOut(phone);
    const first = this.db.prepare(`INSERT OR IGNORE INTO customer_opt_outs
      (tenant_id,customer_phone,awb,ndr_shipment_id,conversation_id,reason,opted_out_at)
      VALUES (?,?,?,?,?,'STOP',?)`).run(this.tenant,key,s.awb,s.id,s.conversation_id,now);
    const others = this.db.prepare(`SELECT c.id,n.customer_phone FROM conversations c
      JOIN ndr_shipments n ON c.ndr_shipment_id=n.id AND n.tenant_id=c.tenant_id
      WHERE c.tenant_id=? AND c.channel=? AND c.id<>? AND c.state_json IS NOT NULL
      AND c.status NOT IN ('closed','resolved','opted_out')`).all(this.tenant,this.channel,s.conversation_id) as
      { id:string; customer_phone:string }[];
    for (const row of others) {
      if (phoneKey(row.customer_phone) === key) this.suppress(this.load(row.id));
    }
    if (!existing && first.changes === 1) {
      s.data.pendingConfirmation = null;
      s.data.draft = {};
      s.data.optOutAckSent = true;
      return this.save(s,'opted_out',buildOptOutConfirmation(s.data.language),'opt_out');
    }
    return this.suppress(s);
  }

  private suppress(s: Session) {
    s.data.pendingConfirmation = null;
    s.data.draft = {};
    return this.save(s,'opted_out',undefined,'opt_out');
  }

  start(shipmentId: number): TurnResponse {
    return this.atomic(() => {
      const shipment = this.db.prepare('SELECT * FROM ndr_shipments WHERE tenant_id=? AND id=?')
        .get(this.tenant, shipmentId) as Shipment | undefined;
      if (!shipment) throw new Error('Unknown shipment');
      const prior = this.db.prepare(`SELECT id FROM conversations WHERE tenant_id=? AND ndr_shipment_id=?
        AND channel=? ORDER BY rowid DESC LIMIT 1`).get(this.tenant, shipmentId,this.channel) as { id: string } | undefined;
      if (prior) return this.response(this.load(prior.id));
      if (shipment.local_status !== 'open') throw new Error('Shipment is not open');
      const id = randomUUID();
      const now = this.clock().toISOString();
      const language = normalizePreferredLanguage(shipment.preferred_language);
      const data: ConversationStateData = {
        language, turnCount: 0, reminderCount: 0, draft: {}, pendingConfirmation: null,
      };
      this.db.prepare(`INSERT INTO conversations
        (id,tenant_id,ndr_shipment_id,awb,started_at,created_at,updated_at,state_json,channel,is_eval)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(id,this.tenant,shipmentId,shipment.awb,now,now,now,
          seal(this.db,'state:'+id,JSON.stringify(data)),this.channel,Number(this.channel === 'eval'));
      const session = this.load(id);
      if (this.optedOut(session.customer_phone)) return this.suppress(session);
      return this.save(session, 'awaiting_customer', buildGreeting(language, {
        brand: shipment.brand, reasonCode: shipment.reason_code, codAmount: shipment.cod_amount,
      }));
    });
  }

  load(id: string): Session {
    const row = this.db.prepare(`SELECT n.*, c.channel, c.id AS conversation_id, c.workflow_state,c.state_json
      FROM conversations c JOIN ndr_shipments n ON n.id=c.ndr_shipment_id AND n.tenant_id=c.tenant_id
      WHERE c.tenant_id=? AND c.id=? AND c.channel=?`).get(this.tenant,id,this.channel) as
      (Shipment & { channel: Session['channel']; conversation_id: string; workflow_state: WorkflowState; state_json: string }) | undefined;
    if (!row?.state_json) throw new Error('Unknown agent conversation');
    const scope=this.tenant+':'+row.awb;
    return { ...row,customer_name:openField(this.db,'name:'+scope,row.customer_name),
      address_line1:openField(this.db,'street:'+scope,row.address_line1),
      landmark:row.landmark&&openField(this.db,'landmark:'+scope,row.landmark),
      data: JSON.parse(openField(this.db,'state:'+row.conversation_id,row.state_json)) };
  }

  record(s: Session, role: 'customer' | 'agent', text: string, externalId?: string): void {
    this.db.prepare(`INSERT INTO messages
      (conversation_id,sender_role,text,language,external_message_id,created_at) VALUES (?,?,?,?,?,?)`)
      .run(s.conversation_id,role,seal(this.db,'message:'+s.conversation_id,text),s.data.language,externalId ?? null,this.clock().toISOString());
  }

  response(s: Session, text?: string): TurnResponse {
    return { conversation_id: s.conversation_id, workflow_state: s.workflow_state,
      language: s.data.language, messages: text ? [{ text }] : [] };
  }

  private schedule(s: Session, waiting: boolean): void {
    if (this.channel === 'eval') return;
    const now = this.clock();
    if (!waiting) {
      this.db.prepare(`UPDATE reminders SET status='cancelled',updated_at=?
        WHERE conversation_id=? AND status IN ('scheduled','sent')`).run(now.toISOString(),s.conversation_id);
      return;
    }
    const policy = this.db.prepare('SELECT max_reminders FROM brand_configurations WHERE tenant_id=? AND brand_name=?')
      .get(this.tenant,s.brand) as { max_reminders:number } | undefined;
    const due = new Date(now.getTime() + this.delayMs).toISOString();
    this.db.prepare(`INSERT INTO reminders (tenant_id,conversation_id,status,scheduled_for,created_at,updated_at)
      VALUES (?,?,?,?,?,?) ON CONFLICT(conversation_id,reminder_no) DO UPDATE SET
      scheduled_for=excluded.scheduled_for,updated_at=excluded.updated_at,status=excluded.status`)
      .run(this.tenant,s.conversation_id,s.data.reminderCount || policy?.max_reminders === 0 ? 'sent':'scheduled',
        due,now.toISOString(),now.toISOString());
  }

  runDue(): TurnResponse[] {
    return this.atomic(() => {
      const now = this.clock().toISOString();
      const rows = this.db.prepare(`SELECT r.conversation_id,r.status FROM reminders r JOIN conversations c
        ON c.id=r.conversation_id AND c.tenant_id=r.tenant_id WHERE r.tenant_id=? AND c.channel='whatsapp'
        AND c.state_json IS NOT NULL AND r.status IN ('scheduled','sent') AND r.scheduled_for<=?
        AND NOT EXISTS(SELECT 1 FROM first_outreach f WHERE f.conversation_id=c.id AND f.status='queued')
        ORDER BY r.scheduled_for LIMIT 100`).all(this.tenant,now) as { conversation_id:string; status:string }[];
      const turns: TurnResponse[] = [];
      for (const row of rows) {
        const s = this.load(row.conversation_id);
        if (!['awaiting_customer','awaiting_confirmation','collecting_details'].includes(s.workflow_state)
            || this.optedOut(s.customer_phone)) {
          this.schedule(s,false);
          continue;
        }
        const policy=this.db.prepare('SELECT max_reminders FROM brand_configurations WHERE tenant_id=? AND brand_name=?')
          .pluck().get(this.tenant,s.brand);
        if (row.status === 'sent' || s.data.reminderCount || policy===0) {
          s.data.pendingConfirmation = null;
          turns.push(this.save(s,'escalated',undefined,'no_reply'));
          this.db.prepare("UPDATE reminders SET status='escalated',updated_at=? WHERE conversation_id=?")
            .run(now,s.conversation_id);
        } else {
          s.data.reminderCount = 1;
          const text = s.data.pendingConfirmation
            ? buildConfirmationPrompt(s.data.language,s.data.pendingConfirmation.summary)
            : buildReminderMessage(s.data.language,s.brand);
          turns.push(this.save(s,s.workflow_state,text));
          this.db.prepare('UPDATE reminders SET sent_at=? WHERE conversation_id=?').run(now,s.conversation_id);
        }
      }
      return turns;
    });
  }

  // Call inside atomic() so the message, outcome and state commit together.
  save(s: Session, state: WorkflowState, text?: string, outcome?: string): TurnResponse {
    const now = this.clock().toISOString();
    s.workflow_state = state;
    const done = ['closed','resolved','opted_out'].includes(state);
    this.db.prepare(`UPDATE conversations SET workflow_state=?,status=?,detected_language=?,
      state_json=?,updated_at=?,outcome=?,resolved_at=? WHERE tenant_id=? AND id=?`)
      .run(state,mapWorkflowStateToStatus(state),s.data.language,seal(this.db,'state:'+s.conversation_id,JSON.stringify(s.data)),now,
        outcome ?? (state === 'escalated' ? 'escalated' : null),done ? now : null,this.tenant,s.conversation_id);
    const status = state === 'resolved' ? (outcome === 'rto' ? 'rto' : 'rescued')
      : done || state === 'escalated' ? state : 'in_progress';
    this.db.prepare('UPDATE ndr_shipments SET local_status=?, updated_at=? WHERE tenant_id=? AND id=?')
      .run(status,now,this.tenant,s.id);
    this.schedule(s,['awaiting_customer','collecting_details','awaiting_confirmation'].includes(state));
    if (text) this.record(s,'agent',text);
    return this.response(s,text);
  }
}
