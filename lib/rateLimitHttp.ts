import 'server-only';
import type { NextApiRequest, NextApiResponse } from 'next';
import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { headers } from 'next/headers';
import { authOptions } from '@/pages/api/auth/[...nextauth]';
import { getSessionUserId } from '@/lib/user/session';
import {
  consumeRateLimit,
  getClientIp,
  getRateLimitKey,
  rateLimitExceededBody,
  RATE_LIMIT_MESSAGE,
  type RateLimitGroup,
} from '@/lib/rateLimit';

export async function enforcePagesRateLimit(
  req: NextApiRequest,
  res: NextApiResponse,
  group: RateLimitGroup,
  userId?: string | null,
): Promise<boolean> {
  try {
    const sessionUserId = userId === undefined
      ? getSessionUserId(await getServerSession(req, res, authOptions))
      : userId;
    const result = await consumeRateLimit(
      getRateLimitKey(sessionUserId, getClientIp(req.headers)),
      group,
    );
    if (result.allowed) return true;

    res.setHeader('Retry-After', String(result.retryAfterSec));
    res.status(429).json(rateLimitExceededBody(result.retryAfterSec));
    return false;
  } catch (error) {
    console.error(`[rateLimit] ${group} check failed:`, error);
    res.status(503).json({
      error: 'RATE_LIMIT_UNAVAILABLE',
      message: 'Request throttling is temporarily unavailable. Try again shortly.',
    });
    return false;
  }
}

export async function enforceAppRateLimit(
  request: Request,
  group: RateLimitGroup,
  userId?: string | null,
): Promise<NextResponse | null> {
  try {
    const sessionUserId = userId === undefined
      ? getSessionUserId(await getServerSession(authOptions))
      : userId;
    const result = await consumeRateLimit(
      getRateLimitKey(sessionUserId, getClientIp(request.headers)),
      group,
    );
    if (result.allowed) return null;

    return NextResponse.json(rateLimitExceededBody(result.retryAfterSec), {
      status: 429,
      headers: { 'Retry-After': String(result.retryAfterSec) },
    });
  } catch (error) {
    console.error(`[rateLimit] ${group} check failed:`, error);
    return NextResponse.json(
      {
        error: 'RATE_LIMIT_UNAVAILABLE',
        message: 'Request throttling is temporarily unavailable. Try again shortly.',
      },
      { status: 503 },
    );
  }
}

export async function enforceActionRateLimit(
  group: RateLimitGroup,
  userId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const headerStore = await headers();
    const result = await consumeRateLimit(
      getRateLimitKey(userId, getClientIp(headerStore)),
      group,
    );
    if (result.allowed) return { ok: true };
    return { ok: false, error: RATE_LIMIT_MESSAGE };
  } catch (error) {
    console.error(`[rateLimit] ${group} action check failed:`, error);
    return {
      ok: false,
      error: 'Request throttling is temporarily unavailable. Try again shortly.',
    };
  }
}
