CREATE TABLE "payment_sweeps" (
  "id" TEXT PRIMARY KEY,
  "source" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  "outcome" TEXT NOT NULL DEFAULT 'RUNNING',
  "checked" INTEGER NOT NULL DEFAULT 0,
  "review" INTEGER NOT NULL DEFAULT 0,
  "pending" INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX "payment_sweeps_startedAt_idx" ON "payment_sweeps" ("startedAt");
