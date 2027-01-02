import 'server-only';
import prisma from '../database/prisma';
import { getUserLanguageId } from '../user/languageService';
import { updateStreakOnActivity, type StreakData } from '../user/streakService';
import { gateDailyResponseFeature } from '../stripe/subscriptionService';
import {
  cachedAudioOrNull,
  getOrSynthesizeTempTtsAudio,
  pickStoredTtsAudio,
  synthesizeSpeech,
  withInFlightTts,
  type TtsAudio,
} from '../utils/ttsAudioCache';
import { ensureBreakdownPair } from './ensureBreakdownPair';

type ValidRank = 1 | 2 | 3;

/**
 * Creates a new GPT response with user's preferred language
 * Also updates the user's streak if adding to a bookmark.
 *
 * Note: the per-user weekly response quota is enforced and incremented at the
 * generation boundary (pages/api/openai.ts), not here, since the expensive
 * resource is the GPT call — not the DB insert.
 */
export async function createGPTResponse(content: string, userId: string, bookmarkId?: string, responseType: string = 'response') {
  try {
    // Get user's language ID (with fallback to Japanese)
    const languageId = await getUserLanguageId(userId);

    // Look up language code to set language-aware defaults
    const language = await prisma.language.findUnique({
      where: { id: languageId },
      select: { code: true },
    });
    const isJapanese = language?.code === 'ja';

    const newResponse = await prisma.gPTResponse.create({
      data: {
        content,
        responseType,
        isFuriganaEnabled: isJapanese,
        isPhoneticEnabled: true,
        isKanaEnabled: !isJapanese,
        user: {
          connect: { id: userId },
        },
        language: {
          connect: { id: languageId },
        },
        ...(bookmarkId && {
          bookmarks: {
            connect: { id: bookmarkId },
          },
        }),
      },
    });

    // Update streak if response is added to a bookmark (deck)
    let streakData: StreakData | undefined;
    if (bookmarkId) {
      streakData = await updateStreakOnActivity(userId);
    }

    return { response: newResponse, streakData };
  } catch (error) {
    console.error('Error creating GPT response:', error);
    throw error;
  }
}

/**
 * Gets all user responses by their preferred language with bookmark dictionary format
 * Supports pagination with page and limit parameters
 */
export async function getAllUserResponsesByLanguage(
  userId: string,
  page: number = 1,
  limit: number = 20
) {
  try {
    // Get user's language ID (with fallback to Japanese)
    const languageId = await getUserLanguageId(userId);

    const offset = (page - 1) * limit;

    // Get responses and total count
    const [responses, totalCount] = await Promise.all([
      prisma.gPTResponse.findMany({
        where: {
          userId: userId,
          languageId: languageId
        },
        select: {
          id: true,
          content: true,
          rank: true,
          isPaused: true,
          bookmarks: {
            select: {
              id: true,
              title: true
            }
          },
          createdAt: true,
          updatedAt: true,
          furigana: true,
          isFuriganaEnabled: true,
          isPhoneticEnabled: true,
          isKanaEnabled: true,
          breakdown: true,
          mobileBreakdown: true,
          responseType: true,
          source: true,
          communityResponseId: true,
          note: true,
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
        },
        orderBy: {
          createdAt: 'desc'
        },
        skip: offset,
        take: limit
      }),
      prisma.gPTResponse.count({
        where: {
          userId: userId,
          languageId: languageId
        }
      })
    ]);

    // Transform bookmarks into a dictionary format
    const transformedResponses = responses.map(response => {
      // Determine if this response has been shared to community
      // For local responses: check if there's an active originalCommunityPost
      // For imported responses: they can't be shared (handled by source check in frontend)
      const isSharedToCommunity = response.source === 'local' && response.originalCommunityPost?.isActive === true;
      
      return {
        ...response,
        decks: response.bookmarks.reduce((acc, bookmark) => {
          acc[bookmark.id] = bookmark.title;
          return acc;
        }, {} as Record<string, string>),
        isSharedToCommunity
      };
    });

    return {
      responses: transformedResponses,
      totalCount,
      hasMore: offset + limit < totalCount
    };
  } catch (error) {
    console.error('Error fetching all user responses by language:', error);
    throw error;
  }
}

