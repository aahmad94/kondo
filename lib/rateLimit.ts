import 'server-only';
import prisma from '@/lib/database/prisma';

export const RATE_LIMIT_MESSAGE = 'Too many requests. Please wait a moment and try again.';

/**
 * Per-route-group caps. Tune here; handlers read these values.
 * Windows are fixed and stored in Postgres so limits hold across
 * Vercel instances and regions.
 */
export const RATE_LIMITS = {
  openai: { limit: 20, windowMs: 60_000 },
  breakdown: { limit: 30, windowMs: 60_000 },
  furigana: { limit: 40, windowMs: 60_000 },
  tts: { limit: 15, windowMs: 60_000 },
  voice: { limit: 8, windowMs: 60_000 },
  signup: { limit: 5, windowMs: 3_600_000 },
  email: { limit: 5, windowMs: 3_600_000 },
} as const;

export type RateLimitGroup = keyof typeof RATE_LIMITS;

export type RateLimitResult = {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSec: number;
  count: number;
};

export type RateLimitStore = {
  increment: (bucket: {
    id: string;
    key: string;
    routeGroup: string;
    windowStart: Date;
    expiresAt: Date;
  }) => Promise<number>;
};

type HeaderReader = {
  get(name: string): string | null | undefined;
};

type NodeHeaders = Record<string, string | string[] | undefined>;

export function getClientIp(headers: HeaderReader | NodeHeaders): string {
  const read = (name: string): string | undefined => {
    if (typeof (headers as HeaderReader).get === 'function') {
      const value = (headers as HeaderReader).get(name);
      return value ?? undefined;
    }
    const raw = (headers as NodeHeaders)[name];
    if (Array.isArray(raw)) return raw[0];
    return raw;
  };

  const forwarded = read('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }

  const realIp = read('x-real-ip')?.trim();
  if (realIp) return realIp;

  return 'unknown';
}

export function getRateLimitKey(userId: string | null | undefined, ip: string): string {
  if (userId) return `user:${userId}`;
  return `ip:${ip || 'unknown'}`;
}

export function getWindowStart(nowMs: number, windowMs: number): Date {
  return new Date(Math.floor(nowMs / windowMs) * windowMs);
}

export function rateLimitExceededBody(retryAfterSec: number) {
  return {
    error: 'RATE_LIMITED',
    message: RATE_LIMIT_MESSAGE,
    retryAfter: retryAfterSec,
  };
}

const prismaStore: RateLimitStore = {
  async increment(bucket) {
    const rows = await prisma.$queryRaw<Array<{ count: number }>>`
      INSERT INTO "RateLimitBucket" ("id", "key", "routeGroup", "windowStart", "count", "expiresAt", "updatedAt")
      VALUES (${bucket.id}, ${bucket.key}, ${bucket.routeGroup}, ${bucket.windowStart}, 1, ${bucket.expiresAt}, NOW())
      ON CONFLICT ("key", "routeGroup", "windowStart")
      DO UPDATE SET
        "count" = "RateLimitBucket"."count" + 1,
        "updatedAt" = NOW()
      RETURNING "count"
    `;
    const count = Number(rows[0]?.count);
    if (!Number.isFinite(count)) {
      throw new Error('Rate limit increment returned no count');
    }
    return count;
  },
};

export async function consumeRateLimit(
  key: string,
  group: RateLimitGroup,
  store: RateLimitStore = prismaStore,
  nowMs: number = Date.now(),
): Promise<RateLimitResult> {
  const { limit, windowMs } = RATE_LIMITS[group];
  const windowStart = getWindowStart(nowMs, windowMs);
  const expiresAt = new Date(windowStart.getTime() + windowMs);
  const id = `${key}:${group}:${windowStart.getTime()}`;
  const count = await store.increment({
    id,
    key,
    routeGroup: group,
    windowStart,
    expiresAt,
  });
  const retryAfterSec = Math.max(1, Math.ceil((expiresAt.getTime() - nowMs) / 1000));

  return {
    allowed: count <= limit,
    limit,
    remaining: Math.max(0, limit - count),
    retryAfterSec,
    count,
  };
}
