import { createHmac, timingSafeEqual } from 'crypto';

const UNSUBSCRIBE_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function getUnsubscribeSecret(): string | null {
  const secret = process.env.UNSUBSCRIBE_SECRET;
  return secret ? secret : null;
}

function signUnsubscribePayload(payload: string, secret: string): Buffer {
  return createHmac('sha256', secret).update(payload).digest();
}

/**
 * Generate unsubscribe token with optional language info.
 * Format: base64url(payload) + '.' + base64url(HMAC-SHA256(payload, UNSUBSCRIBE_SECRET))
 */
export async function generateUnsubscribeToken(userId: string, languageCode?: string): Promise<string> {
  const secret = getUnsubscribeSecret();
  if (!secret) {
    throw new Error('UNSUBSCRIBE_SECRET is not configured');
  }

  const lang = languageCode || 'all';
  const payload = `${userId}:${lang}:${Date.now()}`;
  const encodedPayload = Buffer.from(payload, 'utf8').toString('base64url');
  const encodedSignature = signUnsubscribePayload(payload, secret).toString('base64url');
  return `${encodedPayload}.${encodedSignature}`;
}

/**
 * Validate unsubscribe token and return userId and languageCode.
 * Unsigned legacy tokens are rejected.
 */
export async function validateUnsubscribeToken(token: string): Promise<{ userId: string; languageCode: string } | null> {
  try {
    const secret = getUnsubscribeSecret();
    if (!secret) {
      return null;
    }

    const parts = token.split('.');
    if (parts.length !== 2) {
      return null;
    }

    const [encodedPayload, encodedSignature] = parts;
    if (!encodedPayload || !encodedSignature) {
      return null;
    }

    const payload = Buffer.from(encodedPayload, 'base64url').toString('utf8');
    const expected = signUnsubscribePayload(payload, secret);
    const actual = Buffer.from(encodedSignature, 'base64url');
    if (expected.length !== actual.length) {
      return null;
    }
    if (!timingSafeEqual(expected, actual)) {
      return null;
    }

    const [userId, languageCode, timestamp] = payload.split(':');
    if (!userId || !languageCode || !timestamp) {
      return null;
    }

    const issuedAt = Number.parseInt(timestamp, 10);
    if (!Number.isFinite(issuedAt)) {
      return null;
    }

    if (Date.now() - issuedAt > UNSUBSCRIBE_TOKEN_TTL_MS) {
      return null;
    }

    return { userId, languageCode };
  } catch (error) {
    console.error('Error validating unsubscribe token:', error);
    return null;
  }
}