export async function updateGPTResponseRank(gptResponseId: string, rank: number) {
  // Validate rank
  if (![1, 2, 3].includes(rank)) {
    throw new Error('Invalid rank value. Rank must be 1, 2, or 3.');
  }

  try {
    const updatedResponse = await prisma.gPTResponse.update({
      where: {
        id: gptResponseId,
      },
      data: {
        rank: rank as ValidRank,
      },
    });

    return updatedResponse;
  } catch (error) {
    console.error('Error updating GPT response rank:', error);
    throw error;
  }
}

export async function getUserResponses(userId: string) {
  try {
    const responses = await prisma.gPTResponse.findMany({
      where: {
        userId: userId,
        NOT: {
          bookmarks: {
            some: {
              title: 'daily summary'
            }
          }
        }
      },
      orderBy: [
        { rank: 'desc' },     // Higher ranks first
        { createdAt: 'asc' }  // Newly created items (later date) with same rank are futher down
      ],
      select: {
        id: true,
        content: true,
        rank: true,
        createdAt: true,
        furigana: true,
        isFuriganaEnabled: true,
        isPhoneticEnabled: true,
        isKanaEnabled: true
      }
    });

    return responses;
  } catch (error) {
    console.error('Error fetching user responses:', error);
    throw error;
  }
}

export async function toggleResponsePause(responseId: string, isPaused: boolean) {
  if (!responseId) {
    throw new Error('Response ID is required');
  }

  if (typeof isPaused !== 'boolean') {
    throw new Error('isPaused must be a boolean value');
  }

  try {
    // Check if the response exists
    const response = await prisma.gPTResponse.findUnique({
      where: { id: responseId }
    });

    if (!response) {
      throw new Error('Response not found');
    }

    // Update the response's isPaused status
    const updatedResponse = await prisma.gPTResponse.update({
      where: { id: responseId },
      data: { isPaused },
      select: { id: true, isPaused: true }
    });

    return updatedResponse;
  } catch (error) {
    console.error('Error toggling response pause state:', error);
    throw error;
  }
}

export async function getUserResponseStats(userId: string, language: string) {
  try {
    // First, get all responses without any filtering
    const allResponses = await prisma.gPTResponse.findMany({
      where: {
        userId: userId,
        language: {
          code: language
        }
      },
      select: {
        rank: true,
        bookmarks: {
          select: {
            title: true
          }
        }
      }
    });

    const total = allResponses.length;
    const rank1 = allResponses.filter(r => r.rank === 1).length;
    const rank2 = allResponses.filter(r => r.rank === 2).length;
    const rank3 = allResponses.filter(r => r.rank === 3).length;

    const stats = {
      total,
      rank1: {
        count: rank1,
        percentage: total > 0 ? Math.round((rank1 / total) * 100) : 0
      },
      rank2: {
        count: rank2,
        percentage: total > 0 ? Math.round((rank2 / total) * 100) : 0
      },
      rank3: {
        count: rank3,
        percentage: total > 0 ? Math.round((rank3 / total) * 100) : 0
      }
    };

    return stats;
  } catch (error) {
    console.error('Error fetching user response stats:', error);
    throw error;
  }
}


export async function convertTextToSpeech(text: string, language: string, responseId?: string, userId?: string) {
  if (!text) {
    throw new Error('Text content is required');
  }

  if (!language) {
    throw new Error('Language is required');
  }

  // Quota gate: counts at most once per (userId, responseId) per UTC day.
  // Throws QuotaExceededError up front if the user is maxed out today.
  // Missing userId fails closed in the gate.
  const { commit: commitQuota } = await gateDailyResponseFeature('tts', userId, responseId);

  try {
    let persistTarget: { table: 'gpt' | 'seed'; id: string } | null = null;

    // Only check database if we have a responseId
    if (responseId) {
      const existingResponse = await prisma.gPTResponse.findUnique({
        where: { id: responseId },
        select: {
          audio: true,
          audioMimeType: true,
          source: true,
          seedResponseId: true,
        }
      });

      const cached = cachedAudioOrNull(existingResponse);
      if (cached) {
        // DB cache hit: no ElevenLabs call needed. Still call commitQuota()
        // so this access counts toward today's quota — the gate above
        // already enforced free-user limits and the dedup logic ensures we
        // count at most once per (user, responseId, day). The client-side
        // /api/stripe/check-and-record-usage path handles the parallel case
        // where the client short-circuits this endpoint entirely.
        await commitQuota();
        return cached;
      }

      // Seed copies share catalog audio instead of duplicating the blob
      if (existingResponse?.seedResponseId) {
        const catalog = await prisma.seedResponse.findUnique({
          where: { id: existingResponse.seedResponseId },
          select: { audio: true, audioMimeType: true },
        });
        const catalogCached = cachedAudioOrNull(catalog);
        if (catalogCached) {
          await commitQuota();
          return catalogCached;
        }
        persistTarget = { table: 'seed', id: existingResponse.seedResponseId };
      } else if (existingResponse) {
        persistTarget = { table: 'gpt', id: responseId };
      }
    }

    // Persisted cards share one in-flight synthesis and a DB winner-picker.
    // Unsaved / temp ids use a short-lived process cache keyed by text+voice.
    const audioResult = persistTarget
      ? await getOrCreatePersistedTtsAudio(persistTarget, text, language)
      : await getOrSynthesizeTempTtsAudio(text, language);

    await commitQuota();
    return audioResult;
  } catch (error) {
    console.error('Error converting text to speech:', error);
    throw error;
  }
}

