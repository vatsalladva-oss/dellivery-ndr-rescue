import type Database from 'better-sqlite3';
import { runInTransaction, utcNowIso } from '../db';
import type { Logger } from '../utils/logger';
import type { TmsClient } from './client';
import type { NdrEvent } from './types';

export interface IngestionRunResult {
  startedAt: string;
  finishedAt: string;
  status: 'completed' | 'interrupted' | 'failed';
  pagesFetched: number;
  recordsSeen: number;
  insertedCount: number;
  updatedCount: number;
  timelineEventsCreated: number;
  lastPageCompleted: number;
  nextPage: number | null;
  error?: string;
}

export interface IngestionStatusSnapshot {
  isRunning: boolean;
  pollIntervalMs: number;
  lastRun: IngestionRunResult | null;
  totalPersistedNdrs: number;
  lastSuccessfulPage: number;
}

export interface NdrIngestionServiceOptions {
  db: Database.Database;
  tmsClient: TmsClient;
  tenantId: string;
  logger: Logger;
  perPage?: number;
  pollIntervalMs?: number;
}

export class NdrIngestionService {
  private readonly db: Database.Database;
  private readonly tmsClient: TmsClient;
  private readonly tenantId: string;
  private readonly logger: Logger;
  private readonly perPage: number;
  private readonly pollIntervalMs: number;

  private activeRun: Promise<IngestionRunResult> | null = null;
  private lastRun: IngestionRunResult | null = null;
  private lastSuccessfulPage = 0;
  private timer: NodeJS.Timeout | null = null;

  constructor(options: NdrIngestionServiceOptions) {
    this.db = options.db;
    this.tmsClient = options.tmsClient;
    this.tenantId = options.tenantId;
    this.logger = options.logger;
    this.perPage = options.perPage ?? 50;
    this.pollIntervalMs = options.pollIntervalMs ?? 300_000;
  }

  public startPolling(): void {
    if (this.timer) {
      return;
    }
    this.timer = setInterval(() => {
      void this.syncOpenNdrs().catch((err: unknown) => {
        this.logger.error('scheduled_ndr_poll_failed', {
          error: err instanceof Error ? err : new Error('Unknown polling error'),
        });
      });
    }, this.pollIntervalMs);
    this.timer.unref?.();
  }

