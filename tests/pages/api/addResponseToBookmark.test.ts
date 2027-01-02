/**
 * @jest-environment node
 */
import { createMocks } from 'node-mocks-http';
import handler from '../../../pages/api/addResponseToBookmark';
import { prisma } from '../../../lib';
import { assertOwnedBookmark, requirePagesSessionUser } from '../../../lib/user/session';
import { migrateQuotaConsumption } from '../../../lib/stripe/subscriptionService';
import { updateStreakOnActivity } from '../../../lib/user/streakService';

jest.mock('../../../lib', () => ({
  prisma: {
    $transaction: jest.fn(),
    gPTResponse: { create: jest.fn() },
    bookmark: { update: jest.fn() },
  },
}));

jest.mock('../../../lib/user/session', () => ({
  requirePagesSessionUser: jest.fn(),
  assertOwnedBookmark: jest.fn(),
}));

jest.mock('../../../lib/stripe/subscriptionService', () => ({
  migrateQuotaConsumption: jest.fn(),
}));

jest.mock('../../../lib/user/streakService', () => ({
  updateStreakOnActivity: jest.fn(),
}));

const prismaMock = prisma as unknown as {
  $transaction: jest.Mock;
  gPTResponse: { create: jest.Mock };
  bookmark: { update: jest.Mock };
};
const requirePagesSessionUserMock = requirePagesSessionUser as jest.MockedFunction<typeof requirePagesSessionUser>;
const assertOwnedBookmarkMock = assertOwnedBookmark as jest.MockedFunction<typeof assertOwnedBookmark>;
const migrateQuotaConsumptionMock = migrateQuotaConsumption as jest.MockedFunction<typeof migrateQuotaConsumption>;
const updateStreakOnActivityMock = updateStreakOnActivity as jest.MockedFunction<typeof updateStreakOnActivity>;

const AUDIO_BLOB = 'data:audio/mpeg;base64,AUDIO_BLOB_SHOULD_NOT_BE_RETURNED';
const BREAKDOWN_BLOB = 'DESKTOP_BREAKDOWN_BLOB_SHOULD_NOT_BE_RETURNED';
const MOBILE_BREAKDOWN_BLOB = 'MOBILE_BREAKDOWN_BLOB_SHOULD_NOT_BE_RETURNED';

const STREAK_DATA = {
  currentStreak: 3,
  maxStreak: 5,
  lastActivityDate: new Date('2026-01-01T00:00:00.000Z'),
  isNewStreak: true,
  wasStreakBroken: false,
};

type Store = {
  responses: Array<Record<string, unknown>>;
  bookmarkTouches: string[];
  quotaMigrations: Array<{ from: string; to: string }>;
  streakUpdates: number;
};

function emptyStore(): Store {
  return {
    responses: [],
    bookmarkTouches: [],
    quotaMigrations: [],
    streakUpdates: 0,
  };
}

