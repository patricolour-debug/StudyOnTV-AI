import { describe, expect, it } from 'vitest';
import {
  DEFAULT_API_PREFIX,
  DEFAULT_PORT,
  getApiPrefix,
  getPort,
} from './app-config.js';

describe('getPort', () => {
  it('falls back to the default port when PORT is not set', () => {
    expect(getPort({})).toBe(DEFAULT_PORT);
  });

  it('parses a valid PORT value', () => {
    expect(getPort({ PORT: '8080' })).toBe(8080);
  });

  it.each(['not-a-number', '0', '70000', '12.5'])(
    'rejects the invalid PORT value "%s"',
    (value) => {
      expect(() => getPort({ PORT: value })).toThrow(/Invalid PORT/);
    },
  );
});

describe('getApiPrefix', () => {
  it('defaults to "api/v1"', () => {
    expect(getApiPrefix({})).toBe(DEFAULT_API_PREFIX);
    expect(getApiPrefix({ API_PREFIX: '   ' })).toBe(DEFAULT_API_PREFIX);
  });

  it('trims leading and trailing slashes', () => {
    expect(getApiPrefix({ API_PREFIX: '/v2/' })).toBe('v2');
  });

  it('rejects an empty prefix', () => {
    expect(() => getApiPrefix({ API_PREFIX: '/' })).toThrow(/API_PREFIX/);
  });
});
