/**
 * @jest-environment node
 */
import { getServerSession } from 'next-auth';
import { enforceAppRateLimit } from '../../../lib/rateLimitHttp';
import {
  checkVoiceChatQuota,
  incrementVoiceChatUsage,
} from '../../../lib/stripe/subscriptionService';
import { clearVoiceSessionCache } from '../../../lib/gpt/voiceSessionCache';
import { POST } from '../../../app/api/xai-voice/session/route';

jest.mock('next-auth', () => ({
  getServerSession: jest.fn(),
}));

jest.mock('../../../pages/api/auth/[...nextauth]', () => ({
  authOptions: {},
}));

jest.mock('../../../lib/rateLimitHttp', () => ({
  enforceAppRateLimit: jest.fn(),
}));

jest.mock('../../../lib/stripe/subscriptionService', () => ({
  checkVoiceChatQuota: jest.fn(),
  incrementVoiceChatUsage: jest.fn(),
  quotaExceededResponse: jest.fn(() => ({
    error: 'QUOTA_EXCEEDED',
    quotaType: 'voice',
    message: 'quota exceeded',
  })),
}));

const getServerSessionMock = getServerSession as jest.MockedFunction<typeof getServerSession>;
const enforceAppRateLimitMock = enforceAppRateLimit as jest.MockedFunction<typeof enforceAppRateLimit>;
const checkVoiceChatQuotaMock = checkVoiceChatQuota as jest.MockedFunction<typeof checkVoiceChatQuota>;
const incrementVoiceChatUsageMock = incrementVoiceChatUsage as jest.MockedFunction<
  typeof incrementVoiceChatUsage
>;

const ALLOWED_QUOTA = {
  allowed: true,
  isPremium: false,
  current: 0,
  limit: 5,
  remaining: 5,
};

function sessionRequest(body: Record<string, unknown> = {}) {
  return new Request('http://localhost/api/xai-voice/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      responseText: 'konnichiwa',
      language: 'ja',
      responseId: 'resp-1',
      ...body,
    }),
  });
}

function mockMint(value: string, expiresAt: number) {
  (global.fetch as jest.Mock).mockResolvedValueOnce({
    ok: true,
    json: async () => ({ value, expires_at: expiresAt }),
  });
}

describe('POST /api/xai-voice/session', () => {
  const originalApiKey = process.env.XAI_VOICE_API_KEY;
  const fetchMock = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    clearVoiceSessionCache();
    process.env.XAI_VOICE_API_KEY = 'test-voice-key';
    global.fetch = fetchMock as unknown as typeof fetch;
    enforceAppRateLimitMock.mockResolvedValue(null);
    getServerSessionMock.mockResolvedValue({
      userId: 'user-1',
      user: { id: 'user-1' },
    } as any);
    checkVoiceChatQuotaMock.mockResolvedValue(ALLOWED_QUOTA);
    incrementVoiceChatUsageMock.mockResolvedValue(undefined);
  });

  afterAll(() => {
    process.env.XAI_VOICE_API_KEY = originalApiKey;
  });

  it('returns 401 when there is no session', async () => {
    getServerSessionMock.mockResolvedValue(null);

    const response = await POST(sessionRequest());

    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(incrementVoiceChatUsageMock).not.toHaveBeenCalled();
  });

  it('blocks minting when the weekly voice quota is exhausted', async () => {
    checkVoiceChatQuotaMock.mockResolvedValue({
      ...ALLOWED_QUOTA,
      allowed: false,
      current: 5,
      remaining: 0,
    });

    const response = await POST(sessionRequest());

    expect(response.status).toBe(429);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(incrementVoiceChatUsageMock).not.toHaveBeenCalled();
  });

  it('reuses an unexpired secret on reopen without minting or incrementing again', async () => {
    const expiresAt = Math.floor(Date.now() / 1000) + 600;
    mockMint('secret-one', expiresAt);

    const first = await POST(sessionRequest());
    const second = await POST(sessionRequest());

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    await expect(first.json()).resolves.toEqual(
      expect.objectContaining({ value: 'secret-one', expires_at: expiresAt }),
    );
    await expect(second.json()).resolves.toEqual(
      expect.objectContaining({ value: 'secret-one', expires_at: expiresAt }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(incrementVoiceChatUsageMock).toHaveBeenCalledTimes(1);
    expect(checkVoiceChatQuotaMock).toHaveBeenCalledTimes(1);
  });

  it('mints a new secret and counts once after the cached secret is inside the safety margin', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    mockMint('secret-short', nowSec + 30);
    mockMint('secret-fresh', nowSec + 600);

    const first = await POST(sessionRequest());
    const second = await POST(sessionRequest());

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    await expect(first.json()).resolves.toEqual(
      expect.objectContaining({ value: 'secret-short' }),
    );
    await expect(second.json()).resolves.toEqual(
      expect.objectContaining({ value: 'secret-fresh' }),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(incrementVoiceChatUsageMock).toHaveBeenCalledTimes(2);
  });

  it('does not reuse a secret across different response ids', async () => {
    const expiresAt = Math.floor(Date.now() / 1000) + 600;
    mockMint('secret-a', expiresAt);
    mockMint('secret-b', expiresAt);

    const first = await POST(sessionRequest({ responseId: 'resp-1' }));
    const second = await POST(sessionRequest({ responseId: 'resp-2' }));

    await expect(first.json()).resolves.toEqual(expect.objectContaining({ value: 'secret-a' }));
    await expect(second.json()).resolves.toEqual(expect.objectContaining({ value: 'secret-b' }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(incrementVoiceChatUsageMock).toHaveBeenCalledTimes(2);
  });
});
