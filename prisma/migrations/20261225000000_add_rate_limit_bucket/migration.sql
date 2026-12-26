-- Shared fixed-window counters for API rate limits (workstream A5).
-- Apply on deploy with `npx prisma migrate deploy` (or `npx prisma db push`
-- if that is how this environment syncs schema). Do not skip this: the
-- rate-limit helper fails closed if the table is missing.

CREATE TABLE "RateLimitBucket" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "routeGroup" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RateLimitBucket_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RateLimitBucket_key_routeGroup_windowStart_key"
    ON "RateLimitBucket"("key", "routeGroup", "windowStart");

CREATE INDEX "RateLimitBucket_expiresAt_idx"
    ON "RateLimitBucket"("expiresAt");
