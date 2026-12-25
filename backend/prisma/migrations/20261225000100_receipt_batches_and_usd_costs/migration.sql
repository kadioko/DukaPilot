ALTER TABLE "shops" ADD COLUMN "allowUsdPurchaseCosts" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "stock_receipts" ADD COLUMN "usdProductCostCents" INTEGER, ADD COLUMN "purchaseFx" JSONB;
ALTER TABLE "stock_receipt_items" ADD COLUMN "usdUnitCostCents" INTEGER, ADD COLUMN "receivedBatches" JSONB;
