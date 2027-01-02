import 'server-only';
import prisma from '@/lib/database/prisma';

export type FuriganaResourceHit = {
  ok: true;
  kind: 'gpt' | 'community';
  canWrite: boolean;
  furigana: string | null;
  responseType: string;
};

export type FuriganaResourceResult =
  | FuriganaResourceHit
  | { ok: true; kind: 'missing' }
  | { ok: false; status: 403; error: string };

/**
 * One lookup for cache + ownership. GPT rows are private to the session user.
 * Community rows are readable by any signed-in user; only the creator may write.
 * Seed copies live on the user's own GPTResponse rows, so they follow the GPT path.
 */
export async function resolveFuriganaResource(
  userId: string,
  responseId: string,
): Promise<FuriganaResourceResult> {
  const [communityResponse, gptResponse] = await Promise.all([
    prisma.communityResponse.findUnique({
      where: { id: responseId },
      select: { id: true, creatorUserId: true, furigana: true, responseType: true },
    }),
    prisma.gPTResponse.findUnique({
      where: { id: responseId },
      select: { id: true, userId: true, furigana: true, responseType: true },
    }),
  ]);

  if (communityResponse) {
    return {
      ok: true,
      kind: 'community',
      canWrite: communityResponse.creatorUserId === userId,
      furigana: communityResponse.furigana,
      responseType: communityResponse.responseType,
    };
  }

  if (gptResponse) {
    if (gptResponse.userId !== userId) {
      return { ok: false, status: 403, error: 'Forbidden' };
    }
    return {
      ok: true,
      kind: 'gpt',
      canWrite: true,
      furigana: gptResponse.furigana,
      responseType: gptResponse.responseType,
    };
  }

  return { ok: true, kind: 'missing' };
}

export async function cacheFuriganaIfAllowed(
  resource: FuriganaResourceResult,
  responseId: string,
  furigana: string,
): Promise<void> {
  if (!resource.ok || resource.kind === 'missing' || !resource.canWrite) {
    return;
  }

  if (resource.kind === 'community') {
    await prisma.communityResponse.update({
      where: { id: responseId },
      data: { furigana },
    });
    return;
  }

  await prisma.gPTResponse.update({
    where: { id: responseId },
    data: { furigana },
  });
}
