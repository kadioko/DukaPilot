ALTER TABLE "shops"
  ADD COLUMN "staffPurchaseLimit" INTEGER,
  ADD COLUMN "requireOrderForStaffReceiving" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT "shops_staff_purchase_limit_positive" CHECK ("staffPurchaseLimit" > 0);
