import {seal,openField} from '../privacy';
import { phoneKey } from '../utils/phone';
import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { runInTransaction, utcNowIso } from '../db';
import type { Logger } from '../utils/logger';
import type { TmsClient } from './client';
import { TmsError } from './errors';
import type {
  AddressUpdateRequest,
  OptOutRequest,
  PaymentModeRequest,
  ReattemptRequest,
  RtoRequest,
  ShipmentResponse,
  ShipmentWriteResponse,
} from './types';

export type WriteActionType =
  | 'reattempt'
  | 'address_update'
  | 'payment_mode'
  | 'rto'
  | 'opt_out';

export interface WriteBackInput {
  // Recheck after asynchronous validation or waiting for a previous action.
  canDispatch?: () => boolean;
  retryAuditId?: number;
  tenantId: string;
  ndrShipmentId: number;
  conversationId?: string | null;
  awb: string;
  actionType: WriteActionType;
  payload: ReattemptRequest | AddressUpdateRequest | PaymentModeRequest | RtoRequest | OptOutRequest;
}

export interface WriteBackResult {
  auditId: number;
  idempotencyKey: string;
  status: 'succeeded' | 'reconciled' | 'already_succeeded' | 'escalated_human_review';
  idempotentReplay: boolean;
  response: ShipmentWriteResponse | ShipmentResponse | null;
  error?: string;
}

interface AuditJoinRow {
  audit_id: number;
  idempotency_key_id: number;
  idempotency_key: string;
  request_hash: string;
  request_payload_json: string;
  audit_status: 'pending' | 'succeeded' | 'failed' | 'dead_letter';
  key_status: 'pending' | 'succeeded' | 'failed';
  attempt_count: number;
  response_body_json: string | null;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const sortedKeys = Object.keys(obj).sort();
  return `{${sortedKeys.map((key) => `${JSON.stringify(key)}:${stableStringify(obj[key])}`).join(',')}}`;
}

function computeRequestHash(payload: unknown): string {
  return crypto.createHash('sha256').update(stableStringify(payload)).digest('hex');
}

function endpointFor(actionType: WriteActionType, awb: string): string {
  const encodedAwb = encodeURIComponent(awb);
  switch (actionType) {
    case 'reattempt':
      return `/v1/shipments/${encodedAwb}/reattempt`;
    case 'address_update':
      return `/v1/shipments/${encodedAwb}/address`;
    case 'payment_mode':
      return `/v1/shipments/${encodedAwb}/payment-mode`;
    case 'rto':
      return `/v1/shipments/${encodedAwb}/rto`;
    case 'opt_out':
      return `/v1/shipments/${encodedAwb}/opt-out`;
  }
}

export function isWriteReflectedInShipment(
  actionType: WriteActionType,
  payload: WriteBackInput['payload'],
  shipment: ShipmentResponse | ShipmentWriteResponse,
): boolean {
  switch (actionType) {
    case 'reattempt': {
      const p = payload as ReattemptRequest;
      return (
        shipment.status === 'REATTEMPT_SCHEDULED' &&
        shipment.next_attempt?.date === p.date &&
        shipment.next_attempt?.slot === p.slot
      );
    }
    case 'address_update': {
      const p = payload as AddressUpdateRequest;
      return (
        shipment.address.line1 === p.line1 &&
        shipment.address.pincode === p.pincode &&
        (!p.landmark || shipment.address.landmark === p.landmark)
      );
    }
    case 'payment_mode': {
      return shipment.payment_mode === 'PREPAID_PENDING' || shipment.payment_mode === 'PREPAID';
    }
    case 'rto': {
      return shipment.status === 'RTO_CONFIRMED';
    }
    case 'opt_out': {
      return shipment.opted_out === true;
    }
  }
}

export class WriteBackService {
  private readonly db: Database.Database;
  private readonly tmsClient: TmsClient;
  private readonly logger: Logger;
  // Serializes concurrent in-process calls for the same logical action.
  private readonly actionLocks = new Map<string, Promise<unknown>>();

  constructor(options: { db: Database.Database; tmsClient: TmsClient; logger: Logger }) {
    this.db = options.db;
    this.tmsClient = options.tmsClient;
    this.logger = options.logger;
  }

