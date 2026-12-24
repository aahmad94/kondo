import 'server-only';
import type { NextApiRequest, NextApiResponse } from 'next';
import type { Session } from 'next-auth';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/pages/api/auth/[...nextauth]';
import prisma from '@/lib/database/prisma';

export function getSessionUserId(session: Session | null | undefined): string | null {
  if (!session) return null;
  return session.userId || session.user?.id || null;
}

/** App Router / server-action helper. Returns null when signed out. */
export async function requireSessionUser(): Promise<string | null> {
  const session = await getServerSession(authOptions);
  return getSessionUserId(session);
}

/**
 * Pages API helper. Writes 401 and returns null when signed out so handlers
 * can `if (!userId) return;`.
 */
export async function requirePagesSessionUser(
  req: NextApiRequest,
  res: NextApiResponse,
): Promise<string | null> {
  const session = await getServerSession(req, res, authOptions);
  const userId = getSessionUserId(session);
  if (!userId) {
    res.status(401).json({ error: 'Unauthorized', message: 'Unauthorized' });
    return null;
  }
  return userId;
}

type OwnershipMiss = { ok: false; status: 403 | 404; error: string };

export async function assertOwnedBookmark(
  userId: string,
  bookmarkId: string,
): Promise<
  | { ok: true; bookmark: { id: string; userId: string; languageId: string; title: string } }
  | OwnershipMiss
> {
  const bookmark = await prisma.bookmark.findUnique({
    where: { id: bookmarkId },
    select: { id: true, userId: true, languageId: true, title: true },
  });
  if (!bookmark) return { ok: false, status: 404, error: 'Bookmark not found' };
  if (bookmark.userId !== userId) return { ok: false, status: 403, error: 'Forbidden' };
  return { ok: true, bookmark };
}

export async function assertOwnedGptResponse(
  userId: string,
  responseId: string,
): Promise<{ ok: true; response: { id: string; userId: string } } | OwnershipMiss> {
  const response = await prisma.gPTResponse.findUnique({
    where: { id: responseId },
    select: { id: true, userId: true },
  });
  if (!response) return { ok: false, status: 404, error: 'Response not found' };
  if (response.userId !== userId) return { ok: false, status: 403, error: 'Forbidden' };
  return { ok: true, response };
}

/**
 * GPT rows are private. Community rows are readable by any signed-in user.
 * Missing ids are treated as unsaved client-side cards (no cache).
 */
export async function resolveStudyResource(
  userId: string,
  responseId: string,
): Promise<
  | { kind: 'community' }
  | { kind: 'gpt' }
  | { kind: 'missing' }
  | OwnershipMiss
> {
  const [communityResponse, gptResponse] = await Promise.all([
    prisma.communityResponse.findUnique({
      where: { id: responseId },
      select: { id: true },
    }),
    prisma.gPTResponse.findUnique({
      where: { id: responseId },
      select: { id: true, userId: true },
    }),
  ]);

  if (communityResponse) return { kind: 'community' };
  if (gptResponse) {
    if (gptResponse.userId !== userId) {
      return { ok: false, status: 403, error: 'Forbidden' };
    }
    return { kind: 'gpt' };
  }
  return { kind: 'missing' };
}
