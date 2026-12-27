import { phoneKey } from './utils/phone';
import { isOptOutMessage } from './agent/guardrails';
import type Database from 'better-sqlite3';
import { RescueAgent } from './agent/agent';
import type { LlmProvider } from './agent/llmProvider';
import { ConversationStore } from './agent/store';
import type { TurnResponse } from './agent/types';
import { EvaluatorVault } from './evaluatorVault';
import { HttpError } from './middleware/errorHandler';
import { TmsClient, type TmsClientOptions } from './tms/client';
import { NdrIngestionService } from './tms/ingestion.service';
import { WriteBackService } from './tms/writeback.service';
import type { Logger } from './utils/logger';

interface Options extends Omit<TmsClientOptions,'apiKey'> {
  encryptionKey?: string;
  ttlMinutes?: number;
  provider?: LlmProvider;
  clock?: () => Date;
}

const missing = () => new HttpError(404,'CONVERSATION_NOT_FOUND','Conversation not found');
const busy = () => new HttpError(409,'TURN_IN_PROGRESS','Retry after the current turn finishes');

// Avoid passing provider errors, URLs, AWBs or customer data into the application logger.
function safeLogger(logger: Logger): Logger {
  return {
    info: () => {}, debug: () => {},
    warn: () => logger.warn('evaluator_tms_warning'),
    error: () => logger.error('evaluator_tms_error'),
  };
}

function publicMessages(turn: TurnResponse, token: string) {
  return turn.messages.map(({text}) => ({
    text: text.split(token).join('[REDACTED]')
      .replace(/(?:\+?91[ -]?)?[6-9](?:[ -]?\d){9}(?!\d)/g,'[REDACTED]')
      .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi,'[REDACTED]'),
  }));
}

export class ConversationService {
  private readonly vault: EvaluatorVault;
  private readonly active = new Set<string>();
  private readonly logger: Logger;

  constructor(private db: Database.Database, private options: Options) {
    this.vault = new EvaluatorVault(db,options.encryptionKey);
    this.logger = safeLogger(options.logger);
  }

  private store(tenant: string) {
    return new ConversationStore(this.db,tenant,this.options.clock,undefined,'eval');
  }

  recoverInterrupted() {
    const rows = this.db.prepare(`SELECT DISTINCT tenant_id FROM conversations
      WHERE is_eval=1 AND channel='eval' AND workflow_state='executing_action'`).all() as {tenant_id:string}[];
    for (const row of rows) this.store(row.tenant_id).recoverInterrupted();
  }

  private client(apiKey: string) {
    const {baseUrl,rateLimiter,timeoutMs,maxRetries,retryBaseMs,fetchImpl} = this.options;
    return new TmsClient({apiKey,baseUrl,rateLimiter,timeoutMs,maxRetries,retryBaseMs,fetchImpl,logger:this.logger});
  }

