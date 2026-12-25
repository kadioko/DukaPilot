ALTER TABLE "products" ADD COLUMN "batchTracked" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE "stock_batches" (
    "id" TEXT PRIMARY KEY,
    "productId" TEXT NOT NULL REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "stockReceiptItemId" TEXT REFERENCES "stock_receipt_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "code" TEXT,
    "expiryDate" DATE NOT NULL,
    "initialQuantity" INTEGER NOT NULL,
    "initialCost" INTEGER NOT NULL,
    "remainingQuantity" INTEGER NOT NULL,
    "remainingCost" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "stock_batch_nonnegative" CHECK (
        "initialQuantity" > 0 AND "initialCost" >= 0
        AND "remainingQuantity" BETWEEN 0 AND "initialQuantity"
        AND "remainingCost" BETWEEN 0 AND "initialCost"
        AND ("remainingQuantity" <> 0 OR "remainingCost" = 0)
    )
);
CREATE INDEX "stock_batches_productId_expiryDate_createdAt_id_idx" ON "stock_batches"("productId", "expiryDate", "createdAt", "id");
CREATE INDEX "stock_batches_stockReceiptItemId_idx" ON "stock_batches"("stockReceiptItemId");
CREATE INDEX "stock_batches_available_expiry_idx" ON "stock_batches"("expiryDate", "productId") WHERE "remainingQuantity" > 0;
ALTER TABLE "sale_items" ADD COLUMN "stockBatchId" TEXT REFERENCES "stock_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements" ADD COLUMN "stockBatchId" TEXT REFERENCES "stock_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "sale_items_stockBatchId_idx" ON "sale_items"("stockBatchId");
CREATE INDEX "stock_movements_stockBatchId_idx" ON "stock_movements"("stockBatchId");

-- A stock write outside a batch-aware transaction must fail instead of
-- letting the stored product quantity drift from the physical batches.
CREATE FUNCTION assert_stock_batch_balance(product_id TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
DECLARE tracked BOOLEAN; on_hand DOUBLE PRECISION; batched BIGINT;
BEGIN
  SELECT "batchTracked", "currentStock" INTO tracked, on_hand FROM "products" WHERE id = product_id;
  SELECT COALESCE(SUM("remainingQuantity"), 0) INTO batched FROM "stock_batches" WHERE "productId" = product_id;
  IF (tracked AND on_hand IS DISTINCT FROM batched::double precision)
     OR (tracked IS FALSE AND EXISTS (SELECT 1 FROM "stock_batches" WHERE "productId" = product_id)) THEN
    RAISE EXCEPTION 'BATCH_STOCK_BALANCE: use a batch-aware stock operation' USING ERRCODE = '23514';
  END IF;
END $$;

CREATE FUNCTION check_product_stock_batches() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  PERFORM assert_stock_batch_balance(NEW.id);
  RETURN NULL;
END $$;

CREATE FUNCTION check_stock_batch_product() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN PERFORM assert_stock_batch_balance(OLD."productId"); END IF;
  IF TG_OP = 'INSERT' THEN PERFORM assert_stock_batch_balance(NEW."productId");
  ELSIF TG_OP = 'UPDATE' AND NEW."productId" <> OLD."productId" THEN PERFORM assert_stock_batch_balance(NEW."productId"); END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER "product_stock_batch_balance"
AFTER UPDATE OF "currentStock", "batchTracked" ON "products"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
WHEN (NEW."batchTracked" OR OLD."batchTracked")
EXECUTE FUNCTION check_product_stock_batches();

CREATE CONSTRAINT TRIGGER "new_product_stock_batch_balance"
AFTER INSERT ON "products"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
WHEN (NEW."batchTracked")
EXECUTE FUNCTION check_product_stock_batches();

CREATE CONSTRAINT TRIGGER "stock_batch_product_balance"
AFTER INSERT OR UPDATE OR DELETE ON "stock_batches"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_stock_batch_product();
