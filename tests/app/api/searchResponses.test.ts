/**
 * @jest-environment node
 */
import { requireSessionUser } from '../../../lib/user/session';
import { enforceAppRateLimit } from '../../../lib/rateLimitHttp';
import { fuzzySearchResponses } from '../../../lib/database';
import { GET } from '../../../app/api/searchResponses/route';

jest.mock('../../../lib/user/session', () => ({
  requireSessionUser: jest.fn(),
}));

jest.mock('../../../lib/rateLimitHttp', () => ({
  enforceAppRateLimit: jest.fn(),
}));

jest.mock('../../../lib/database', () => ({
  fuzzySearchResponses: jest.fn(),
}));

const requireSessionUserMock = requireSessionUser as jest.MockedFunction<typeof requireSessionUser>;
const enforceAppRateLimitMock = enforceAppRateLimit as jest.MockedFunction<typeof enforceAppRateLimit>;
const fuzzySearchResponsesMock = fuzzySearchResponses as jest.MockedFunction<typeof fuzzySearchResponses>;

describe('GET /api/searchResponses', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    enforceAppRateLimitMock.mockResolvedValue(null);
  });

  it('returns 401 when there is no session', async () => {
    requireSessionUserMock.mockResolvedValue(null);

    const response = await GET(
      new Request('http://localhost/api/searchResponses?query=hello&languageCode=ja&userId=someone-else'),
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: 'Unauthorized' });
    expect(fuzzySearchResponsesMock).not.toHaveBeenCalled();
  });

  it('searches only the session user and ignores a query userId', async () => {
    requireSessionUserMock.mockResolvedValue('session-user');
    fuzzySearchResponsesMock.mockResolvedValue([
      {
        id: 'resp-1',
        content: 'session user card',
        rank: 1,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        isPaused: false,
        furigana: null,
        isFuriganaEnabled: false,
        isPhoneticEnabled: true,
        isKanaEnabled: true,
        breakdown: null,
        mobileBreakdown: null,
        bookmarks: {},
      },
    ]);

    const response = await GET(
      new Request('http://localhost/api/searchResponses?query=hello&languageCode=ja&userId=someone-else'),
    );

    expect(response.status).toBe(200);
    expect(fuzzySearchResponsesMock).toHaveBeenCalledWith('hello', 'session-user', 'ja');
    await expect(response.json()).resolves.toEqual([
      expect.objectContaining({ id: 'resp-1', content: 'session user card' }),
    ]);
  });
});
