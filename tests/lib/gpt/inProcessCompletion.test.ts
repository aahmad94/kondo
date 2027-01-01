/**
 * @jest-environment node
 */
import { completeChat } from '../../../lib/gpt/completeChat';
import { getBreakdown } from '../../../lib/gpt/GPTResponseService';
import { getCommunityBreakdown } from '../../../lib/community/communityBreakdownService';
import { generateFuriganaMarkup } from '../../../lib/utils/furiganaGenerate';
import { gateDailyResponseFeature } from '../../../lib/stripe/subscriptionService';
import prisma from '../../../lib/database/prisma';

jest.mock('../../../lib/gpt/completeChat', () => ({
  completeChat: jest.fn(),
}));

jest.mock('../../../lib/stripe/subscriptionService', () => ({
  gateDailyResponseFeature: jest.fn(),
}));

jest.mock('../../../lib/database/prisma', () => ({
  __esModule: true,
  default: {
    gPTResponse: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    communityResponse: {
      findUnique: jest.fn(),
      update: jest.fn(),
    },
  },
}));

const completeChatMock = completeChat as jest.MockedFunction<typeof completeChat>;
const gateDailyResponseFeatureMock = gateDailyResponseFeature as jest.MockedFunction<typeof gateDailyResponseFeature>;
const prismaMock = prisma as unknown as {
  gPTResponse: { findUnique: jest.Mock; update: jest.Mock };
  communityResponse: { findUnique: jest.Mock; update: jest.Mock };
};

const STUDY_CARD = '1/ 日本語\n2/ にほんご\n3/ nihongo\n4/ Japanese';

const JA_TABLE = [
  '| Kanji | Kana | Romaji | Function | Root |',
  '|-------|------|--------|----------|------|',
  '| 日本語 | にほんご | nihongo | Japanese (noun) | - |',
].join('\n');

describe('in-process xAI completion', () => {
  const fetchMock = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    global.fetch = fetchMock as unknown as typeof fetch;
    gateDailyResponseFeatureMock.mockResolvedValue({ commit: jest.fn() });
  });

  it('generates a breakdown without fetching /api/openai', async () => {
    prismaMock.gPTResponse.findUnique.mockResolvedValue(null);
    completeChatMock.mockResolvedValue(JA_TABLE);

    const result = await getBreakdown(STUDY_CARD, 'ja', undefined, false, 'session-user');

    expect(result.breakdown).toBe(JA_TABLE);
    expect(result.mobileBreakdown).toBe('**日本語** (にほんご, nihongo) - Japanese (noun)');
    expect(completeChatMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('generates furigana without fetching /api/openai', async () => {
    completeChatMock.mockResolvedValue('<ruby>日本語<rt>にほんご</rt></ruby>');

    await expect(generateFuriganaMarkup('日本語')).resolves.toContain('<ruby>');
    expect(completeChatMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('generates a community breakdown without fetching /api/openai', async () => {
    prismaMock.communityResponse.findUnique.mockResolvedValue({
      breakdown: null,
      mobileBreakdown: null,
      content: STUDY_CARD,
      language: { code: 'ja' },
    });
    prismaMock.communityResponse.update.mockResolvedValue({});
    completeChatMock.mockResolvedValue(JA_TABLE);

    const result = await getCommunityBreakdown('community-1', false, 'session-user');

    expect(result.breakdown).toBe(JA_TABLE);
    expect(result.mobileBreakdown).toBe('**日本語** (にほんご, nihongo) - Japanese (noun)');
    expect(completeChatMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
