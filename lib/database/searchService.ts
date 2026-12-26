import 'server-only';
import prisma from './prisma';

interface SearchResult {
  id: string;
  content: string;
  rank: number;
  createdAt: Date;
  isPaused: boolean;
  furigana: string | null;
  isFuriganaEnabled: boolean;
  isPhoneticEnabled: boolean;
  isKanaEnabled: boolean;
  breakdown: string | null;
  mobileBreakdown: string | null;
  responseType?: 'clarification' | 'response' | 'instruction';
  bookmarks: Record<string, string>;
  source?: 'local' | 'imported' | 'seed';
  communityResponseId?: string | null;
  communityResponse?: {
    id: string;
    isActive: boolean;
    creatorAlias: string;
  } | null;
  isSharedToCommunity?: boolean;
  note?: string | null;
}

type SearchRow = Record<string, unknown>;

function readField<T>(row: SearchRow, ...keys: string[]): T | undefined {
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== null) {
      return row[key] as T;
    }
  }
  return undefined;
}

async function runSearchFunction(
  kind: 'fuzzy' | 'ilike',
  query: string,
  userId: string,
  languageCode: string,
): Promise<SearchRow[]> {
  if (kind === 'fuzzy') {
    return prisma.$queryRaw<SearchRow[]>`
      SELECT * FROM fuzzy_search_responses(${query}, ${userId}, ${languageCode})
    `;
  }

  return prisma.$queryRaw<SearchRow[]>`
    SELECT * FROM ilike_search_responses(${query}, ${userId}, ${languageCode})
  `;
}

export async function fuzzySearchResponses(query: string, userId: string, languageCode: string): Promise<SearchResult[]> {
  try {
    let searchResults = await runSearchFunction('fuzzy', query, userId, languageCode);

    if (!searchResults.length) {
      searchResults = await runSearchFunction('ilike', query, userId, languageCode);
    }

    if (searchResults.length === 0) {
      return [];
    }

    const responseIds = searchResults
      .map((result) => readField<string>(result, 'id'))
      .filter((id): id is string => Boolean(id));

    const responsesWithMetadata = await prisma.gPTResponse.findMany({
      where: {
        id: { in: responseIds },
        userId,
      },
      select: {
        id: true,
        source: true,
        communityResponseId: true,
        communityResponse: {
          select: {
            id: true,
            isActive: true,
            creatorAlias: true
          }
        },
        originalCommunityPost: {
          select: {
            id: true,
            isActive: true
          }
        }
      }
    });

    const metadataMap = new Map();
    responsesWithMetadata.forEach(response => {
      const isSharedToCommunity = response.source === 'local' && response.originalCommunityPost?.isActive === true;
      metadataMap.set(response.id, {
        source: response.source,
        communityResponseId: response.communityResponseId,
        communityResponse: response.communityResponse,
        isSharedToCommunity
      });
    });

    return searchResults.flatMap((result) => {
      const id = readField<string>(result, 'id');
      if (!id || !metadataMap.has(id)) {
        return [];
      }

      const createdAt = readField<Date | string>(result, 'createdAt', 'createdat');
      return [{
        id,
        content: readField<string>(result, 'content') || '',
        rank: readField<number>(result, 'rank') ?? 1,
        createdAt: createdAt ? new Date(createdAt) : new Date(0),
        isPaused: Boolean(readField<boolean>(result, 'isPaused', 'ispaused')),
        furigana: readField<string>(result, 'furigana') || null,
        isFuriganaEnabled: Boolean(readField<boolean>(result, 'isFuriganaEnabled', 'isfuriganaenabled')),
        isPhoneticEnabled: readField<boolean>(result, 'isPhoneticEnabled', 'isphoneticenabled') ?? true,
        isKanaEnabled: Boolean(readField<boolean>(result, 'isKanaEnabled', 'iskanaenabled')),
        breakdown: readField<string>(result, 'breakdown') || null,
        mobileBreakdown: readField<string>(result, 'mobileBreakdown', 'mobilebreakdown') || null,
        responseType: (readField<SearchResult['responseType']>(result, 'responseType', 'responsetype') || 'response'),
        bookmarks: readField<Record<string, string>>(result, 'bookmarks') || {},
        decks: readField<Record<string, string>>(result, 'bookmarks') || {},
        note: readField<string>(result, 'note') || null,
        ...metadataMap.get(id),
      }];
    });
  } catch (error) {
    console.error('Error in search:', error);
    throw error;
  }
}
