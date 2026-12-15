CREATE TABLE "supplier_quote_requests" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "shopId" TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "supplierId" TEXT NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "requestKey" TEXT NOT NULL,
  "requestedBy" TEXT NOT NULL,
  "lines" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "response" JSONB,
  "respondedAt" TIMESTAMP(3)
);
CREATE UNIQUE INDEX "supplier_quote_requests_shopId_requestKey_key" ON "supplier_quote_requests" ("shopId", "requestKey");
CREATE INDEX "supplier_quote_requests_shopId_createdAt_idx" ON "supplier_quote_requests" ("shopId", "createdAt");
CREATE INDEX "supplier_quote_requests_supplierId_createdAt_idx" ON "supplier_quote_requests" ("supplierId", "createdAt");
