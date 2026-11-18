import { Injectable } from '@nestjs/common';

interface Bucket {
  count: number;
  resetAt: number;
}

export const DEFAULT_DEVICE_RATE_LIMIT_MAX_ENTRIES = 10_000;
const SWEEP_EVERY_OPERATIONS = 256;

/**
 * Small bounded in-process limiter for single-instance deployments.
 *
 * The bucket map is capped and expired entries are swept periodically (and
 * whenever the cap is reached) so untrusted keys cannot grow memory without
 * bound. When the cap is full of active buckets, new keys are rejected
 * (fail closed) rather than evicting active limits or growing the map.
 */
@Injectable()
export class DeviceRateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly maxEntries: number;
  private operations = 0;

  constructor(maxEntries: number = DEFAULT_DEVICE_RATE_LIMIT_MAX_ENTRIES) {
    this.maxEntries = Math.max(1, Math.floor(maxEntries));
  }

  get size(): number {
    return this.buckets.size;
  }

  allow(key: string, limit: number, windowMs: number): boolean {
    const now = Date.now();
    this.operations += 1;

    if (
      this.operations % SWEEP_EVERY_OPERATIONS === 0 ||
      this.buckets.size >= this.maxEntries
    ) {
      this.prune(now);
    }

    const current = this.buckets.get(key);
    if (current && current.resetAt > now) {
      if (current.count >= limit) {
        return false;
      }
      current.count += 1;
      return true;
    }

    if (this.buckets.size >= this.maxEntries) {
      return false;
    }

    this.buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }

  private prune(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (bucket.resetAt <= now) {
        this.buckets.delete(key);
      }
    }
  }
}
