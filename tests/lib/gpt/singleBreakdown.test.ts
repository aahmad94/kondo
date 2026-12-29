/**
 * @jest-environment node
 */
import { completeChat } from '../../../lib/gpt/completeChat';
import { getBreakdown } from '../../../lib/gpt/GPTResponseService';
import { getCommunityBreakdown } from '../../../lib/community/communityBreakdownService';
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

const STUDY_CARD = '1/ 猫が食べる\n2/ ねこがたべる\n3/ neko ga taberu\n4/ The cat eats';

const JA_TABLE = [
  '| Kanji | Kana | Romaji | Function | Root |',
  '|-------|------|--------|----------|------|',
  '| 猫 | ねこ | neko | cat (noun) | - |',
  '| が | が | ga | subject marker (particle) | - |',
  '| 食べる | たべる | taberu | eat (verb, present tense) | 食べる (taberu) |',
].join('\n');

const JA_MOBILE = [
  '**猫** (ねこ, neko) - cat (noun)',
  '**が** (ga) - subject marker (particle)',
  '**食べる** (たべる, taberu) - eat (verb, present tense) - root: 食べる (taberu)',
].join('\n\n');

describe('single desktop breakdown generation', () => {
  const commit = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    commit.mockResolvedValue(undefined);
    gateDailyResponseFeatureMock.mockResolvedValue({ commit });
    prismaMock.gPTResponse.update.mockResolvedValue({});
    prismaMock.communityResponse.update.mockResolvedValue({});
  });

  it('fills both GPT breakdown fields from one desktop model call', async () => {
    prismaMock.gPTResponse.findUnique.mockResolvedValue({
      breakdown: null,
      mobileBreakdown: null,
    });
    completeChatMock.mockResolvedValue(JA_TABLE);

    const result = await getBreakdown(STUDY_CARD, 'ja', 'response-1', true, 'session-user');

    expect(completeChatMock).toHaveBeenCalledTimes(1);
    expect(completeChatMock.mock.calls[0][0][0].content).toContain('Kanji | Kana | Romaji | Function | Root');
    expect(result.desktopBreakdown).toBe(JA_TABLE);
    expect(result.mobileBreakdown).toBe(JA_MOBILE);
    expect(result.breakdown).toBe(JA_MOBILE);
    expect(prismaMock.gPTResponse.update).toHaveBeenCalledWith({
      where: { id: 'response-1' },
      data: { breakdown: JA_TABLE, mobileBreakdown: JA_MOBILE },
    });
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('derives a missing GPT mobile breakdown from a cached desktop table with no model call', async () => {
    prismaMock.gPTResponse.findUnique.mockResolvedValue({
      breakdown: JA_TABLE,
      mobileBreakdown: null,
    });

    const result = await getBreakdown(STUDY_CARD, 'ja', 'response-1', true, 'session-user');

    expect(completeChatMock).not.toHaveBeenCalled();
    expect(result.mobileBreakdown).toBe(JA_MOBILE);
    expect(result.desktopBreakdown).toBe(JA_TABLE);
    expect(prismaMock.gPTResponse.update).toHaveBeenCalledWith({
      where: { id: 'response-1' },
      data: { breakdown: JA_TABLE, mobileBreakdown: JA_MOBILE },
    });
    expect(commit).not.toHaveBeenCalled();
  });

  it('returns a fully cached GPT breakdown with no model call', async () => {
    prismaMock.gPTResponse.findUnique.mockResolvedValue({
      breakdown: JA_TABLE,
      mobileBreakdown: JA_MOBILE,
    });

    const result = await getBreakdown(STUDY_CARD, 'ja', 'response-1', false, 'session-user');

    expect(completeChatMock).not.toHaveBeenCalled();
    expect(prismaMock.gPTResponse.update).not.toHaveBeenCalled();
    expect(result.breakdown).toBe(JA_TABLE);
    expect(commit).not.toHaveBeenCalled();
  });

  it('fills both community breakdown fields from one desktop model call', async () => {
    prismaMock.communityResponse.findUnique.mockResolvedValue({
      breakdown: null,
      mobileBreakdown: null,
      content: STUDY_CARD,
      language: { code: 'ja' },
    });
    completeChatMock.mockResolvedValue(JA_TABLE);

    const result = await getCommunityBreakdown('community-1', false, 'session-user');

    expect(completeChatMock).toHaveBeenCalledTimes(1);
    expect(result.desktopBreakdown).toBe(JA_TABLE);
    expect(result.mobileBreakdown).toBe(JA_MOBILE);
    expect(result.breakdown).toBe(JA_TABLE);
    expect(prismaMock.communityResponse.update).toHaveBeenCalledWith({
      where: { id: 'community-1' },
      data: { breakdown: JA_TABLE, mobileBreakdown: JA_MOBILE },
    });
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it('derives a missing community mobile breakdown from a cached desktop table with no model call', async () => {
    prismaMock.communityResponse.findUnique.mockResolvedValue({
      breakdown: JA_TABLE,
      mobileBreakdown: null,
      content: STUDY_CARD,
      language: { code: 'ja' },
    });

    const result = await getCommunityBreakdown('community-1', true, 'session-user');

    expect(completeChatMock).not.toHaveBeenCalled();
    expect(result.breakdown).toBe(JA_MOBILE);
    expect(prismaMock.communityResponse.update).toHaveBeenCalledWith({
      where: { id: 'community-1' },
      data: { breakdown: JA_TABLE, mobileBreakdown: JA_MOBILE },
    });
    expect(commit).not.toHaveBeenCalled();
  });

  it('falls back to the mobile prompt when the desktop table cannot be parsed', async () => {
    prismaMock.gPTResponse.findUnique.mockResolvedValue({
      breakdown: null,
      mobileBreakdown: null,
    });
    completeChatMock
      .mockResolvedValueOnce('not a table')
      .mockResolvedValueOnce('**猫** (ねこ, neko) - cat (noun)');

    const result = await getBreakdown(STUDY_CARD, 'ja', 'response-1', true, 'session-user');

    expect(completeChatMock).toHaveBeenCalledTimes(2);
    expect(completeChatMock.mock.calls[1][0][0].content).toContain('**Word** (hiragana/katakana, romaji)');
    expect(result.desktopBreakdown).toBe('not a table');
    expect(result.mobileBreakdown).toBe('**猫** (ねこ, neko) - cat (noun)');
    expect(commit).toHaveBeenCalledTimes(1);
  });
});