async function readGptResponseAudio(responseId: string): Promise<TtsAudio | null> {
  const row = await prisma.gPTResponse.findUnique({
    where: { id: responseId },
    select: { audio: true, audioMimeType: true },
  });
  return cachedAudioOrNull(row);
}

async function readSeedResponseAudio(seedResponseId: string): Promise<TtsAudio | null> {
  const row = await prisma.seedResponse.findUnique({
    where: { id: seedResponseId },
    select: { audio: true, audioMimeType: true },
  });
  return cachedAudioOrNull(row);
}

async function getOrCreatePersistedTtsAudio(
  target: { table: 'gpt' | 'seed'; id: string },
  text: string,
  language: string,
): Promise<TtsAudio> {
  const inFlightKey = `${target.table}:${target.id}`;

  return withInFlightTts(inFlightKey, async () => {
    const existing = target.table === 'seed'
      ? await readSeedResponseAudio(target.id)
      : await readGptResponseAudio(target.id);
    if (existing) return existing;

    const synthesized = await synthesizeSpeech(text, language);
    const data = {
      audio: synthesized.audio,
      audioMimeType: synthesized.mimeType,
    };

    const written = target.table === 'seed'
      ? await prisma.seedResponse.updateMany({
          where: { id: target.id, audio: null },
          data,
        })
      : await prisma.gPTResponse.updateMany({
          where: { id: target.id, audio: null },
          data,
        });

    return pickStoredTtsAudio(
      synthesized,
      written.count,
      () => target.table === 'seed'
        ? readSeedResponseAudio(target.id)
        : readGptResponseAudio(target.id),
    );
  });
}

