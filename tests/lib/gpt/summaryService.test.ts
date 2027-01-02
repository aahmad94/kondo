/**
 * @jest-environment node
 */
import { generateUserSummary } from '../../../lib/gpt/summaryService';
import prisma from '../../../lib/database/prisma';

jest.mock('../../../lib/database/prisma', () => ({
  __esModule: true,
  default: {
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
    userLanguagePreference: {
      findUnique: jest.fn(),
    },
    language: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    dailySummary: {
      findFirst: jest.fn(),
      create: jest.fn(),
    },
    bookmark: {
      findFirst: jest.fn(),
      update: jest.fn(),
    },
    gPTResponse: {
      findMany: jest.fn(),
      update: jest.fn(),
    },
    communityResponse: {
      findMany: jest.fn(),
    },
  },
}));

const prismaMock = prisma as unknown as {
  $queryRaw: jest.Mock;
  $transaction: jest.Mock;
  userLanguagePreference: { findUnique: jest.Mock };
  language: { findUnique: jest.Mock; findMany: jest.Mock };
  dailySummary: { findFirst: jest.Mock; create: jest.Mock };
  bookmark: { findFirst: jest.Mock; update: jest.Mock };
  gPTResponse: { findMany: jest.Mock; update: jest.Mock };
  communityResponse: { findMany: jest.Mock };
};

const USER_ID = 'user-1';
const LANGUAGE_ID = 'lang-ja';
const BOOKMARK_ID = 'bookmark-daily';

function card(id: string, rank: number) {
  return {
    id,
    content: `content-${id}`,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    rank,
    isPaused: false,
    furigana: null,
    isFuriganaEnabled: false,
    isPhoneticEnabled: true,
    isKanaEnabled: true,
    breakdown: `breakdown-${id}`,
    mobileBreakdown: null,
    responseType: 'response',
    source: 'local',
    communityResponseId: null,
    note: null,
    communityResponse: null,
    bookmarks: [{ id: 'deck-1', title: 'verbs' }],
  };
}

function sqlFromCall(call: unknown[]): string {
  const strings = call[0] as TemplateStringsArray;
  return Array.from(strings).join('?');
}

function valuesFromCall(call: unknown[]): unknown[] {
  return call.slice(1);
}

