import { validateOrigin } from './origin';
import type { z } from 'zod';
import type { Logger } from '../utils/logger';
import { TmsError, classifyHttpStatus, parseRetryAfterMs } from './errors';
import { TmsRateLimiter } from './rateLimiter';
import {
  ndrFeedResponseSchema,
  pincodeResponseSchema,
  shipmentResponseSchema,
  shipmentWriteResponseSchema,
  tmsErrorEnvelopeSchema,
  type AddressUpdateRequest,
  type ListNdrParams,
  type NdrFeedResponse,
  type OptOutRequest,
  type PaymentModeRequest,
  type PincodeResponse,
  type ReattemptRequest,
  type RtoRequest,
  type ShipmentResponse,
  type TmsWriteResult,
} from './types';

export interface TmsClientOptions {
  baseUrl: string;
  apiKey: string;
  rateLimiter: TmsRateLimiter;
  logger: Logger;
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseMs?: number;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

interface RequestOptions<T> {
  method: 'GET' | 'POST';
  path: string;
  query?: Record<string, string | number | undefined>;
  body?: unknown;
  idempotencyKey?: string;
  schema: z.ZodType<T>;
  isWrite: boolean;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class TmsClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly rateLimiter: TmsRateLimiter;
  private readonly logger: Logger;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryBaseMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;

  constructor(options: TmsClientOptions) {
    this.baseUrl = validateOrigin(options.baseUrl,options.fetchImpl);
    this.apiKey = options.apiKey;
    this.rateLimiter = options.rateLimiter;
    this.logger = options.logger;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.maxRetries = options.maxRetries ?? 3;
    this.retryBaseMs = options.retryBaseMs ?? 500;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.sleep = options.sleep ?? defaultSleep;
    this.random = options.random ?? Math.random;
  }

  public async listNdrs(params: ListNdrParams = {}): Promise<NdrFeedResponse> {
    const result = await this.executeRequest({
      method: 'GET',
      path: '/v1/ndr',
      query: {
        status: params.status,
        page: params.page,
        per_page: params.perPage,
        awb: params.awb,
      },
      schema: ndrFeedResponseSchema,
      isWrite: false,
    });
    return result.data;
  }

  public async getShipment(awb: string): Promise<ShipmentResponse> {
    const result = await this.executeRequest({
      method: 'GET',
      path: `/v1/shipments/${encodeURIComponent(awb)}`,
      schema: shipmentResponseSchema,
      isWrite: false,
    });
    return result.data;
  }

  public async validatePincode(pincode: string): Promise<PincodeResponse> {
    const result = await this.executeRequest({
      method: 'GET',
      path: `/v1/pincodes/${encodeURIComponent(pincode)}`,
      schema: pincodeResponseSchema,
      isWrite: false,
    });
    return result.data;
  }

  public async isPincodeServiceable(pincode: string): Promise<boolean> {
    const result = await this.validatePincode(pincode);
    return result.valid === true && result.serviceable === true;
  }

  public async scheduleReattempt(
    awb: string,
    payload: ReattemptRequest,
    idempotencyKey: string,
  ): Promise<TmsWriteResult> {
    return this.executeWrite(`/v1/shipments/${encodeURIComponent(awb)}/reattempt`, payload, idempotencyKey);
  }

  public async updateAddress(
    awb: string,
    payload: AddressUpdateRequest,
    idempotencyKey: string,
  ): Promise<TmsWriteResult> {
    return this.executeWrite(`/v1/shipments/${encodeURIComponent(awb)}/address`, payload, idempotencyKey);
  }

  public async convertToPrepaid(
    awb: string,
    payload: PaymentModeRequest,
    idempotencyKey: string,
  ): Promise<TmsWriteResult> {
    return this.executeWrite(`/v1/shipments/${encodeURIComponent(awb)}/payment-mode`, payload, idempotencyKey);
  }

  public async confirmRto(
    awb: string,
    payload: RtoRequest,
    idempotencyKey: string,
  ): Promise<TmsWriteResult> {
    return this.executeWrite(`/v1/shipments/${encodeURIComponent(awb)}/rto`, payload, idempotencyKey);
  }

  public async optOutCustomer(
    awb: string,
    payload: OptOutRequest,
    idempotencyKey: string,
  ): Promise<TmsWriteResult> {
    return this.executeWrite(`/v1/shipments/${encodeURIComponent(awb)}/opt-out`, payload, idempotencyKey);
  }

  private async executeWrite(
    path: string,
    payload: unknown,
    idempotencyKey: string,
  ): Promise<TmsWriteResult> {
    if (!idempotencyKey.trim()) {
      throw new TmsError({
        kind: 'validation',
        message: 'Idempotency-Key is required for all TMS write operations',
        retryable: false,
        outcomeUncertain: false,
      });
    }

    const result = await this.executeRequest({
      method: 'POST',
      path,
      body: payload,
      idempotencyKey,
      schema: shipmentWriteResponseSchema,
      isWrite: true,
    });

    return {
      data: result.data,
      statusCode: result.statusCode,
      idempotentReplay: result.headers.get('idempotent-replay') === 'true',
    };
  }

