import {
  cacheVoiceSecret,
  clearVoiceSessionCache,
  getReusableVoiceSecret,
  parseExpiresAtMs,
  voiceSessionCacheKey,
  VOICE_SECRET_REUSE_MARGIN_MS,
} from '../../../lib/gpt/voiceSessionCache';

describe('voiceSessionCache', () => {
  beforeEach(() => {
    clearVoiceSessionCache();
  });

  it('keys by user and response id when a response id is present', () => {
    expect(voiceSessionCacheKey('user-1', 'resp-9', 'hello')).toBe('user-1:resp-9');
  });

  it('falls back to a content hash when response id is missing', () => {
    const keyA = voiceSessionCacheKey('user-1', null, 'same text');
    const keyB = voiceSessionCacheKey('user-1', '', 'same text');
    const keyC = voiceSessionCacheKey('user-1', null, 'other text');
    expect(keyA).toBe(keyB);
    expect(keyA).not.toBe(keyC);
    expect(keyA.startsWith('user-1:content:')).toBe(true);
  });

  it('parses unix-second and unix-millisecond expiry values', () => {
    expect(parseExpiresAtMs(1_700_000_000)).toBe(1_700_000_000_000);
    expect(parseExpiresAtMs(1_700_000_000_000)).toBe(1_700_000_000_000);
  });

  it('reuses a secret only while more than the safety margin remains', () => {
    const now = 1_700_000_000_000;
    const key = 'user-1:resp-9';
    cacheVoiceSecret(key, {
      value: 'secret-a',
      expiresAt: Math.floor((now + 120_000) / 1000),
      expiresAtMs: now + 120_000,
      instructions: 'tutor',
      model: 'grok-voice',
      responseText: 'hello',
    });

    expect(getReusableVoiceSecret(key, 'hello', now)?.value).toBe('secret-a');
    expect(
      getReusableVoiceSecret(key, 'hello', now + 120_000 - VOICE_SECRET_REUSE_MARGIN_MS),
    ).toBeNull();
  });
});
