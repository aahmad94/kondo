/**
 * @jest-environment node
 */
import { createMocks } from 'node-mocks-http';
import handler from '../../../pages/api/furigana';
import { requirePagesSessionUser } from '../../../lib/user/session';
import { enforcePagesRateLimit } from '../../../lib/rateLimitHttp';
import {
  cacheFuriganaIfAllowed,
  resolveFuriganaResource,
} from '../../../lib/utils/furiganaAccess';
import { generateFuriganaMarkup, generateFuriganaMarkupBatch } from '../../../lib/utils/furiganaGenerate';

jest.mock('../../../lib/user/session', () => ({
  requirePagesSessionUser: jest.fn(),
}));

jest.mock('../../../lib/rateLimitHttp', () => ({
  enforcePagesRateLimit: jest.fn(),
}));

jest.mock('../../../lib/utils/furiganaAccess', () => ({
  resolveFuriganaResource: jest.fn(),
  cacheFuriganaIfAllowed: jest.fn(),
}));

jest.mock('../../../lib/utils/furiganaGenerate', () => ({
  generateFuriganaMarkup: jest.fn(),
  generateFuriganaMarkupBatch: jest.fn(),
}));

const requirePagesSessionUserMock = requirePagesSessionUser as jest.MockedFunction<typeof requirePagesSessionUser>;
const enforcePagesRateLimitMock = enforcePagesRateLimit as jest.MockedFunction<typeof enforcePagesRateLimit>;
const resolveFuriganaResourceMock = resolveFuriganaResource as jest.MockedFunction<typeof resolveFuriganaResource>;
const cacheFuriganaIfAllowedMock = cacheFuriganaIfAllowed as jest.MockedFunction<typeof cacheFuriganaIfAllowed>;
const generateFuriganaMarkupMock = generateFuriganaMarkup as jest.MockedFunction<typeof generateFuriganaMarkup>;
const generateFuriganaMarkupBatchMock = generateFuriganaMarkupBatch as jest.MockedFunction<typeof generateFuriganaMarkupBatch>;

const RUBY = '<ruby>本<rp>(</rp><rt>ほん</rt><rp>)</rp></ruby>';

describe('POST /api/furigana', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    enforcePagesRateLimitMock.mockResolvedValue(true);
  });

  it('returns 401 when there is no session', async () => {
    requirePagesSessionUserMock.mockImplementation(async (_req, res) => {
      res.status(401).json({ error: 'Unauthorized', message: 'Unauthorized' });
      return null;
    });

    const { req, res } = createMocks({
      method: 'POST',
      body: { japaneseText: '本', responseId: 'gpt-1' },
    });

    await handler(req, res);

    expect(res._getStatusCode()).toBe(401);
    expect(resolveFuriganaResourceMock).not.toHaveBeenCalled();
    expect(generateFuriganaMarkupMock).not.toHaveBeenCalled();
  });

  it('returns 403 when the GPT row belongs to another user', async () => {
    requirePagesSessionUserMock.mockResolvedValue('session-user');
    resolveFuriganaResourceMock.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Forbidden',
    });

    const { req, res } = createMocks({
      method: 'POST',
      body: { japaneseText: '本', responseId: 'gpt-other' },
    });

    await handler(req, res);

    expect(res._getStatusCode()).toBe(403);
    expect(generateFuriganaMarkupMock).not.toHaveBeenCalled();
    expect(cacheFuriganaIfAllowedMock).not.toHaveBeenCalled();
  });

  it('returns cached GPT furigana from the ownership lookup', async () => {
    requirePagesSessionUserMock.mockResolvedValue('session-user');
    resolveFuriganaResourceMock.mockResolvedValue({
      ok: true,
      kind: 'gpt',
      canWrite: true,
      furigana: RUBY,
      responseType: 'response',
    });

    const { req, res } = createMocks({
      method: 'POST',
      body: { japaneseText: '本', responseId: 'gpt-1' },
    });

    await handler(req, res);

    expect(res._getStatusCode()).toBe(200);
    expect(res._getJSONData()).toEqual({ furigana: RUBY });
    expect(resolveFuriganaResourceMock).toHaveBeenCalledTimes(1);
    expect(generateFuriganaMarkupMock).not.toHaveBeenCalled();
  });

  it('generates community furigana without writing another user\'s row', async () => {
    requirePagesSessionUserMock.mockResolvedValue('session-user');
    resolveFuriganaResourceMock.mockResolvedValue({
      ok: true,
      kind: 'community',
      canWrite: false,
      furigana: null,
      responseType: 'response',
    });
    generateFuriganaMarkupMock.mockResolvedValue(RUBY);
    cacheFuriganaIfAllowedMock.mockResolvedValue(undefined);

    const { req, res } = createMocks({
      method: 'POST',
      body: { japaneseText: '本', responseId: 'community-1' },
    });

    await handler(req, res);

    expect(res._getStatusCode()).toBe(200);
    expect(res._getJSONData()).toEqual({ furigana: RUBY });
    expect(cacheFuriganaIfAllowedMock).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'community', canWrite: false }),
      'community-1',
      RUBY,
    );
  });

  it('batches clarification blocks into one generation call', async () => {
    requirePagesSessionUserMock.mockResolvedValue('session-user');
    resolveFuriganaResourceMock.mockResolvedValue({
      ok: true,
      kind: 'gpt',
      canWrite: true,
      furigana: null,
      responseType: 'clarification',
    });
    generateFuriganaMarkupBatchMock.mockResolvedValue([RUBY, RUBY]);
    cacheFuriganaIfAllowedMock.mockResolvedValue(undefined);

    const { req, res } = createMocks({
      method: 'POST',
      body: {
        isClarification: true,
        responseId: 'gpt-clarify',
        clarificationBlocks: [
          { japaneseText: '本', hiraganaText: 'ほん' },
          { japaneseText: '本', hiraganaText: 'ほん' },
        ],
      },
    });

    await handler(req, res);

    expect(res._getStatusCode()).toBe(200);
    expect(generateFuriganaMarkupBatchMock).toHaveBeenCalledTimes(1);
    expect(generateFuriganaMarkupMock).not.toHaveBeenCalled();
    expect(JSON.parse(res._getJSONData().furiganaArray)).toEqual([RUBY, RUBY]);
  });
});
