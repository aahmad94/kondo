import { prisma } from '@/lib/database';
import { generateUserSummary, getUserSummary } from '@/lib/gpt';

export type UserSummaryResult = {
  allResponses: unknown[];
  createdAt: Date | null;
};

/** Midnight UTC of the current day — one Dojo summary period. */
export function getStartOfUtcDay(date: Date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

async function getDailySummaryLanguageIds(userId: string): Promise<string[]> {
  const bookmarks = await prisma.bookmark.findMany({
    where: { userId, title: 'daily summary' },
    select: { languageId: true },
  });
  return [...new Set(bookmarks.map((bookmark) => bookmark.languageId))];
}

async function getTodaysSummaryLanguageIds(userId: string, languageIds: string[]): Promise<Set<string>> {
  if (languageIds.length === 0) {
    return new Set();
  }

  const summaries = await prisma.dailySummary.findMany({
    where: {
      userId,
      languageId: { in: languageIds },
      createdAt: { gte: getStartOfUtcDay() },
    },
    select: { languageId: true },
  });

  return new Set(summaries.map((summary) => summary.languageId));
}

/**
 * True when every language that can produce a Dojo report already has a
 * DailySummary for the current UTC day.
 */
export async function hasCompleteTodaysSummaries(userId: string): Promise<boolean> {
  const languageIds = await getDailySummaryLanguageIds(userId);
  if (languageIds.length === 0) {
    return false;
  }

  const existingLanguageIds = await getTodaysSummaryLanguageIds(userId, languageIds);
  return languageIds.every((languageId) => existingLanguageIds.has(languageId));
}

/**
 * Return today's summaries when they already exist; otherwise generate with
 * forceRefresh false so same-day cache is reused. Rechecks immediately before
 * generate so a retry after a timeout does not mint duplicate DailySummary rows.
 */
export async function ensureDailySummariesForUser(userId: string): Promise<UserSummaryResult> {
  if (await hasCompleteTodaysSummaries(userId)) {
    return getUserSummary(userId);
  }

  // Recheck in case another worker finished while this run was starting.
  if (await hasCompleteTodaysSummaries(userId)) {
    return getUserSummary(userId);
  }

  return generateUserSummary(userId, false, true);
}
