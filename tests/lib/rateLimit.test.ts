import {
  RATE_LIMITS,
  consumeRateLimit,
  getClientIp,
  getRateLimitKey,
  getWindowStart,
  rateLimitExceededBody,
  type RateLimitStore,
} from '@/lib/rateLimit';

function memoryStore(): RateLimitStore & { counts: Map<string, number> } {
  const counts = new Map<string, number>();
  return {
    counts,
    async increment(bucket) {
      const next = (counts.get(bucket.id) ?? 0) + 1;
      counts.set(bucket.id, next);
      return next;
    },
  };
}

describe('rate limit helpers', () => {
  it('keys signed-in callers by user id and anonymous callers by IP', () => {
    expect(getRateLimitKey('user-a', '1.1.1.1')).toBe('user:user-a');
    expect(getRateLimitKey(null, '1.1.1.1')).toBe('ip:1.1.1.1');
    expect(getRateLimitKey(undefined, '')).toBe('ip:unknown');
  });

  it('reads the first forwarded IP from Headers and Node header maps', () => {
    const headers = new Headers({ 'x-forwarded-for': ' 203.0.113.9, 10.0.0.1' });
    expect(getClientIp(headers)).toBe('203.0.113.9');
    expect(getClientIp({ 'x-real-ip': '198.51.100.4' })).toBe('198.51.100.4');
    expect(getClientIp({})).toBe('unknown');
  });

  it('aligns fixed windows to the configured window size', () => {
    expect(getWindowStart(1_700_000_123_456, 60_000).toISOString()).toBe(
      new Date(1_700_000_100_000).toISOString(),
    );
  });

  it('allows requests up to the group limit and then blocks with Retry-After', async () => {
    const store = memoryStore();
    const now = 1_700_000_100_000;
    const limit = RATE_LIMITS.tts.limit;

    for (let i = 1; i <= limit; i++) {
      const result = await consumeRateLimit('user:user-a', 'tts', store, now);
      expect(result.allowed).toBe(true);
      expect(result.count).toBe(i);
    }

    const blocked = await consumeRateLimit('user:user-a', 'tts', store, now + 5_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSec).toBe(55);
    expect(rateLimitExceededBody(blocked.retryAfterSec)).toEqual({
      error: 'RATE_LIMITED',
      message: 'Too many requests. Please wait a moment and try again.',
      retryAfter: 55,
    });
  });

  it('starts a new count when the next window begins', async () => {
    const store = memoryStore();
    const windowMs = RATE_LIMITS.signup.windowMs;
    const firstWindow = 1_700_000_000_000 - (1_700_000_000_000 % windowMs);

    await consumeRateLimit('ip:203.0.113.9', 'signup', store, firstWindow);
    const next = await consumeRateLimit('ip:203.0.113.9', 'signup', store, firstWindow + windowMs);
    expect(next.allowed).toBe(true);
    expect(next.count).toBe(1);
  });
});
