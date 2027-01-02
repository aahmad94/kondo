/**
 * @jest-environment node
 */
import fs from 'fs';
import path from 'path';

jest.mock('../../../lib/database/prisma', () => ({
  __esModule: true,
  default: {
    bookmark: {
      findMany: jest.fn(),
    },
    dailySummary: {
      findMany: jest.fn(),
    },
  },
}));

jest.mock('../../../lib/gpt/summaryService', () => ({
  generateUserSummary: jest.fn(),
  getUserSummary: jest.fn(),
}));

import prisma from '../../../lib/database/prisma';
import { generateUserSummary, getUserSummary } from '../../../lib/gpt/summaryService';
import {
  ensureDailySummariesForUser,
  getStartOfUtcDay,
  hasCompleteTodaysSummaries,
} from '../../../lib/inngest/summaryJob';

const prismaMock = prisma as unknown as {
  bookmark: { findMany: jest.Mock };
  dailySummary: { findMany: jest.Mock };
};
const generateUserSummaryMock = generateUserSummary as jest.MockedFunction<typeof generateUserSummary>;
const getUserSummaryMock = getUserSummary as jest.MockedFunction<typeof getUserSummary>;

const USER_ID = 'user-1';
const JA_LANGUAGE_ID = 'lang-ja';
const ES_LANGUAGE_ID = 'lang-es';

describe('ensureDailySummariesForUser idempotency', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.bookmark.findMany.mockResolvedValue([
      { languageId: JA_LANGUAGE_ID },
      { languageId: ES_LANGUAGE_ID },
    ]);
    getUserSummaryMock.mockResolvedValue({
      allResponses: [{
        id: 'cached-response',
        content: 'cached',
        createdAt: new Date('2027-01-02T00:05:00.000Z'),
        rank: 1,
        decks: {},
      }],
      createdAt: new Date('2027-01-02T00:05:00.000Z'),
    });
    generateUserSummaryMock.mockResolvedValue({
      allResponses: [{
        id: 'generated-response',
        content: 'generated',
        createdAt: new Date('2027-01-02T00:10:00.000Z'),
        rank: 1,
        decks: {},
      }],
      createdAt: new Date('2027-01-02T00:10:00.000Z'),
    });
  });

  it('reuses today\'s summaries and does not generate when every language is already covered', async () => {
    prismaMock.dailySummary.findMany.mockResolvedValue([
      { languageId: JA_LANGUAGE_ID },
      { languageId: ES_LANGUAGE_ID },
    ]);

    const result = await ensureDailySummariesForUser(USER_ID);

    expect(result.allResponses).toEqual([
      expect.objectContaining({ id: 'cached-response' }),
    ]);
    expect(getUserSummaryMock).toHaveBeenCalledWith(USER_ID);
    expect(generateUserSummaryMock).not.toHaveBeenCalled();
    expect(prismaMock.dailySummary.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: USER_ID,
          createdAt: { gte: getStartOfUtcDay() },
        }),
      }),
    );
  });

  it('generates with forceRefresh false when today\'s summary is missing', async () => {
    prismaMock.dailySummary.findMany.mockResolvedValue([]);

    const result = await ensureDailySummariesForUser(USER_ID);

    expect(generateUserSummaryMock).toHaveBeenCalledTimes(1);
    expect(generateUserSummaryMock).toHaveBeenCalledWith(USER_ID, false, true);
    expect(generateUserSummaryMock).not.toHaveBeenCalledWith(USER_ID, true, true);
    expect(getUserSummaryMock).not.toHaveBeenCalled();
    expect(result.allResponses).toEqual([
      expect.objectContaining({ id: 'generated-response' }),
    ]);
  });

  it('generates only missing languages through the cache-aware path when one language already has today\'s summary', async () => {
    prismaMock.dailySummary.findMany.mockResolvedValue([
      { languageId: JA_LANGUAGE_ID },
    ]);

    await ensureDailySummariesForUser(USER_ID);

    expect(generateUserSummaryMock).toHaveBeenCalledWith(USER_ID, false, true);
    expect(getUserSummaryMock).not.toHaveBeenCalled();
  });

  it('does not generate on retry once the first attempt has stored today\'s summaries', async () => {
    prismaMock.dailySummary.findMany
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValue([
        { languageId: JA_LANGUAGE_ID },
        { languageId: ES_LANGUAGE_ID },
      ]);

    await ensureDailySummariesForUser(USER_ID);
    const retryResult = await ensureDailySummariesForUser(USER_ID);

    expect(generateUserSummaryMock).toHaveBeenCalledTimes(1);
    expect(generateUserSummaryMock).toHaveBeenCalledWith(USER_ID, false, true);
    expect(getUserSummaryMock).toHaveBeenCalledTimes(1);
    expect(retryResult.allResponses).toEqual([
      expect.objectContaining({ id: 'cached-response' }),
    ]);
  });

  it('treats a user with no daily summary bookmarks as incomplete so generation can no-op', async () => {
    prismaMock.bookmark.findMany.mockResolvedValue([]);

    await expect(hasCompleteTodaysSummaries(USER_ID)).resolves.toBe(false);
    await ensureDailySummariesForUser(USER_ID);

    expect(generateUserSummaryMock).toHaveBeenCalledWith(USER_ID, false, true);
  });
});

describe('Inngest summary workers', () => {
  const workerFiles = [
    'lib/inngest/summaryWorkers.ts',
    'lib/inngest/retryWorkers.ts',
    'pages/api/inngest.ts',
  ];

  it.each(workerFiles)('%s never disconnects the shared Prisma client or races an artificial timeout', (relativePath) => {
    const source = fs.readFileSync(path.join(process.cwd(), relativePath), 'utf8');
    expect(source).not.toMatch(/\$disconnect/);
    expect(source).not.toMatch(/Promise\.race/);
    expect(source).not.toMatch(/generateUserSummary\([^)]*true/);
  });
});
