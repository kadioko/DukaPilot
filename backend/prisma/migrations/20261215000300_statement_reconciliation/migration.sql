CREATE TABLE "statement_lines" (
  "id" TEXT PRIMARY KEY,
  "shopId" TEXT NOT NULL REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "account" TEXT NOT NULL CHECK ("account" IN ('BANK', 'MOBILE')),
  "day" DATE NOT NULL,
  "reference" TEXT NOT NULL,
  "referenceKey" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "amount" INTEGER NOT NULL CHECK ("amount" <> 0 AND "amount" >= -2147483647),
  "status" TEXT NOT NULL DEFAULT 'OPEN' CHECK ("status" IN ('OPEN', 'MATCHED', 'SUSPENSE', 'CLEARED', 'EXCLUDED')),
  "events" JSONB NOT NULL DEFAULT '[]',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "statement_lines_shopId_account_referenceKey_key" ON "statement_lines" ("shopId","account","referenceKey");
CREATE INDEX "statement_lines_shopId_account_day_id_idx" ON "statement_lines" ("shopId","account","day","id");

CREATE TABLE "statement_matches" (
  "lineId" TEXT NOT NULL REFERENCES "statement_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "account" TEXT NOT NULL CHECK ("account" IN ('BANK','MOBILE')),
  "entryId" TEXT NOT NULL REFERENCES "journal_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  PRIMARY KEY ("lineId","entryId")
);
CREATE UNIQUE INDEX "statement_matches_account_entryId_key" ON "statement_matches" ("account","entryId");
CREATE INDEX "journal_entries_shopId_debit_day_idx" ON "journal_entries" ("shopId","debit","day");
CREATE INDEX "journal_entries_shopId_credit_day_idx" ON "journal_entries" ("shopId","credit","day");
