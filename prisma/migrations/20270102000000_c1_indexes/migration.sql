-- C1: add missing indexes for list/export/stats, Dojo, bookmarks, email fan-out,
-- and NextAuth Account/Session lookups.
-- IF NOT EXISTS keeps this safe to re-run if an index was created by hand.
-- CREATE INDEX (without CONCURRENTLY) can run inside Prisma's migration
-- transaction. On a large production database, prefer CREATE INDEX CONCURRENTLY
-- outside a transaction (see the PR notes), then mark this migration applied.

-- GPTResponse: list/export/stats filter userId+languageId and sort by createdAt
CREATE INDEX IF NOT EXISTS "GPTResponse_userId_languageId_createdAt_idx"
    ON "GPTResponse"("userId", "languageId", "createdAt");

-- GPTResponse: nightly Dojo / summary generation filters userId+languageId+isPaused and rank
CREATE INDEX IF NOT EXISTS "GPTResponse_userId_languageId_isPaused_rank_idx"
    ON "GPTResponse"("userId", "languageId", "isPaused", "rank");

-- DailySummary: latest-summary lookups by user+language ordered by createdAt
CREATE INDEX IF NOT EXISTS "DailySummary_userId_languageId_createdAt_idx"
    ON "DailySummary"("userId", "languageId", "createdAt");

-- Bookmark: deck lists filter userId+languageId and sort by updatedAt
CREATE INDEX IF NOT EXISTS "Bookmark_userId_languageId_updatedAt_idx"
    ON "Bookmark"("userId", "languageId", "updatedAt");

-- UserLanguageSubscription: nightly/weekly email fan-out filters subscribed+emailFrequency
CREATE INDEX IF NOT EXISTS "UserLanguageSubscription_subscribed_emailFrequency_idx"
    ON "UserLanguageSubscription"("subscribed", "emailFrequency");

-- Account / Session: NextAuth lookups and cascade deletes by userId
CREATE INDEX IF NOT EXISTS "Account_userId_idx" ON "Account"("userId");
CREATE INDEX IF NOT EXISTS "Session_userId_idx" ON "Session"("userId");
