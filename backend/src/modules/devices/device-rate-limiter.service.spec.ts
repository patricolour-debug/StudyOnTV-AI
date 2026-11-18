import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DeviceRateLimiter } from './device-rate-limiter.service.js';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('DeviceRateLimiter', () => {
  it('bounds the number of buckets and fails closed for new keys', () => {
    const limiter = new DeviceRateLimiter(2);

    expect(limiter.allow('a', 10, 1000)).toBe(true);
    expect(limiter.allow('b', 10, 1000)).toBe(true);
    expect(limiter.size).toBe(2);

    expect(limiter.allow('c', 10, 1000)).toBe(false);
    expect(limiter.size).toBe(2);

    // Existing active buckets are still usable at capacity.
    expect(limiter.allow('a', 10, 1000)).toBe(true);
  });

  it('removes expired buckets when the cap is reached', () => {
    const limiter = new DeviceRateLimiter(2);
    expect(limiter.allow('expired', 10, 1000)).toBe(true);
    expect(limiter.allow('active', 10, 5000)).toBe(true);

    vi.setSystemTime(1001);
    expect(limiter.allow('new', 10, 1000)).toBe(true);

    expect(limiter.size).toBe(2);
    expect(limiter.allow('another', 10, 1000)).toBe(false);
  });

  it('periodically sweeps expired buckets below the cap', () => {
    const limiter = new DeviceRateLimiter(1000);
    for (let index = 0; index < 511; index += 1) {
      expect(limiter.allow(`short-${index}`, 10, 1)).toBe(true);
    }
    vi.setSystemTime(2);
    // The 512th operation triggers the periodic sweep.
    expect(limiter.allow('after-sweep', 10, 1000)).toBe(true);
    expect(limiter.size).toBe(1);
  });

  it('enforces per-window limits and resets after expiry', () => {
    const limiter = new DeviceRateLimiter();
    expect(limiter.allow('key', 2, 1000)).toBe(true);
    expect(limiter.allow('key', 2, 1000)).toBe(true);
    expect(limiter.allow('key', 2, 1000)).toBe(false);

    vi.setSystemTime(1001);
    expect(limiter.allow('key', 2, 1000)).toBe(true);
  });
});
