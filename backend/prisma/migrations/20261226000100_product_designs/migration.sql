ALTER TABLE "shops" ADD COLUMN "productVariantsEnabled" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "product_designs" (
    "id" TEXT PRIMARY KEY,
    "shopId" TEXT NOT NULL REFERENCES "shops"(id) ON DELETE CASCADE ON UPDATE CASCADE,
    "name" TEXT NOT NULL,
    "sellingPrice" INTEGER NOT NULL CHECK ("sellingPrice" >= 0),
    "requestKey" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL
);
CREATE UNIQUE INDEX "product_designs_id_shopId_sellingPrice_key" ON "product_designs" ("id", "shopId", "sellingPrice");
CREATE UNIQUE INDEX "product_designs_shopId_requestKey_key" ON "product_designs" ("shopId", "requestKey");
CREATE INDEX "product_designs_shopId_name_id_idx" ON "product_designs" ("shopId", "name", "id");
ALTER TABLE "products" ADD COLUMN "variantGroupId" TEXT,
    ADD COLUMN "variantSize" TEXT,
    ADD COLUMN "variantColour" TEXT,
    ADD CONSTRAINT "products_variant_fields_check" CHECK (
        ("variantGroupId" IS NULL AND "variantSize" IS NULL AND "variantColour" IS NULL)
        OR ("variantGroupId" IS NOT NULL AND "variantSize" IS NOT NULL AND "variantColour" IS NOT NULL
            AND "variantSize" <> '' AND NOT "batchTracked" AND NOT "isInternalUse"
            AND "wholesalePrice" IS NULL AND "wholesaleMinQty" IS NULL AND "promotionPrice" IS NULL)
    ),
    ADD CONSTRAINT "products_variantGroupId_shopId_sellingPrice_fkey"
        FOREIGN KEY ("variantGroupId", "shopId", "sellingPrice") REFERENCES "product_designs" ("id", "shopId", "sellingPrice")
        ON DELETE NO ACTION ON UPDATE CASCADE;
CREATE UNIQUE INDEX "products_variantGroupId_variantSize_variantColour_key"
    ON "products" ("variantGroupId", "variantSize", "variantColour");