  private computeBackoffMs(attempt: number, retryAfterMs?: number): number {
    if (retryAfterMs !== undefined && retryAfterMs > 0) {
      return retryAfterMs;
    }
    const exp = this.retryBaseMs * Math.pow(2, attempt);
    const jitter = Math.floor(this.random() * Math.max(1, Math.floor(this.retryBaseMs / 2)));
    return exp + jitter;
  }

  private buildUrl(path: string, query?: Record<string, string | number | undefined>): string {
    const url = new URL(`${this.baseUrl}${path}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) {
          url.searchParams.set(key, String(value));
        }
      }
    }
    return url.toString();
  }

  private async executeRequest<T>(
    req: RequestOptions<T>,
  ): Promise<{ data: T; statusCode: number; headers: Headers }> {
    const url = this.buildUrl(req.path, req.query);
    validateOrigin(this.baseUrl,this.fetchImpl);
    if(new URL(url).origin!==this.baseUrl)throw Error('Unexpected TMS origin');
    const route=req.path.replace(/(shipments|pincodes)\/[^/]+/, '$1/:id');
    let lastError: TmsError | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      // Every attempt (initial + retries) consumes the shared rate-limit budget.
      await this.rateLimiter.acquire(this.apiKey);

      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const headers: Record<string, string> = {
          Authorization: `Bearer ${this.apiKey}`,
          Accept: 'application/json',
        };
        if (req.body !== undefined) {
          headers['Content-Type'] = 'application/json';
        }
        if (req.idempotencyKey) {
          headers['Idempotency-Key'] = req.idempotencyKey;
        }

        const response = await this.fetchImpl(url, {
          method: req.method,
          redirect: 'error',
          headers,
          body: req.body !== undefined ? JSON.stringify(req.body) : undefined,
          signal: controller.signal,
        });

        const rawText = await response.text();
        let jsonBody: unknown;
        if (rawText.length > 0) {
          try {
            jsonBody = JSON.parse(rawText);
          } catch {
            jsonBody = undefined;
          }
        }

        if (!response.ok) {
          const parsedErr = tmsErrorEnvelopeSchema.safeParse(jsonBody);
          const errorCode = parsedErr.success ? parsedErr.data.error.code : undefined;
          const errorMessage = parsedErr.success
            ? parsedErr.data.error.message
            : `TMS returned HTTP ${response.status}`;
          const retryAfterMs = parseRetryAfterMs(response.headers.get('retry-after'));

          if (response.status === 429 && retryAfterMs !== undefined) {
            this.rateLimiter.noteRetryAfter(this.apiKey, retryAfterMs);
          }

          const tmsErr = classifyHttpStatus(
            response.status,
            errorCode,
            errorMessage,
            retryAfterMs,
            req.isWrite,
          );
          lastError = tmsErr;

          if (!tmsErr.retryable || attempt >= this.maxRetries) {
            throw tmsErr;
          }

          const waitMs = this.computeBackoffMs(attempt, tmsErr.retryAfterMs);
          this.logger.warn('tms_retry', {
            method: req.method,
            endpoint: route,
            statusCode: response.status,
            attempt: attempt + 1,
            waitMs,
            errorKind: tmsErr.kind,
          });
          await this.sleep(waitMs);
          continue;
        }

        // Do not persist a credential echoed by an upstream response.
        if (this.apiKey.length >= 8 && JSON.stringify(jsonBody)?.includes(this.apiKey)) {
          throw new TmsError({ kind:'schema_invalid', message:'Unsafe upstream response',
            retryable:false, outcomeUncertain:req.isWrite });
        }
        const parsed = req.schema.safeParse(jsonBody);
        if (!parsed.success) {
          throw new TmsError({
            kind: 'schema_invalid',
            message: `Invalid TMS response schema for ${req.method} ${route}`,
            statusCode: response.status,
            retryable: false,
            outcomeUncertain: req.isWrite,
          });
        }

        return {
          data: parsed.data,
          statusCode: response.status,
          headers: response.headers,
        };
      } catch (err) {
        if (err instanceof TmsError) {
          throw err;
        }

        const isAbort = err instanceof Error && err.name === 'AbortError';
        const classified = new TmsError({
          kind: isAbort ? 'timeout' : 'network',
          message: isAbort
            ? `TMS request timed out after ${this.timeoutMs}ms`
            : err instanceof Error
              ? err.message
              : 'Network error communicating with TMS',
          retryable: true,
          // A timeout or dropped connection on a write does NOT prove the server ignored it.
          outcomeUncertain: req.isWrite,
          cause: err,
        });
        lastError = classified;

        if (attempt >= this.maxRetries) {
          throw classified;
        }

        const waitMs = this.computeBackoffMs(attempt);
        this.logger.warn('tms_retry', {
          method: req.method,
          endpoint: route,
          attempt: attempt + 1,
          waitMs,
          errorKind: classified.kind,
        });
        await this.sleep(waitMs);
      } finally {
        clearTimeout(timeoutHandle);
      }
    }

    throw (
      lastError ??
      new TmsError({
        kind: 'unknown',
        message: 'TMS request failed after exhausting retries',
        retryable: false,
        outcomeUncertain: req.isWrite,
      })
    );
  }
}