export async function getBreakdown(text: string, language: string, responseId?: string, isMobile?: boolean, userId?: string) {
  if (!text) {
    throw new Error('Text content is required');
  }

  if (!language) {
    throw new Error('Language is required');
  }

  // Quota gate: counts at most once per (userId, responseId) per UTC day.
  // Throws QuotaExceededError up front if the user is maxed out today.
  // Missing userId fails closed in the gate.
  const { commit: commitQuota } = await gateDailyResponseFeature('breakdown', userId, responseId);

  try {
    // Extract content between 1/ and 2/ using regex
    const match = text.match(/1\/\s*([\s\S]*?)\s*2\//);
    if (!match || !match[1]) {
      throw new Error('Could not extract content for breakdown');
    }

    const content = match[1].trim();

    // Find the last numbered line by finding all numbers and getting the max
    const numbers = [...text.matchAll(/(\d+)\//g)].map(match => parseInt(match[1]));
    const lastNumber = Math.max(...numbers);

    // Extract content from the last numbered line (original user input)
    const lastLineRegex = new RegExp(`${lastNumber}/\\s*([^\\r\\n]*)`);
    const lastLineMatch = text.match(lastLineRegex);
    const originalUserInput = lastLineMatch ? lastLineMatch[1].trim() : '';

    // Combine content with original user input
    const combinedContent = content + '\n' + originalUserInput;

    const existingResponse = responseId
      ? await prisma.gPTResponse.findUnique({
          where: { id: responseId },
          select: { breakdown: true, mobileBreakdown: true }
        })
      : null;

    // Both viewports already cached: return the requested one. No model
    // call, so daily breakdown quota is not consumed here. The client-side
    // /api/stripe/check-and-record-usage path still records a view when it
    // short-circuits this endpoint.
    if (existingResponse?.breakdown && existingResponse?.mobileBreakdown) {
      const requestedBreakdown = isMobile ? existingResponse.mobileBreakdown : existingResponse.breakdown;
      return {
        breakdown: requestedBreakdown,
        desktopBreakdown: existingResponse.breakdown,
        mobileBreakdown: existingResponse.mobileBreakdown
      };
    }

    // One desktop model call fills both viewports. Mobile text is derived
    // from the desktop table; the mobile prompt is only a parse fallback.
    const pair = await ensureBreakdownPair({
      combinedContent,
      languageCode: language,
      desktop: existingResponse?.breakdown,
      mobile: existingResponse?.mobileBreakdown,
    });

    if (responseId && existingResponse) {
      await prisma.gPTResponse.update({
        where: { id: responseId },
        data: {
          breakdown: pair.desktop,
          mobileBreakdown: pair.mobile,
        }
      });
    }

    // Count quota only when a model call actually ran.
    if (pair.usedLlm) {
      await commitQuota();
    }

    return {
      breakdown: isMobile ? pair.mobile : pair.desktop,
      desktopBreakdown: pair.desktop,
      mobileBreakdown: pair.mobile
    };
  } catch (error) {
    console.error('Error generating breakdown:', error);
    throw error;
  }
}

export async function updateFuriganaEnabled(responseId: string, isFuriganaEnabled: boolean) {
  if (!responseId) {
    throw new Error('Response ID is required');
  }

  if (typeof isFuriganaEnabled !== 'boolean') {
    throw new Error('isFuriganaEnabled must be a boolean value');
  }

  // Check if responseId includes 'temp' - if so, skip database operations
  if (responseId.includes('temp')) {
    console.log(`Skipping database update for temp response: ${responseId}`);
    return { id: responseId, isFuriganaEnabled };
  }

  try {
    // Check if the response exists
    const response = await prisma.gPTResponse.findUnique({
      where: { id: responseId }
    });

    if (!response) {
      throw new Error('Response not found');
    }

    // Update the furigana enabled state for the response
    const updatedResponse = await prisma.gPTResponse.update({
      where: { id: responseId },
      data: { isFuriganaEnabled },
      select: { id: true, isFuriganaEnabled: true }
    });

    return updatedResponse;
  } catch (error) {
    console.error('Error updating furigana enabled state:', error);
    throw error;
  }
}

export async function updatePhoneticEnabled(responseId: string, isPhoneticEnabled: boolean) {
  if (!responseId) {
    throw new Error('Response ID is required');
  }

  if (typeof isPhoneticEnabled !== 'boolean') {
    throw new Error('isPhoneticEnabled must be a boolean value');
  }

  // Check if responseId includes 'temp' - if so, skip database operations
  if (responseId.includes('temp')) {
    console.log(`Skipping database update for temp response: ${responseId}`);
    return { id: responseId, isPhoneticEnabled };
  }

  try {
    // Check if the response exists
    const response = await prisma.gPTResponse.findUnique({
      where: { id: responseId }
    });

    if (!response) {
      throw new Error('Response not found');
    }

    // Update the phonetic enabled state for the response
    const updatedResponse = await prisma.gPTResponse.update({
      where: { id: responseId },
      data: { isPhoneticEnabled },
      select: { id: true, isPhoneticEnabled: true }
    });

    return updatedResponse;
  } catch (error) {
    console.error('Error updating phonetic enabled state:', error);
    throw error;
  }
}

export async function updateKanaEnabled(responseId: string, isKanaEnabled: boolean) {
  if (!responseId) {
    throw new Error('Response ID is required');
  }

  if (typeof isKanaEnabled !== 'boolean') {
    throw new Error('isKanaEnabled must be a boolean value');
  }

  // Check if responseId includes 'temp' - if so, skip database operations
  if (responseId.includes('temp')) {
    console.log(`Skipping database update for temp response: ${responseId}`);
    return { id: responseId, isKanaEnabled };
  }

  try {
    // Check if the response exists
    const response = await prisma.gPTResponse.findUnique({
      where: { id: responseId }
    });

    if (!response) {
      throw new Error('Response not found');
    }

    // Update the kana enabled state for the response
    const updatedResponse = await prisma.gPTResponse.update({
      where: { id: responseId },
      data: { isKanaEnabled },
      select: { id: true, isKanaEnabled: true }
    });

    return updatedResponse;
  } catch (error) {
    console.error('Error updating kana enabled state:', error);
    throw error;
  }
} 