  async start(awb: string, token: string, chat = false) {
    if (awb.includes(token)) throw new HttpError(400,'INVALID_REQUEST','Invalid shipment identifier');
    const tenant = this.vault.tenant(token);
    const client = this.client(token);
    const shipment = await client.getShipment(awb);
    if (shipment.awb !== awb) throw new HttpError(502,'SHIPMENT_MISMATCH','Unexpected shipment response');
    const feed = await client.listNdrs({awb});
    const event = feed.data.filter(item => item.awb === awb && (!item.status || item.status === 'open'))
      .sort((a,b) => b.attempt_no - a.attempt_no || b.attempted_at.localeCompare(a.attempted_at))[0];
    if (!event) throw new HttpError(404,'NDR_NOT_FOUND','No open NDR for this shipment');
    if (shipment.status !== 'NDR' && !shipment.opted_out) {
      throw new HttpError(409,'SHIPMENT_INACTIVE','Shipment is no longer awaiting resolution');
    }
    const store = this.store(tenant);
    return store.atomic(() => {
      const ingestion = new NdrIngestionService({db:this.db,tmsClient:client,tenantId:tenant,logger:this.logger});
      ingestion.persistPage([{...event,payment_mode:shipment.payment_mode,cod_amount:shipment.cod_amount,
        address:shipment.address}],'eval');
      const row = this.db.prepare('SELECT id FROM ndr_shipments WHERE tenant_id=? AND ndr_id=? AND awb=?')
        .get(tenant,event.ndr_id,awb) as {id:number} | undefined;
      if (!row) throw new HttpError(502,'NDR_MISMATCH','Inconsistent shipment data');
      this.vault.save(tenant,token);
      if (shipment.opted_out) {
        this.db.prepare(`INSERT OR IGNORE INTO customer_opt_outs
          (tenant_id,customer_phone,awb,ndr_shipment_id,tms_synced,opted_out_at) VALUES (?,?,?,?,1,?)`)
          .run(tenant,phoneKey(event.customer.phone),awb,row.id,store.clock().toISOString());
      }
      const prior = this.db.prepare(`SELECT c.id, h.conversation_id AS chat_id FROM conversations c
        LEFT JOIN chat_sessions h ON c.id=h.conversation_id
        WHERE c.tenant_id=? AND c.ndr_shipment_id=? AND c.channel='eval'`).get(tenant,row.id) as
        {id:string;chat_id:string|null} | undefined;
      if (prior && Boolean(prior.chat_id) !== chat) {
        throw new HttpError(409,'CHANNEL_CONFLICT','This NDR already has a conversation on another channel');
      }
      let turn = store.start(row.id);
      this.checkExpiry(turn.conversation_id);
      if (chat && !prior) {
        this.db.prepare('INSERT INTO chat_sessions(conversation_id) VALUES (?)').run(turn.conversation_id);
      }
      if (shipment.opted_out && turn.workflow_state !== 'opted_out') {
        turn = store.stop(store.load(turn.conversation_id));
      }
      return {conversation_id:turn.conversation_id,messages:publicMessages(turn,token)};
    });
  }

  private checkExpiry(id:string){
    const started=this.db.prepare('SELECT started_at FROM conversations WHERE id=?').pluck().get(id) as string;
    const deadline=Date.parse(started)+(this.options.ttlMinutes??1440)*60000;
    if(!Number.isFinite(deadline)||(this.options.clock?.()??new Date()).getTime()>=deadline)throw missing();
  }

  async message(id: string, text: string, chatToken?: string) {
    const row = this.db.prepare(`SELECT tenant_id FROM conversations WHERE id=? AND channel='eval' AND is_eval=1
      AND EXISTS(SELECT 1 FROM chat_sessions WHERE conversation_id=conversations.id)=?`)
      .get(id,Number(chatToken !== undefined)) as {tenant_id:string} | undefined;
    if (!row || (chatToken !== undefined && this.vault.tenant(chatToken) !== row.tenant_id)) throw missing();
    this.checkExpiry(id);
    const token = this.vault.read(row.tenant_id);
    if (text.includes(token)) throw new HttpError(400,'INVALID_MESSAGE','Do not send credentials');
    // One Express process owns this SQLite database. Never queue a second yes behind a new proposal.
    const stop = isOptOutMessage(text);
    const lock = stop ? id + ':stop' : id;
    if (stop && this.active.has(lock)) return {messages:[]};
    if (this.active.has(lock) || (!stop && this.active.has(id + ':stop'))) throw busy();
    this.active.add(lock);
    try {
      const writer = new WriteBackService({db:this.db,tmsClient:this.client(token),logger:this.logger});
      const agent = new RescueAgent(this.store(row.tenant_id),{writer,provider:this.options.provider});
      const turn = await agent.receive(id,text);
      return {messages:publicMessages(turn,token)};
    } finally {
      this.active.delete(lock);
    }
  }
}
