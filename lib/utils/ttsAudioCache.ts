import 'server-only';
import { createHash } from 'crypto';
import { getElevenLabsSpeed, getElevenLabsVoiceId } from './ttsConfig';

export const ELEVENLABS_TTS_MODEL = 'eleven_flash_v2_5';

/** Short-lived cache for TTS that has no persisted response row. */
export const TEMP_TTS_CACHE_TTL_MS = 10 * 60 * 1000;
export const TEMP_TTS_CACHE_MAX_ENTRIES = 100;

export type TtsAudio = {
  audio: string;
  mimeType: string;
};

type TempCacheEntry = {
  value: TtsAudio;
  expiresAt: number;
};

const inFlight = new Map<string, Promise<TtsAudio>>();
const tempCache = new Map<string, TempCacheEntry>();

export function cachedAudioOrNull(
  row: { audio: string | null; audioMimeType: string | null } | null | undefined,
): TtsAudio | null {
  if (row?.audio && row?.audioMimeType) {
    return { audio: row.audio, mimeType: row.audioMimeType };
  }
  return null;
}

export function tempTtsCacheKey(text: string, language: string): string {
  const voice = getElevenLabsVoiceId(language);
  return createHash('sha256')
    .update(JSON.stringify({ text, language, voice, model: ELEVENLABS_TTS_MODEL }))
    .digest('hex');
}

export function getTempTtsAudio(text: string, language: string): TtsAudio | null {
  const key = tempTtsCacheKey(text, language);
  const entry = tempCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    tempCache.delete(key);
    return null;
  }
  tempCache.delete(key);
  tempCache.set(key, entry);
  return entry.value;
}

export function setTempTtsAudio(text: string, language: string, value: TtsAudio): void {
  const key = tempTtsCacheKey(text, language);
  if (tempCache.has(key)) {
    tempCache.delete(key);
  }
  tempCache.set(key, {
    value,
    expiresAt: Date.now() + TEMP_TTS_CACHE_TTL_MS,
  });
  while (tempCache.size > TEMP_TTS_CACHE_MAX_ENTRIES) {
    const oldest = tempCache.keys().next().value;
    if (oldest === undefined) break;
    tempCache.delete(oldest);
  }
}

/**
 * Coalesce concurrent work for the same key onto one promise.
 * The map entry is cleared when the promise settles so a later retry can run.
 */
export function withInFlightTts(
  key: string,
  factory: () => Promise<TtsAudio>,
): Promise<TtsAudio> {
  const existing = inFlight.get(key);
  if (existing) return existing;

  const pending = factory().finally(() => {
    inFlight.delete(key);
  });
  inFlight.set(key, pending);
  return pending;
}

/**
 * After a conditional write, keep our audio only if we won the race.
 * If another writer stored first, return the stored clip instead.
 */
export async function pickStoredTtsAudio(
  synthesized: TtsAudio,
  writeCount: number,
  reRead: () => Promise<TtsAudio | null>,
): Promise<TtsAudio> {
  if (writeCount > 0) return synthesized;
  const stored = await reRead();
  return stored ?? synthesized;
}

export async function synthesizeSpeech(text: string, language: string): Promise<TtsAudio> {
  const voiceId = getElevenLabsVoiceId(language);
  const speed = getElevenLabsSpeed(language);

  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'xi-api-key': process.env.ELEVENLABS_API_KEY || '',
    },
    body: JSON.stringify({
      text,
      model_id: ELEVENLABS_TTS_MODEL,
      voice_settings: {
        speed,
        stability: 0.50,
        similarity_boost: 0.75,
        style: 0.0,
        use_speaker_boost: true,
      },
    }),
  });

  if (!response.ok) {
    throw new Error('Failed to convert text to speech');
  }

  const audioBlob = await response.blob();
  const audioArrayBuffer = await audioBlob.arrayBuffer();
  const audioBase64 = Buffer.from(audioArrayBuffer).toString('base64');

  return {
    audio: audioBase64,
    mimeType: audioBlob.type,
  };
}

export async function getOrSynthesizeTempTtsAudio(
  text: string,
  language: string,
): Promise<TtsAudio> {
  const cached = getTempTtsAudio(text, language);
  if (cached) return cached;

  return withInFlightTts(`temp:${tempTtsCacheKey(text, language)}`, async () => {
    const raced = getTempTtsAudio(text, language);
    if (raced) return raced;

    const synthesized = await synthesizeSpeech(text, language);
    setTempTtsAudio(text, language, synthesized);
    return synthesized;
  });
}

/** Test-only: clear in-flight work and the short-lived temp cache. */
export function resetTtsAudioCacheForTests(): void {
  inFlight.clear();
  tempCache.clear();
}
