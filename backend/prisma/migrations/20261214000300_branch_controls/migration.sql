-- AlterTable
ALTER TABLE "shops" ADD COLUMN     "requirePurchaseApproval" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "purchase_requests" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "submittedBy" TEXT NOT NULL,
    "staffName" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "snapshot" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "decidedBy" TEXT,
    "decidedAt" TIMESTAMP(3),
    "reason" TEXT,
    "orderId" TEXT,

    CONSTRAINT "purchase_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "collection_reviews" (
    "id" TEXT NOT NULL,
    "shopId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "requestKey" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "recordedBy" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "snapshot" JSONB NOT NULL,
    "note" TEXT NOT NULL,
    "approvedBy" TEXT,
    "approvedAt" TIMESTAMP(3),

    CONSTRAINT "collection_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "purchase_requests_orderId_key" ON "purchase_requests"("orderId");

-- CreateIndex
CREATE INDEX "purchase_requests_shopId_status_submittedAt_idx" ON "purchase_requests"("shopId", "status", "submittedAt");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_requests_shopId_requestKey_key" ON "purchase_requests"("shopId", "requestKey");

-- CreateIndex
CREATE INDEX "collection_reviews_shopId_day_recordedAt_idx" ON "collection_reviews"("shopId", "day", "recordedAt");

-- CreateIndex
CREATE UNIQUE INDEX "collection_reviews_shopId_requestKey_key" ON "collection_reviews"("shopId", "requestKey");

-- AddForeignKey
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "collection_reviews" ADD CONSTRAINT "collection_reviews_shopId_fkey" FOREIGN KEY ("shopId") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;
