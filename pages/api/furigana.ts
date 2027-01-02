import { NextApiRequest, NextApiResponse } from 'next';
import { generateFuriganaMarkup, generateFuriganaMarkupBatch } from '@/lib/utils/furiganaGenerate';
import { cacheFuriganaIfAllowed, resolveFuriganaResource } from '@/lib/utils/furiganaAccess';
import { normalizeFuriganaArray, normalizeFuriganaHtml } from '@/lib/utils/furiganaHtml';
import { requirePagesSessionUser } from '@/lib/user/session';
import { enforcePagesRateLimit } from '@/lib/rateLimitHttp';

export const config = {
  maxDuration: 60,
};

function isPersistedResponseId(responseId: unknown): responseId is string {
  return Boolean(
    typeof responseId === 'string' &&
    responseId &&
    responseId !== 'null' &&
    responseId !== 'undefined' &&
    !responseId.includes('temp') &&
    !responseId.includes('block')
  );
}

/**
 * Helper function to generate furigana for multiple expression blocks in a clarification
 */
async function handleClarificationFurigana(
  userId: string,
  blocks: Array<{ japaneseText: string; hiraganaText: string }>,
  responseId: string | undefined,
  res: NextApiResponse
) {
  let resource: Awaited<ReturnType<typeof resolveFuriganaResource>> | null = null;

  if (isPersistedResponseId(responseId)) {
    resource = await resolveFuriganaResource(userId, responseId);
    if (!resource.ok) {
      return res.status(resource.status).json({ error: resource.error });
    }

    if (resource.kind !== 'missing' && resource.furigana && resource.responseType === 'clarification') {
      const normalized = normalizeFuriganaArray(resource.furigana);
      if (normalized) {
        return res.status(200).json({ furiganaArray: JSON.stringify(normalized) });
      }
    }
  }

  const furiganaResults = await generateFuriganaMarkupBatch(
    blocks.map((block) => block.japaneseText),
  );
  const furiganaArrayString = JSON.stringify(furiganaResults);

  if (resource && isPersistedResponseId(responseId)) {
    try {
      await cacheFuriganaIfAllowed(resource, responseId, furiganaArrayString);
    } catch (dbError) {
      console.error('Error caching clarification furigana:', dbError);
    }
  }

  return res.status(200).json({ furiganaArray: furiganaArrayString });
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    if (!(await enforcePagesRateLimit(req, res, 'furigana'))) return;

    const userId = await requirePagesSessionUser(req, res);
    if (!userId) return;

    const { japaneseText, responseId, isClarification, clarificationBlocks } = req.body;

    // Handle clarification batch processing
    if (isClarification && clarificationBlocks && Array.isArray(clarificationBlocks)) {
      return await handleClarificationFurigana(userId, clarificationBlocks, responseId, res);
    }

    if (!japaneseText) {
      return res.status(400).json({ error: 'Japanese text is required' });
    }

    let resource: Awaited<ReturnType<typeof resolveFuriganaResource>> | null = null;

    if (isPersistedResponseId(responseId)) {
      resource = await resolveFuriganaResource(userId, responseId);
      if (!resource.ok) {
        return res.status(resource.status).json({ error: resource.error });
      }

      if (resource.kind !== 'missing') {
        const normalized = resource.furigana
          ? normalizeFuriganaHtml(resource.furigana)
          : null;
        if (normalized) {
          return res.status(200).json({ furigana: normalized });
        }
      }
    }

    const furiganaResult = await generateFuriganaMarkup(japaneseText);

    if (resource && isPersistedResponseId(responseId)) {
      try {
        await cacheFuriganaIfAllowed(resource, responseId, furiganaResult);
      } catch (dbError) {
        console.error('Error caching furigana:', dbError);
      }
    }

    res.status(200).json({ furigana: furiganaResult });
  } catch (error) {
    console.error('Error generating furigana:', error);
    res.status(500).json({ error: 'Failed to generate furigana' });
  }
}
