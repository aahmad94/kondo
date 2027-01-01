/**
 * In-process cache of xAI realtime ephemeral secrets.
 *
 * Secrets last 600s. Reopening the voice modal for the same user+response
 * should reuse a still-valid secret instead of minting a new one and
 * incrementing weekly usage. Reuse only when more than 60s remain so the
 * client has time to open the WebSocket.
 *
 * This map is per Node process. A different serverless instance may miss
 * and mint again; that is accepted here to avoid a schema migration.
 */

export const VOICE_SECRET_TTL_SECONDS = 600;
export const VOICE_SECRET_REUSE_MARGIN_MS = 60_000;

export type CachedVoiceSecret = {
  value: string;
  expiresAt: unknown;
  expiresAtMs: number;
  instructions: string;
  model: string;
  responseText: string;
};

const cache = new Map<string, CachedVoiceSecret>();

export function voiceSessionCacheKey(
  userId: string,
  responseId: string | null | undefined,
  responseText: string,
): string {
  const trimmedId = typeof responseId === 'string' ? responseId.trim() : '';
  if (trimmedId && trimmedId !== 'null' && trimmedId !== 'undefined') {
    return `${userId}:${trimmedId}`;
  }
  return `${userId}:content:${hashResponseText(responseText)}`;
}

export function parseExpiresAtMs(expiresAt: unknown, nowMs = Date.now()): number {
  if (typeof expiresAt === 'number' && Number.isFinite(expiresAt)) {
    return expiresAt < 1e12 ? expiresAt * 1000 : expiresAt;
  }
  if (typeof expiresAt === 'string' && expiresAt.trim()) {
    const asNumber = Number(expiresAt);
    if (Number.isFinite(asNumber)) {
      return asNumber < 1e12 ? asNumber * 1000 : asNumber;
    }
    const parsed = Date.parse(expiresAt);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return nowMs + VOICE_SECRET_TTL_SECONDS * 1000;
}

export function getReusableVoiceSecret(
  key: string,
  responseText: string,
  nowMs = Date.now(),
): CachedVoiceSecret | null {
  const cached = cache.get(key);
  if (!cached) return null;

  if (cached.responseText !== responseText) {
    cache.delete(key);
    return null;
  }

  if (cached.expiresAtMs - nowMs <= VOICE_SECRET_REUSE_MARGIN_MS) {
    cache.delete(key);
    return null;
  }

  return cached;
}

export function cacheVoiceSecret(key: string, entry: CachedVoiceSecret): void {
  cache.set(key, entry);
  pruneExpired(Date.now());
}

export function clearVoiceSessionCache(): void {
  cache.clear();
}

function pruneExpired(nowMs: number): void {
  if (cache.size < 200) return;
  for (const [key, entry] of cache) {
    if (entry.expiresAtMs - nowMs <= VOICE_SECRET_REUSE_MARGIN_MS) {
      cache.delete(key);
    }
  }
}

function hashResponseText(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) {
    hash = ((hash << 5) + hash) ^ text.charCodeAt(i);
  }
  return (hash >>> 0).toString(16);
}