describe('POST /api/addResponseToBookmark', () => {
  let committed: Store;
  let pending: Store | null;
  let tx: {
    gPTResponse: { create: jest.Mock };
    bookmark: { update: jest.Mock };
    quotaConsumption: { updateMany: jest.Mock };
    streak: { update: jest.Mock };
  };

  beforeEach(() => {
    jest.clearAllMocks();
    committed = emptyStore();
    pending = null;

    tx = {
      gPTResponse: {
        create: jest.fn(async ({ data, select }: { data: Record<string, unknown>; select?: { id?: boolean } }) => {
          const row = {
            id: 'resp-new',
            content: data.content,
            audio: data.audio ?? null,
            audioMimeType: data.audioMimeType ?? null,
            breakdown: data.breakdown ?? null,
            mobileBreakdown: data.mobileBreakdown ?? null,
            furigana: data.furigana ?? null,
          };
          pending?.responses.push(row);
          if (select?.id) {
            return { id: row.id };
          }
          return row;
        }),
      },
      bookmark: {
        update: jest.fn(async ({ where }: { where: { id: string } }) => {
          pending?.bookmarkTouches.push(where.id);
          return { id: where.id };
        }),
      },
      quotaConsumption: {
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
      streak: {
        update: jest.fn(async () => ({ userId: 'session-user' })),
      },
    };

    prismaMock.$transaction.mockImplementation(async (callback: (client: typeof tx) => Promise<unknown>) => {
      pending = emptyStore();
      try {
        const result = await callback(tx);
        committed = {
          responses: [...committed.responses, ...pending.responses],
          bookmarkTouches: [...committed.bookmarkTouches, ...pending.bookmarkTouches],
          quotaMigrations: [...committed.quotaMigrations, ...pending.quotaMigrations],
          streakUpdates: committed.streakUpdates + pending.streakUpdates,
        };
        pending = null;
        return result;
      } catch (error) {
        pending = null;
        throw error;
      }
    });

    migrateQuotaConsumptionMock.mockImplementation(async (_userId, fromResponseId, toResponseId, db) => {
      const client = (db ?? prismaMock) as unknown as typeof tx;
      await client.quotaConsumption.updateMany();
      pending?.quotaMigrations.push({ from: fromResponseId, to: toResponseId });
    });

    updateStreakOnActivityMock.mockImplementation(async (_userId, _timezone, db) => {
      const client = (db ?? prismaMock) as unknown as typeof tx;
      await client.streak.update();
      if (pending) pending.streakUpdates += 1;
      return STREAK_DATA;
    });

    requirePagesSessionUserMock.mockResolvedValue('session-user');
    assertOwnedBookmarkMock.mockResolvedValue({
      ok: true,
      bookmark: {
        id: 'deck-1',
        userId: 'session-user',
        languageId: 'lang-ja',
        title: 'Japanese',
      },
    });
  });

  function postBody(overrides: Record<string, unknown> = {}) {
    return {
      bookmarkId: 'deck-1',
      gptResponseContent: 'hello',
      cachedAudio: { audio: AUDIO_BLOB, mimeType: 'audio/mpeg' },
      desktopBreakdownContent: BREAKDOWN_BLOB,
      mobileBreakdownContent: MOBILE_BREAKDOWN_BLOB,
      tempResponseId: 'temp-1',
      timezone: 'Asia/Tokyo',
      ...overrides,
    };
  }

  it('returns a slim response with only the id the client reads', async () => {
    const { req, res } = createMocks({
      method: 'POST',
      body: postBody(),
    });

    await handler(req, res);

    expect(res._getStatusCode()).toBe(200);
    const body = res._getJSONData();
    expect(body).toEqual({
      response: { id: 'resp-new' },
      streakData: {
        ...STREAK_DATA,
        lastActivityDate: STREAK_DATA.lastActivityDate.toISOString(),
      },
    });
    expect(body.response).not.toHaveProperty('audio');
    expect(body.response).not.toHaveProperty('breakdown');
    expect(body.response).not.toHaveProperty('mobileBreakdown');
    expect(JSON.stringify(body)).not.toContain(AUDIO_BLOB);
    expect(JSON.stringify(body)).not.toContain(BREAKDOWN_BLOB);
    expect(JSON.stringify(body)).not.toContain(MOBILE_BREAKDOWN_BLOB);

    expect(tx.gPTResponse.create).toHaveBeenCalledWith(
      expect.objectContaining({
        select: { id: true },
      }),
    );
    expect(prismaMock.gPTResponse.create).not.toHaveBeenCalled();
    expect(prismaMock.bookmark.update).not.toHaveBeenCalled();
    expect(migrateQuotaConsumptionMock).toHaveBeenCalledWith('session-user', 'temp-1', 'resp-new', tx);
    expect(updateStreakOnActivityMock).toHaveBeenCalledWith('session-user', 'Asia/Tokyo', tx);
    expect(committed.responses).toHaveLength(1);
    expect(committed.bookmarkTouches).toEqual(['deck-1']);
    expect(committed.quotaMigrations).toEqual([{ from: 'temp-1', to: 'resp-new' }]);
    expect(committed.streakUpdates).toBe(1);
  });

  it('rolls back the create when a later bookmark touch fails', async () => {
    tx.bookmark.update.mockRejectedValue(new Error('bookmark touch failed'));

    const { req, res } = createMocks({
      method: 'POST',
      body: postBody(),
    });

    await handler(req, res);

    expect(res._getStatusCode()).toBe(500);
    expect(res._getJSONData()).toEqual({ error: 'Failed to add response to bookmark' });
    expect(tx.gPTResponse.create).toHaveBeenCalled();
    expect(migrateQuotaConsumptionMock).not.toHaveBeenCalled();
    expect(updateStreakOnActivityMock).not.toHaveBeenCalled();
    expect(committed).toEqual(emptyStore());
    expect(pending).toBeNull();
  });

  it('rolls back earlier writes when the streak update fails', async () => {
    updateStreakOnActivityMock.mockImplementation(async (_userId, _timezone, db) => {
      const client = (db ?? prismaMock) as unknown as typeof tx;
      await client.streak.update();
      if (pending) pending.streakUpdates += 1;
      throw new Error('streak update failed');
    });

    const { req, res } = createMocks({
      method: 'POST',
      body: postBody(),
    });

    await handler(req, res);

    expect(res._getStatusCode()).toBe(500);
    expect(res._getJSONData()).toEqual({ error: 'Failed to add response to bookmark' });
    expect(tx.gPTResponse.create).toHaveBeenCalled();
    expect(tx.bookmark.update).toHaveBeenCalled();
    expect(migrateQuotaConsumptionMock).toHaveBeenCalled();
    expect(committed).toEqual(emptyStore());
    expect(pending).toBeNull();
  });

  it('keeps the session check and does not start a transaction when signed out', async () => {
    requirePagesSessionUserMock.mockImplementation(async (_req, mockRes) => {
      mockRes.status(401).json({ error: 'Unauthorized', message: 'Unauthorized' });
      return null;
    });

    const { req, res } = createMocks({
      method: 'POST',
      body: postBody(),
    });

    await handler(req, res);

    expect(res._getStatusCode()).toBe(401);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(assertOwnedBookmarkMock).not.toHaveBeenCalled();
  });

  it('keeps the ownership check and does not write when the deck belongs to someone else', async () => {
    assertOwnedBookmarkMock.mockResolvedValue({
      ok: false,
      status: 403,
      error: 'Forbidden',
    });

    const { req, res } = createMocks({
      method: 'POST',
      body: postBody(),
    });

    await handler(req, res);

    expect(res._getStatusCode()).toBe(403);
    expect(res._getJSONData()).toEqual({ error: 'Forbidden' });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});
