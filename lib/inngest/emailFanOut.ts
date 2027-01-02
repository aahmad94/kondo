import { prisma } from '@/lib/database';

export const EMAIL_FANOUT_BATCH_SIZE = 25;

export type EmailFrequency = 'daily' | 'weekly';

type SendEventStep = {
  sendEvent: (
    id: string,
    payload: Array<{ name: string; data: { userId: string } }>,
  ) => Promise<unknown>;
};

export function chunkItems<T>(items: T[], size: number): T[][] {
  if (size <= 0) {
    throw new Error('Chunk size must be greater than 0');
  }

  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/** Users with an active UserLanguageSubscription for this frequency. */
export async function fetchEmailSubscriberUserIds(frequency: EmailFrequency): Promise<string[]> {
  const subscriptions = await prisma.userLanguageSubscription.findMany({
    where: {
      subscribed: true,
      emailFrequency: frequency,
    },
    select: { userId: true },
    distinct: ['userId'],
  });

  return subscriptions.map((subscription) => subscription.userId);
}

/** Fan out one event per user in bounded sequential chunks. */
export async function fanOutUserEvents(
  step: SendEventStep,
  eventName: string,
  userIds: string[],
  batchSize: number = EMAIL_FANOUT_BATCH_SIZE,
): Promise<{ batches: number; usersProcessed: number }> {
  const chunks = chunkItems(userIds, batchSize);

  for (let batchIndex = 0; batchIndex < chunks.length; batchIndex++) {
    const chunk = chunks[batchIndex];
    await step.sendEvent(
      `${eventName}-batch-${batchIndex}`,
      chunk.map((userId) => ({ name: eventName, data: { userId } })),
    );
  }

  return { batches: chunks.length, usersProcessed: userIds.length };
}
