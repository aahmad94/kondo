import prisma from '../database/prisma';
import { gateDailyResponseFeature } from '../stripe/subscriptionService';
import {
  cachedAudioOrNull,
  pickStoredTtsAudio,
  synthesizeSpeech,
  withInFlightTts,
  type TtsAudio,
} from '../utils/ttsAudioCache';

/**
 * Gets or generates audio for a community response with caching.
 *
 * Quota: counts at most once per (userId, communityResponseId) per UTC day.
 * Cache hits still record a consumption row so revisiting on a later day
 * counts again. Throws QuotaExceededError if the user is maxed out today.
 */
export async function getCommunityAudio(
  communityResponseId: string,
  text: string,
  language: string,
  userId?: string,
) {
  if (!communityResponseId) {
    throw new Error('Community response ID is required');
  }

  if (!text) {
    throw new Error('Text content is required');
  }

  if (!language) {
    throw new Error('Language is required');
  }

  const { commit: commitQuota } = await gateDailyResponseFeature('tts', userId, communityResponseId);

  try {
    // First, check if we already have the audio cached
    const existingCommunityResponse = await prisma.communityResponse.findUnique({
      where: { id: communityResponseId },
      select: {
        audio: true,
        audioMimeType: true
      }
    });

    if (!existingCommunityResponse) {
      throw new Error('Community response not found');
    }

    // DB cache hit: no ElevenLabs call needed. Still call commitQuota() so
    // this access counts toward today's quota — the gate above already
    // enforced free-user limits and the dedup logic ensures we count at most
    // once per (user, communityResponseId, day). The client-side
    // /api/stripe/check-and-record-usage path handles the parallel case
    // where the client short-circuits this endpoint entirely.
    const cached = cachedAudioOrNull(existingCommunityResponse);
    if (cached) {
      await commitQuota();
      return cached;
    }

    const audioResult = await getOrCreateCommunityAudio(communityResponseId, text, language);

    await commitQuota();
    return audioResult;
  } catch (error) {
    console.error('Error getting community audio:', error);
    throw error;
  }
}

async function readCommunityAudio(communityResponseId: string): Promise<TtsAudio | null> {
  const row = await prisma.communityResponse.findUnique({
    where: { id: communityResponseId },
    select: { audio: true, audioMimeType: true },
  });
  return cachedAudioOrNull(row);
}

async function getOrCreateCommunityAudio(
  communityResponseId: string,
  text: string,
  language: string,
): Promise<TtsAudio> {
  return withInFlightTts(`community:${communityResponseId}`, async () => {
    const existing = await readCommunityAudio(communityResponseId);
    if (existing) return existing;

    const synthesized = await synthesizeSpeech(text, language);
    const written = await prisma.communityResponse.updateMany({
      where: { id: communityResponseId, audio: null },
      data: {
        audio: synthesized.audio,
        audioMimeType: synthesized.mimeType,
      },
    });

    return pickStoredTtsAudio(
      synthesized,
      written.count,
      () => readCommunityAudio(communityResponseId),
    );
  });
}