  public stopPolling(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public getStatus(): IngestionStatusSnapshot {
    const countRow = this.db
      .prepare('SELECT COUNT(*) AS count FROM ndr_shipments WHERE tenant_id = ?')
      .get(this.tenantId) as { count: number };

    return {
      isRunning: this.activeRun !== null,
      pollIntervalMs: this.pollIntervalMs,
      lastRun: this.lastRun,
      totalPersistedNdrs: countRow.count,
      lastSuccessfulPage: this.lastSuccessfulPage,
    };
  }

  public async syncOpenNdrs(options?: {
    startPage?: number;
    maxPages?: number;
    status?: 'open' | 'closed';
  }): Promise<IngestionRunResult> {
    // Prevent overlapping polling jobs; callers reuse the active run.
    if (this.activeRun) {
      this.logger.info('ndr_ingestion_already_running');
      return this.activeRun;
    }

    const promise = this.runSync(options).finally(() => {
      this.activeRun = null;
    });
    this.activeRun = promise;
    return promise;
  }

  private async runSync(options?: {
    startPage?: number;
    maxPages?: number;
    status?: 'open' | 'closed';
  }): Promise<IngestionRunResult> {
    const startedAt = utcNowIso();
    const statusFilter = options?.status ?? 'open';
    let currentPage: number | null = options?.startPage ?? 1;
    const maxPages = options?.maxPages ?? Number.POSITIVE_INFINITY;

    let pagesFetched = 0;
    let recordsSeen = 0;
    let insertedCount = 0;
    let updatedCount = 0;
    let timelineEventsCreated = 0;
    let lastPageCompleted = currentPage - 1;

    try {
      while (currentPage !== null && pagesFetched < maxPages) {
        const feed = await this.tmsClient.listNdrs({
          status: statusFilter,
          page: currentPage,
          perPage: this.perPage,
        });

        const pageStats = this.persistPage(feed.data);
        pagesFetched += 1;
        recordsSeen += feed.data.length;
        insertedCount += pageStats.insertedCount;
        updatedCount += pageStats.updatedCount;
        timelineEventsCreated += pageStats.timelineEventsCreated;
        lastPageCompleted = feed.page;
        this.lastSuccessfulPage = feed.page;
        currentPage = feed.next_page;
      }

      const result: IngestionRunResult = {
        startedAt,
        finishedAt: utcNowIso(),
        status: currentPage === null ? 'completed' : 'interrupted',
        pagesFetched,
        recordsSeen,
        insertedCount,
        updatedCount,
        timelineEventsCreated,
        lastPageCompleted,
        nextPage: currentPage,
      };
      this.lastRun = result;
      this.logger.info('ndr_ingestion_finished', {
        status: result.status,
        pagesFetched: result.pagesFetched,
        recordsSeen: result.recordsSeen,
        insertedCount: result.insertedCount,
        updatedCount: result.updatedCount,
        timelineEventsCreated: result.timelineEventsCreated,
        nextPage: result.nextPage,
      });
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unknown ingestion failure';
      const result: IngestionRunResult = {
        startedAt,
        finishedAt: utcNowIso(),
        status: 'failed',
        pagesFetched,
        recordsSeen,
        insertedCount,
        updatedCount,
        timelineEventsCreated,
        lastPageCompleted,
        nextPage: currentPage,
        error: message,
      };
      this.lastRun = result;
      this.logger.error('ndr_ingestion_failed', {
        lastPageCompleted,
        nextPage: currentPage,
        pagesFetched,
        insertedCount,
        error: err instanceof Error ? err : new Error(message),
      });
      throw err;
    }
  }

  public persistPage(events: NdrEvent[], source: 'poll' | 'eval' = 'poll'): {
    insertedCount: number;
    updatedCount: number;
    timelineEventsCreated: number;
  } {
    const findExisting = this.db.prepare(
      'SELECT id, tms_status FROM ndr_shipments WHERE tenant_id = ? AND ndr_id = ?',
    );
    const insertNdr = this.db.prepare(
      `INSERT INTO ndr_shipments (
        tenant_id, ndr_id, awb, brand, reason_code, courier_remark,
        attempt_no, attempted_at, payment_mode, cod_amount,
        customer_name, customer_phone, preferred_language,
        address_line1, landmark, city, pincode, items_json,
        tms_status, local_status, source, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?
      )`,
    );
    const updateNdr = this.db.prepare(
      `UPDATE ndr_shipments
       SET courier_remark = ?,
           attempt_no = ?,
           payment_mode = ?,
           cod_amount = ?,
           address_line1 = ?,
           landmark = COALESCE(?, landmark),
           city = ?,
           pincode = ?,
           items_json = ?,
           tms_status = COALESCE(?, tms_status),
           updated_at = ?
       WHERE id = ?`,
    );
    const insertTimeline = this.db.prepare(
      `INSERT INTO shipment_timeline_events (
        tenant_id, ndr_shipment_id, awb, event_type, detail, source, occurred_at, metadata_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );

    let insertedCount = 0;
    let updatedCount = 0;
    let timelineEventsCreated = 0;
    const now = utcNowIso();

    runInTransaction(this.db, () => {
      for (const event of events) {
        const existing = findExisting.get(this.tenantId, event.ndr_id) as
          | { id: number; tms_status: string | null }
          | undefined;

        if (!existing) {
          const insertResult = insertNdr.run(
            this.tenantId,
            event.ndr_id,
            event.awb,
            event.brand,
            event.reason_code,
            event.courier_remark ?? null,
            event.attempt_no,
            event.attempted_at,
            event.payment_mode,
            event.cod_amount,
            event.customer.name,
            event.customer.phone,
            event.customer.preferred_language,
            event.address.line1,
            event.address.landmark ?? null,
            event.address.city,
            event.address.pincode,
            JSON.stringify(event.items),
            // Paginated GET /v1/ndr omits status -> preserve null rather than guessing.
            event.status ?? null,
            'open',
            source,
            now,
            now,
          );
          const ndrShipmentId = Number(insertResult.lastInsertRowid);
          insertedCount += 1;

          // Record ingestion timeline event only once per newly ingested NDR.
          insertTimeline.run(
            this.tenantId,
            ndrShipmentId,
            event.awb,
            'NDR_INGESTED',
            event.reason_code,
            'system',
            event.attempted_at,
            JSON.stringify({ ndr_id: event.ndr_id, attempt_no: event.attempt_no }),
            now,
          );
          timelineEventsCreated += 1;
        } else {
          updateNdr.run(
            event.courier_remark ?? null,
            event.attempt_no,
            event.payment_mode,
            event.cod_amount,
            event.address.line1,
            event.address.landmark ?? null,
            event.address.city,
            event.address.pincode,
            JSON.stringify(event.items),
            event.status ?? null,
            now,
            existing.id,
          );
          updatedCount += 1;
        }
      }
    });

    return { insertedCount, updatedCount, timelineEventsCreated };
  }
}