describe('generateUserSummary Dojo sampling', () => {
  const rankCards = {
    1: [card('r1-a', 1), card('r1-b', 1), card('r1-c', 1), card('r1-d', 1)],
    2: [card('r2-a', 2), card('r2-b', 2), card('r2-c', 2)],
    3: [card('r3-a', 3), card('r3-b', 3)],
  };
  const cardsById = Object.fromEntries(
    [...rankCards[1], ...rankCards[2], ...rankCards[3]].map((response) => [response.id, response]),
  );

  beforeEach(() => {
    jest.clearAllMocks();
    prismaMock.userLanguagePreference.findUnique.mockResolvedValue({ languageId: LANGUAGE_ID });
    prismaMock.language.findUnique.mockResolvedValue({ id: LANGUAGE_ID });
    prismaMock.bookmark.findFirst.mockResolvedValue({ id: BOOKMARK_ID, title: 'daily summary' });
    prismaMock.communityResponse.findMany.mockResolvedValue([]);
    prismaMock.dailySummary.create.mockResolvedValue({
      id: 'summary-1',
      createdAt: new Date('2026-01-02T00:00:00.000Z'),
    });
    prismaMock.bookmark.update.mockResolvedValue({ id: BOOKMARK_ID });
    prismaMock.$transaction.mockImplementation(async (callback: (tx: typeof prismaMock) => unknown) =>
      callback(prismaMock),
    );
    prismaMock.$queryRaw.mockImplementation((_strings: TemplateStringsArray, ...values: unknown[]) => {
      const rank = values[2] as 1 | 2 | 3;
      const take = values[5] as number;
      return Promise.resolve(rankCards[rank].slice(0, take).map((response) => ({ id: response.id })));
    });
    prismaMock.gPTResponse.findMany.mockImplementation(({ where }: { where: { id: { in: string[] } } }) =>
      Promise.resolve(where.id.in.map((id) => cardsById[id])),
    );
  });

  it('samples 4/3/2 cards per rank with parameterized SQL and keeps rank order', async () => {
    const result = await generateUserSummary(USER_ID, true, false);

    expect(prismaMock.$queryRaw).toHaveBeenCalledTimes(3);

    const samples = prismaMock.$queryRaw.mock.calls.map((call) => {
      const sql = sqlFromCall(call);
      const values = valuesFromCall(call);
      return { sql, values, rank: values[2], take: values[5] };
    });

    expect(samples.map((sample) => sample.rank).sort()).toEqual([1, 2, 3]);
    expect(samples.find((sample) => sample.rank === 1)?.take).toBe(4);
    expect(samples.find((sample) => sample.rank === 2)?.take).toBe(3);
    expect(samples.find((sample) => sample.rank === 3)?.take).toBe(2);

    for (const sample of samples) {
      expect(sample.sql).toContain('SELECT r.id');
      expect(sample.sql).toContain('ORDER BY random()');
      expect(sample.sql).toContain('LIMIT');
      expect(sample.sql).toContain('r."isPaused" = false');
      expect(sample.values[0]).toBe(USER_ID);
      expect(sample.values[1]).toBe(LANGUAGE_ID);
      expect(sample.values[3]).toBe('daily summary');
      expect(sample.values[4]).toBe('');
    }

    expect(result.allResponses.map((response) => response.id)).toEqual([
      'r1-a',
      'r1-b',
      'r1-c',
      'r1-d',
      'r2-a',
      'r2-b',
      'r2-c',
      'r3-a',
      'r3-b',
    ]);
    expect(result.allResponses.filter((response) => response.rank === 1)).toHaveLength(4);
    expect(result.allResponses.filter((response) => response.rank === 2)).toHaveLength(3);
    expect(result.allResponses.filter((response) => response.rank === 3)).toHaveLength(2);
  });

  it('runs the three rank samples concurrently', async () => {
    let started = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    prismaMock.$queryRaw.mockImplementation(async (_strings: TemplateStringsArray, ...values: unknown[]) => {
      started += 1;
      if (started === 3) {
        release();
      }
      await gate;
      const rank = values[2] as 1 | 2 | 3;
      const take = values[5] as number;
      return rankCards[rank].slice(0, take).map((response) => ({ id: response.id }));
    });

    await generateUserSummary(USER_ID, true, false);

    expect(started).toBe(3);
  });

  it('creates the summary and connects bookmarks in one transaction', async () => {
    await generateUserSummary(USER_ID, true, false);

    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(prismaMock.dailySummary.create).toHaveBeenCalledTimes(1);
    expect(prismaMock.dailySummary.create).toHaveBeenCalledWith({
      data: {
        user: { connect: { id: USER_ID } },
        language: { connect: { id: LANGUAGE_ID } },
        responses: {
          connect: [
            { id: 'r1-a' },
            { id: 'r1-b' },
            { id: 'r1-c' },
            { id: 'r1-d' },
            { id: 'r2-a' },
            { id: 'r2-b' },
            { id: 'r2-c' },
            { id: 'r3-a' },
            { id: 'r3-b' },
          ],
        },
      },
    });
    expect(prismaMock.dailySummary.create.mock.calls[0][0].include).toBeUndefined();
    expect(prismaMock.bookmark.update).toHaveBeenCalledTimes(1);
    expect(prismaMock.bookmark.update).toHaveBeenCalledWith({
      where: { id: BOOKMARK_ID },
      data: {
        responses: {
          connect: [
            { id: 'r1-a' },
            { id: 'r1-b' },
            { id: 'r1-c' },
            { id: 'r1-d' },
            { id: 'r2-a' },
            { id: 'r2-b' },
            { id: 'r2-c' },
            { id: 'r3-a' },
            { id: 'r3-b' },
          ],
        },
      },
    });
    expect(prismaMock.gPTResponse.update).not.toHaveBeenCalled();
  });

  it('returns fewer cards when a rank has fewer matches than the sample size', async () => {
    prismaMock.$queryRaw.mockImplementation((_strings: TemplateStringsArray, ...values: unknown[]) => {
      const rank = values[2] as 1 | 2 | 3;
      if (rank === 1) {
        return Promise.resolve([{ id: 'r1-a' }, { id: 'r1-b' }]);
      }
      if (rank === 2) {
        return Promise.resolve([]);
      }
      return Promise.resolve([{ id: 'r3-a' }]);
    });

    const result = await generateUserSummary(USER_ID, true, false);

    expect(result.allResponses.map((response) => response.id)).toEqual(['r1-a', 'r1-b', 'r3-a']);
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
  });
});
