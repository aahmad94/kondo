/**
 * @jest-environment node
 */
jest.mock('../../../lib/database/prisma', () => ({
  __esModule: true,
  default: {
    userLanguageSubscription: {
      findMany: jest.fn(),
    },
    streak: {
      findMany: jest.fn(),
    },
  },
}));

import prisma from '../../../lib/database/prisma';
import {
  chunkItems,
  EMAIL_FANOUT_BATCH_SIZE,
  fanOutUserEvents,
  fetchEmailSubscriberUserIds,
} from '../../../lib/inngest/emailFanOut';

const prismaMock = prisma as unknown as {
  userLanguageSubscription: { findMany: jest.Mock };
  streak: { findMany: jest.Mock };
};

describe('email fan-out batching', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('splits users into bounded chunks', () => {
    const userIds = Array.from({ length: 60 }, (_, index) => `user-${index + 1}`);
    const chunks = chunkItems(userIds, EMAIL_FANOUT_BATCH_SIZE);

    expect(EMAIL_FANOUT_BATCH_SIZE).toBeGreaterThanOrEqual(25);
    expect(EMAIL_FANOUT_BATCH_SIZE).toBeLessThanOrEqual(50);
    expect(chunks).toHaveLength(3);
    expect(chunks[0]).toHaveLength(25);
    expect(chunks[1]).toHaveLength(25);
    expect(chunks[2]).toHaveLength(10);
    expect(chunks.flat()).toEqual(userIds);
  });

  it('loads only subscribed users for the requested frequency', async () => {
    prismaMock.userLanguageSubscription.findMany.mockResolvedValue([
      { userId: 'user-a' },
      { userId: 'user-b' },
    ]);

    await expect(fetchEmailSubscriberUserIds('daily')).resolves.toEqual(['user-a', 'user-b']);

    expect(prismaMock.userLanguageSubscription.findMany).toHaveBeenCalledWith({
      where: {
        subscribed: true,
        emailFrequency: 'daily',
      },
      select: { userId: true },
      distinct: ['userId'],
    });
    expect(prismaMock.streak.findMany).not.toHaveBeenCalled();
  });

  it('sends events in sequential chunks instead of one unbounded Promise.all', async () => {
    const userIds = Array.from({ length: 60 }, (_, index) => `user-${index + 1}`);
    const sendEvent = jest.fn().mockResolvedValue({ ids: [] });

    const result = await fanOutUserEvents({ sendEvent }, 'send.daily.emails', userIds);

    expect(result).toEqual({ batches: 3, usersProcessed: 60 });
    expect(sendEvent).toHaveBeenCalledTimes(3);
    expect(sendEvent.mock.calls[0][0]).toBe('send.daily.emails-batch-0');
    expect(sendEvent.mock.calls[0][1]).toHaveLength(25);
    expect(sendEvent.mock.calls[1][1]).toHaveLength(25);
    expect(sendEvent.mock.calls[2][1]).toHaveLength(10);
    expect(sendEvent.mock.calls[0][1][0]).toEqual({
      name: 'send.daily.emails',
      data: { userId: 'user-1' },
    });
  });

  it('does not send events when there are no subscribers', async () => {
    const sendEvent = jest.fn();

    await expect(fanOutUserEvents({ sendEvent }, 'send.weekly.emails', [])).resolves.toEqual({
      batches: 0,
      usersProcessed: 0,
    });
    expect(sendEvent).not.toHaveBeenCalled();
  });
});
