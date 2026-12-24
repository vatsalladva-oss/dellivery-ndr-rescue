import crypto from 'node:crypto';

export interface RateLimiterOptions {
  maxRequestsPerMinute: number;
  windowMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

interface BucketState {
  timestamps: number[];
  pausedUntilMs: number;
  queue: Promise<void>;
}

export interface RateLimiterSnapshot {
  maxRequestsPerMinute: number;
  activeKeys: number;
  totalUsedInCurrentWindow: number;
  totalPausedKeys: number;
}

const HARD_MAX_PER_MINUTE = 30;
const DEFAULT_WINDOW_MS = 60_000;

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hashKey(apiKey: string): string {
  // Never store raw API keys in diagnostics or logs.
  return crypto.createHash('sha256').update(apiKey).digest('hex').slice(0, 16);
}

/**
 * Shared sliding-window per-API-key rate limiter.
 * Enforces a hard ceiling of 30 req/min even if a caller passes a higher value.
 */
export class TmsRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly buckets = new Map<string, BucketState>();

  constructor(options: RateLimiterOptions) {
    this.maxRequests = Math.min(Math.max(1, options.maxRequestsPerMinute), HARD_MAX_PER_MINUTE);
    this.windowMs = options.windowMs ?? DEFAULT_WINDOW_MS;
    this.now = options.now ?? (() => Date.now());
    this.sleep = options.sleep ?? defaultSleep;
  }

  public getMaxRequestsPerMinute(): number {
    return this.maxRequests;
  }

  private getBucket(apiKey: string): BucketState {
    const bucketId = hashKey(apiKey);
    let bucket = this.buckets.get(bucketId);
    if (!bucket) {
      bucket = {
        timestamps: [],
        pausedUntilMs: 0,
        queue: Promise.resolve(),
      };
      this.buckets.set(bucketId, bucket);
    }
    return bucket;
  }

  public noteRetryAfter(apiKey: string, retryAfterMs: number): void {
    const bucket = this.getBucket(apiKey);
    const target = this.now() + Math.max(0, retryAfterMs);
    if (target > bucket.pausedUntilMs) {
      bucket.pausedUntilMs = target;
    }
  }

  public async acquire(apiKey: string): Promise<void> {
    const bucket = this.getBucket(apiKey);

    let releaseQueue!: () => void;
    const myTurn = new Promise<void>((resolve) => {
      releaseQueue = resolve;
    });
    const waitPrevious = bucket.queue;
    bucket.queue = waitPrevious.then(() => myTurn);

    await waitPrevious;

    try {
      while (true) {
        const current = this.now();
        if (bucket.pausedUntilMs > current) {
          await this.sleep(bucket.pausedUntilMs - current);
          continue;
        }

        const cutoff = current - this.windowMs;
        while (bucket.timestamps.length > 0 && (bucket.timestamps[0] ?? 0) <= cutoff) {
          bucket.timestamps.shift();
        }

        if (bucket.timestamps.length < this.maxRequests) {
          bucket.timestamps.push(current);
          return;
        }

        const oldest = bucket.timestamps[0] ?? current;
        const waitMs = Math.max(1, oldest + this.windowMs - current);
        await this.sleep(waitMs);
      }
    } finally {
      releaseQueue();
    }
  }

  public getSnapshot(): RateLimiterSnapshot {
    const current = this.now();
    const cutoff = current - this.windowMs;
    let totalUsed = 0;
    let totalPaused = 0;

    for (const bucket of this.buckets.values()) {
      const validTimestamps = bucket.timestamps.filter((t) => t > cutoff);
      totalUsed += validTimestamps.length;
      if (bucket.pausedUntilMs > current) {
        totalPaused += 1;
      }
    }

    return {
      maxRequestsPerMinute: this.maxRequests,
      activeKeys: this.buckets.size,
      totalUsedInCurrentWindow: totalUsed,
      totalPausedKeys: totalPaused,
    };
  }
}