  public async execute(input: WriteBackInput): Promise<WriteBackResult> {
    const requestHash = computeRequestHash(input.payload);
    const lockKey = `${input.tenantId}:${input.ndrShipmentId}:${input.actionType}:${requestHash}`;

    const previous = this.actionLocks.get(lockKey);
    const run = async (): Promise<WriteBackResult> => {
      if (previous) {
        await previous.catch(() => undefined);
      }
      return this.executeLocked(input, requestHash);
    };

    const currentPromise = run();
    this.actionLocks.set(lockKey, currentPromise);
    try {
      return await currentPromise;
    } finally {
      if (this.actionLocks.get(lockKey) === currentPromise) {
        this.actionLocks.delete(lockKey);
      }
    }
  }

  private findExistingAction(
    tenantId: string,
    ndrShipmentId: number,
    actionType: WriteActionType,
    requestHash: string,
  ): AuditJoinRow | undefined {
    return this.db
      .prepare(
        `SELECT
           a.id AS audit_id,
           a.idempotency_key_id AS idempotency_key_id,
           k.idempotency_key AS idempotency_key,
           k.request_hash AS request_hash,
           a.request_payload_json AS request_payload_json,
           a.status AS audit_status,
           k.status AS key_status,
           a.attempt_count AS attempt_count,
           a.response_body_json AS response_body_json
         FROM tms_writeback_audit a
         INNER JOIN idempotency_keys k ON k.id = a.idempotency_key_id
         WHERE a.tenant_id = ?
           AND a.ndr_shipment_id = ?
           AND a.action_type = ?
           AND k.request_hash = ?
         ORDER BY a.id DESC
         LIMIT 1`,
      )
      .get(tenantId, ndrShipmentId, actionType, requestHash) as AuditJoinRow | undefined;
  }

  private reserveAction(input: WriteBackInput, requestHash: string, endpoint: string): AuditJoinRow {
    const existing = this.findExistingAction(
      input.tenantId,
      input.ndrShipmentId,
      input.actionType,
      requestHash,
    );
    if (existing) {
      return existing;
    }

    const now = utcNowIso();
    const idempotencyKey = `wb_${input.actionType}_${input.ndrShipmentId}_${requestHash.slice(0, 16)}`;
    const payloadJson = seal(this.db,'request:'+input.tenantId+':'+idempotencyKey,JSON.stringify(input.payload));

    return runInTransaction(this.db, () => {
      const doubleCheck = this.findExistingAction(
        input.tenantId,
        input.ndrShipmentId,
        input.actionType,
        requestHash,
      );
      if (doubleCheck) {
        return doubleCheck;
      }

      const keyInsert = this.db
        .prepare(
          `INSERT INTO idempotency_keys (
            tenant_id, idempotency_key, endpoint, awb, request_hash, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
        )
        .run(input.tenantId, idempotencyKey, endpoint, input.awb, requestHash, now, now);
      const idempotencyKeyId = Number(keyInsert.lastInsertRowid);

      const auditInsert = this.db
        .prepare(
          `INSERT INTO tms_writeback_audit (
            tenant_id, ndr_shipment_id, conversation_id, awb, action_type, endpoint,
            http_method, idempotency_key_id, request_payload_json, status, attempt_count,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'POST', ?, ?, 'pending', 0, ?, ?)`,
        )
        .run(
          input.tenantId,
          input.ndrShipmentId,
          input.conversationId ?? null,
          input.awb,
          input.actionType,
          endpoint,
          idempotencyKeyId,
          payloadJson,
          now,
          now,
        );

      return {
        audit_id: Number(auditInsert.lastInsertRowid),
        idempotency_key_id: idempotencyKeyId,
        idempotency_key: idempotencyKey,
        request_hash: requestHash,
        request_payload_json: payloadJson,
        audit_status: 'pending',
        key_status: 'pending',
        attempt_count: 0,
        response_body_json: null,
      };
    });
  }

  private async executeLocked(input: WriteBackInput, requestHash: string): Promise<WriteBackResult> {
    // Validate pincode serviceability before persisting or sending address updates.
    if (input.actionType === 'address_update') {
      const addressPayload = input.payload as AddressUpdateRequest;
      const pinCheck = await this.tmsClient.validatePincode(addressPayload.pincode);
      if (!(pinCheck.valid === true && pinCheck.serviceable === true)) {
        throw new TmsError({
          kind: 'validation',
          message: pinCheck.valid
            ? 'Pincode is not serviceable'
            : 'Pincode format is invalid',
          retryable: false,
          outcomeUncertain: false,
        });
      }
    }

    if (input.canDispatch && !input.canDispatch()) throw new Error('Action suspended');
    const endpoint = endpointFor(input.actionType, input.awb);
    const record = input.retryAuditId === undefined ? this.reserveAction(input, requestHash, endpoint)
      : this.findExistingAction(input.tenantId,input.ndrShipmentId,input.actionType,requestHash);
    if (!record || (input.retryAuditId !== undefined && record.audit_id !== input.retryAuditId)) {
      throw new Error('Original audit and key required');
    }

    if (record.audit_status === 'succeeded' || record.key_status === 'succeeded') {
      let cachedResponse: ShipmentWriteResponse | ShipmentResponse | null = null;
      if (record.response_body_json) {
        try {
          cachedResponse = JSON.parse(openField(this.db,'response:'+input.tenantId+':'+record.idempotency_key,record.response_body_json)) as ShipmentWriteResponse;
        } catch {
          cachedResponse = null;
        }
      }
      return {
        auditId: record.audit_id,
        idempotencyKey: record.idempotency_key,
        status: 'already_succeeded',
        idempotentReplay: true,
        response: cachedResponse,
      };
    }

    // Reuse the persisted payload & key verbatim on retries or after restart.
    const storedPayload = JSON.parse(openField(this.db,'request:'+input.tenantId+':'+record.idempotency_key,record.request_payload_json)) as WriteBackInput['payload'];
    const nowStart = utcNowIso();
    this.db
      .prepare(
        `UPDATE tms_writeback_audit
         SET attempt_count = attempt_count + 1,
             status = 'pending',
             updated_at = ?
         WHERE id = ?`,
      )
      .run(nowStart, record.audit_id);

    try {
      const writeResult = await this.dispatchWrite(
        input.actionType,
        input.awb,
        storedPayload,
        record.idempotency_key,
      );
      if (input.canDispatch && (writeResult.data.awb !== input.awb ||
          !isWriteReflectedInShipment(input.actionType, storedPayload, writeResult.data))) {
        throw new TmsError({ kind:'validation', message:'Unverified shipment response',
          retryable:false, outcomeUncertain:true });
      }
      this.markSucceeded(input, record, writeResult.statusCode, writeResult.data);

      return {
        auditId: record.audit_id,
        idempotencyKey: record.idempotency_key,
        status: 'succeeded',
        idempotentReplay: writeResult.idempotentReplay,
        response: writeResult.data,
      };
    } catch (err) {
      const tmsErr = err instanceof TmsError ? err : null;
      const errorMessage = input.tenantId.startsWith('eval:')
        ? (tmsErr?.kind ?? 'write_failed')
        : err instanceof Error ? err.message : 'Unknown write-back failure';

      // Never treat a timeout, dropped connection, or 5xx on a write as proof it failed.
      if (tmsErr?.outcomeUncertain) {
        return this.reconcileUncertainWrite(input, record, storedPayload, errorMessage);
      }

      const nowFail = utcNowIso();
      runInTransaction(this.db, () => {
        this.db
          .prepare(
            `UPDATE idempotency_keys
             SET status = 'failed',
                 response_status = ?,
                 updated_at = ?
             WHERE id = ?`,
          )
          .run(tmsErr?.statusCode ?? null, nowFail, record.idempotency_key_id);

        this.db
          .prepare(
            `UPDATE tms_writeback_audit
             SET status = 'failed',
                 response_status = ?,
                 last_error = ?,
                 updated_at = ?
             WHERE id = ?`,
          )
          .run(tmsErr?.statusCode ?? null, errorMessage, nowFail, record.audit_id);
      });

      throw err;
    }
  }

  private async reconcileUncertainWrite(
    input: WriteBackInput,
    record: AuditJoinRow,
    storedPayload: WriteBackInput['payload'],
    originalError: string,
  ): Promise<WriteBackResult> {
    this.logger.warn('tms_write_outcome_uncertain_reconciling', {
      auditId: record.audit_id,
      actionType: input.actionType,
    });

    try {
      const shipment = await this.tmsClient.getShipment(input.awb);
      if (shipment.awb === input.awb && isWriteReflectedInShipment(input.actionType, storedPayload, shipment)) {
        this.markSucceeded(input, record, 200, shipment);
        return {
          auditId: record.audit_id,
          idempotencyKey: record.idempotency_key,
          status: 'reconciled',
          idempotentReplay: true,
          response: shipment,
        };
      }
    } catch (reconcileErr) {
      this.logger.error('tms_write_reconciliation_failed', {
        auditId: record.audit_id,
        actionType: input.actionType,
        error: reconcileErr instanceof Error ? reconcileErr : new Error('Reconciliation failed'),
      });
    }

    // Keep the idempotency key pending so any human-approved retry MUST reuse the same key.
    const nowEsc = utcNowIso();
    this.db
      .prepare(
        `UPDATE tms_writeback_audit
         SET status = 'dead_letter',
             last_error = ?,
             updated_at = ?
         WHERE id = ?`,
      )
      .run(`Uncertain outcome escalated for human review: ${originalError}`, nowEsc, record.audit_id);

    return {
      auditId: record.audit_id,
      idempotencyKey: record.idempotency_key,
      status: 'escalated_human_review',
      idempotentReplay: false,
      response: null,
      error: originalError,
    };
  }

  private markSucceeded(
    input: WriteBackInput,
    record: AuditJoinRow,
    statusCode: number,
    responseBody: ShipmentWriteResponse | ShipmentResponse,
  ): void {
    const now = utcNowIso();
    const responseJson = seal(this.db,'response:'+input.tenantId+':'+record.idempotency_key,JSON.stringify(responseBody));

    runInTransaction(this.db, () => {
      this.db
        .prepare(
          `UPDATE idempotency_keys
           SET status = 'succeeded',
               response_status = ?,
               response_body_json = ?,
               updated_at = ?
           WHERE id = ?`,
        )
        .run(statusCode, responseJson, now, record.idempotency_key_id);

      this.db
        .prepare(
          `UPDATE tms_writeback_audit
           SET status = 'succeeded',
               response_status = ?,
               response_body_json = ?,
               last_error = NULL,
               updated_at = ?
           WHERE id = ?`,
        )
        .run(statusCode, responseJson, now, record.audit_id);

      const nextLocalStatus =
        input.actionType === 'rto'
          ? 'rto'
          : input.actionType === 'opt_out'
            ? 'opted_out'
            : 'rescued';

      this.db
        .prepare(
          `UPDATE ndr_shipments
           SET tms_status = ?,
               local_status = CASE WHEN local_status='opted_out' THEN 'opted_out' ELSE ? END,
               payment_mode = ?,
               updated_at = ?
           WHERE id = ?`,
        )
        .run(responseBody.status, nextLocalStatus, responseBody.payment_mode, now, input.ndrShipmentId);

      this.db
        .prepare(
          `INSERT INTO shipment_timeline_events (
            tenant_id, ndr_shipment_id, awb, event_type, detail, source, occurred_at, metadata_json, created_at
          ) VALUES (?, ?, ?, ?, ?, 'agent', ?, ?, ?)`,
        )
        .run(
          input.tenantId,
          input.ndrShipmentId,
          input.awb,
          `WRITEBACK_${input.actionType.toUpperCase()}`,
          responseBody.status,
          now,
          JSON.stringify({ audit_id: record.audit_id }),
          now,
        );

      if (input.actionType === 'opt_out') {
        const ndrRow = this.db
          .prepare('SELECT customer_phone FROM ndr_shipments WHERE id = ?')
          .get(input.ndrShipmentId) as { customer_phone: string } | undefined;
        if (ndrRow) {
          this.db
            .prepare(
              `INSERT INTO customer_opt_outs (
                tenant_id, customer_phone, awb, ndr_shipment_id, conversation_id, reason, tms_synced, opted_out_at
              ) VALUES (?, ?, ?, ?, ?, 'Customer opted out', 1, ?)
              ON CONFLICT(tenant_id, customer_phone) DO UPDATE SET tms_synced = 1`,
            )
            .run(
              input.tenantId,
              phoneKey(ndrRow.customer_phone),
              input.awb,
              input.ndrShipmentId,
              input.conversationId ?? null,
              now,
            );
        }
      }
    });
  }

  private async dispatchWrite(
    actionType: WriteActionType,
    awb: string,
    payload: WriteBackInput['payload'],
    idempotencyKey: string,
  ) {
    switch (actionType) {
      case 'reattempt':
        return this.tmsClient.scheduleReattempt(awb, payload as ReattemptRequest, idempotencyKey);
      case 'address_update':
        return this.tmsClient.updateAddress(awb, payload as AddressUpdateRequest, idempotencyKey);
      case 'payment_mode':
        return this.tmsClient.convertToPrepaid(awb, payload as PaymentModeRequest, idempotencyKey);
      case 'rto':
        return this.tmsClient.confirmRto(awb, payload as RtoRequest, idempotencyKey);
      case 'opt_out':
        return this.tmsClient.optOutCustomer(awb, payload as OptOutRequest, idempotencyKey);
    }
  }
}
