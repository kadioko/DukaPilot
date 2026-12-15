-- Posting happens in the same transaction as the operational record. A failed
-- transaction leaves neither side behind. No history is replayed at activation.
ALTER TABLE shops ADD COLUMN "automaticBooksFrom" TIMESTAMP(3);
ALTER TABLE journal_entries ADD COLUMN "sourceType" TEXT, ADD COLUMN "sourceId" TEXT;
CREATE INDEX "journal_entries_shopId_sourceType_sourceId_idx" ON journal_entries ("shopId", "sourceType", "sourceId");
ALTER TABLE debt_payments ADD COLUMN "isDepositTransfer" BOOLEAN NOT NULL DEFAULT false;

CREATE FUNCTION dp_tender(method "PaymentMethod") RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT CASE method WHEN 'CASH' THEN 'CASH' WHEN 'BANK' THEN 'BANK'
                     WHEN 'CREDIT' THEN 'RECEIVABLES' ELSE 'MOBILE' END
$$;

CREATE FUNCTION dp_post(branch text, origin text, ref text, occurred timestamp,
                        dr text, cr text, value bigint) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  enabled timestamp;
  locked date;
  effective date;
  intended date := (occurred + interval '3 hours')::date;
  entry_id text;
  remaining bigint := abs(value);
  part integer;
BEGIN
  IF value = 0 THEN RETURN; END IF;
  -- Lock even a disabled branch so we wait for a concurrent activation.
  -- KEY SHARE conflicts with the owner's explicit FOR UPDATE during activation
  -- or close, while allowing the POS to increment the receipt counter.
  SELECT "automaticBooksFrom", "journalClosedThrough" INTO enabled, locked
    FROM shops WHERE id = branch FOR KEY SHARE;
  IF enabled IS NULL THEN RETURN; END IF;
  effective := greatest(intended, (enabled + interval '3 hours')::date, locked + 1);
  -- Extended cost can exceed the per-line Int limit for large quantities.
  WHILE remaining > 0 LOOP
    part := least(remaining, 2147483647);
    entry_id := gen_random_uuid()::text;
    INSERT INTO journal_entries
      (id, "shopId", day, debit, credit, amount, memo, "requestKey", "recordedBy", "sourceType", "sourceId")
    VALUES (entry_id, branch, effective, CASE WHEN value > 0 THEN dr ELSE cr END,
            CASE WHEN value > 0 THEN cr ELSE dr END, part,
            origin || ' #' || right(ref, 8) || CASE WHEN intended <> effective THEN ' (' || intended || ')' ELSE '' END,
            'auto:' || entry_id, 'system', origin, ref);
    remaining := remaining - part;
  END LOOP;
END $$;

CREATE FUNCTION dp_sale_journal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  line record;
  tax integer := 0;
  tender text := dp_tender(NEW."paymentMethod");
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'COMPLETED' AND NEW.status = 'VOIDED' THEN
      -- Reverse exactly the original legs, even if an item was later unlinked.
      FOR line IN SELECT * FROM journal_entries WHERE "shopId" = NEW."shopId" AND "sourceId" = NEW.id
          AND "sourceType" IN ('Sale','Sale tax','Cost of sales') LOOP
        PERFORM dp_post(NEW."shopId", 'Sale void', NEW.id, coalesce(NEW."voidedAt", now() AT TIME ZONE 'UTC'),
                         line.credit, line.debit, line.amount);
      END LOOP;
    END IF;
    RETURN NULL;
  END IF;
  IF NEW.status <> 'COMPLETED' THEN RETURN NULL; END IF;
  IF NEW."quotationId" IS NOT NULL THEN
    SELECT "taxAmount" INTO tax FROM quotations WHERE id = NEW."quotationId";
    -- Fully prepaid sales consume deposits directly. Partial deposits pass through debt_payments.
    IF NEW."paymentMethod" <> 'CREDIT' THEN tender := 'DEPOSITS'; END IF;
  END IF;
  PERFORM dp_post(NEW."shopId", 'Sale', NEW.id, NEW."createdAt", tender, 'SALES', NEW."totalAmount" - tax);
  PERFORM dp_post(NEW."shopId", 'Sale tax', NEW.id, NEW."createdAt", tender, 'TAX_DUE', tax);
  RETURN NULL;
END $$;
CREATE TRIGGER book_sale AFTER INSERT OR UPDATE OF status ON sales FOR EACH ROW EXECUTE FUNCTION dp_sale_journal();

CREATE FUNCTION dp_customer_journal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  branch text;
  parent sales%ROWTYPE;
  cost bigint;
BEGIN
  CASE TG_TABLE_NAME
  WHEN 'sale_items' THEN
    IF NEW."productId" IS NOT NULL AND NEW."buyingPrice" > 0 THEN
      SELECT * INTO parent FROM sales WHERE id = NEW."saleId";
      IF parent.status = 'COMPLETED' THEN
        PERFORM dp_post(parent."shopId", 'Cost of sales', parent.id, parent."createdAt",
                        'COST_OF_SALES', 'INVENTORY', NEW.quantity::bigint * NEW."buyingPrice");
      END IF;
    END IF;
  WHEN 'quotation_payments' THEN
    -- After conversion the debt payment is the single source of the receipt.
    IF NEW."debtPaymentId" IS NULL AND NOT EXISTS (SELECT 1 FROM sales WHERE "quotationId" = NEW."quotationId") THEN
      SELECT "shopId" INTO branch FROM quotations WHERE id = NEW."quotationId";
      PERFORM dp_post(branch, 'Quote deposit', NEW.id, NEW."paidAt", dp_tender(NEW."paymentMethod"), 'DEPOSITS',
                      CASE WHEN NEW.kind = 'REFUND' THEN -NEW.amount ELSE NEW.amount END);
    END IF;
  WHEN 'debt_payments' THEN
    SELECT "shopId" INTO branch FROM debts WHERE id = NEW."debtId";
    PERFORM dp_post(branch, 'Debt payment', NEW.id, NEW."createdAt",
                    CASE WHEN NEW."isDepositTransfer" THEN 'DEPOSITS' ELSE dp_tender(NEW."paymentMethod") END,
                    'RECEIVABLES', NEW.amount);
  WHEN 'sale_returns' THEN
    PERFORM dp_post(NEW."shopId", 'Sale return', NEW.id, NEW."createdAt", 'SALES', 'RECEIVABLES', NEW."debtReduction");
    PERFORM dp_post(NEW."shopId", 'Sale refund', NEW.id, NEW."createdAt", 'SALES', dp_tender(NEW."refundMethod"), NEW."refundAmount");
  WHEN 'sale_return_items' THEN
    SELECT "shopId" INTO branch FROM sale_returns WHERE id = NEW."saleReturnId";
    PERFORM dp_post(branch, 'Restock', NEW.id, NEW."createdAt", 'INVENTORY', 'COST_OF_SALES',
                    NEW."restockQuantity"::bigint * NEW."buyingPrice");
  WHEN 'sale_return_reversals' THEN
    PERFORM dp_post(NEW."shopId", 'Return reversal', NEW.id, NEW."createdAt", 'RECEIVABLES', 'SALES', NEW."debtRestored");
    PERFORM dp_post(NEW."shopId", 'Refund recovery', NEW.id, NEW."createdAt", dp_tender(NEW."recoveryMethod"), 'SALES', NEW."refundRecoveredAmount");
    SELECT sum("restockQuantity"::bigint * "buyingPrice") INTO cost FROM sale_return_items WHERE "saleReturnId" = NEW."saleReturnId";
    PERFORM dp_post(NEW."shopId", 'Restock reversal', NEW.id, NEW."createdAt", 'COST_OF_SALES', 'INVENTORY', coalesce(cost, 0));
  END CASE;
  RETURN NULL;
END $$;
CREATE TRIGGER book_sale_items AFTER INSERT ON sale_items FOR EACH ROW EXECUTE FUNCTION dp_customer_journal();
CREATE TRIGGER book_quotation_payments AFTER INSERT ON quotation_payments FOR EACH ROW EXECUTE FUNCTION dp_customer_journal();
CREATE TRIGGER book_debt_payments AFTER INSERT ON debt_payments FOR EACH ROW EXECUTE FUNCTION dp_customer_journal();
CREATE TRIGGER book_sale_returns AFTER INSERT ON sale_returns FOR EACH ROW EXECUTE FUNCTION dp_customer_journal();
CREATE TRIGGER book_sale_return_items AFTER INSERT ON sale_return_items FOR EACH ROW EXECUTE FUNCTION dp_customer_journal();
CREATE TRIGGER book_sale_return_reversals AFTER INSERT ON sale_return_reversals FOR EACH ROW EXECUTE FUNCTION dp_customer_journal();

CREATE FUNCTION dp_purchase_journal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent supplier_credits%ROWTYPE;
BEGIN
  CASE TG_TABLE_NAME
  WHEN 'stock_receipts' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM dp_post(NEW."shopId", 'Stock received', NEW.id, NEW."receivedAt", 'INVENTORY', 'PAYABLES', NEW."totalLandedCost");
      PERFORM dp_post(NEW."shopId", 'Paid at receipt', NEW.id, NEW."receivedAt", 'PAYABLES', dp_tender(NEW."paymentMethod"), NEW."paidAtReceipt");
    ELSE
      PERFORM dp_post(NEW."shopId", 'Receipt adjustment', NEW.id, now() AT TIME ZONE 'UTC',
                      'INVENTORY', 'PAYABLES', NEW."totalLandedCost" - OLD."totalLandedCost");
    END IF;
  WHEN 'stock_receipt_payment_corrections' THEN
    PERFORM dp_post(NEW."shopId", 'Receipt payment reversal', NEW.id, NEW."createdAt",
                    dp_tender(NEW."previousMethod"), 'PAYABLES', NEW."previousAmount");
    PERFORM dp_post(NEW."shopId", 'Receipt payment correction', NEW.id, NEW."createdAt",
                    'PAYABLES', dp_tender(NEW."correctedMethod"), NEW."correctedAmount");
  WHEN 'supplier_payments' THEN
    -- Refunds and reversals already carry their direction in the stored amount.
    PERFORM dp_post(NEW."shopId", 'Supplier payment', NEW.id, NEW."paidAt", 'PAYABLES', dp_tender(NEW."paymentMethod"), NEW.amount);
  WHEN 'supplier_credit_lines' THEN
    SELECT * INTO parent FROM supplier_credits WHERE id = NEW."supplierCreditId";
    PERFORM dp_post(parent."shopId", 'Supplier credit', NEW.id, parent."issuedAt", 'PAYABLES', 'INVENTORY', NEW.amount);
  END CASE;
  RETURN NULL;
END $$;
CREATE TRIGGER book_receipts AFTER INSERT OR UPDATE OF "totalLandedCost" ON stock_receipts FOR EACH ROW EXECUTE FUNCTION dp_purchase_journal();
CREATE TRIGGER book_stock_receipt_payment_corrections AFTER INSERT ON stock_receipt_payment_corrections FOR EACH ROW EXECUTE FUNCTION dp_purchase_journal();
CREATE TRIGGER book_supplier_payments AFTER INSERT ON supplier_payments FOR EACH ROW EXECUTE FUNCTION dp_purchase_journal();
CREATE TRIGGER book_supplier_credit_lines AFTER INSERT ON supplier_credit_lines FOR EACH ROW EXECUTE FUNCTION dp_purchase_journal();

CREATE FUNCTION dp_expense_journal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD.amount, OLD."paymentMethod", OLD."spentAt", OLD."requiresDateReview")
      IS NOT DISTINCT FROM (NEW.amount, NEW."paymentMethod", NEW."spentAt", NEW."requiresDateReview") THEN
    RETURN NULL;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    -- Never manufacture a reversal of an expense entered before activation.
    IF NOT OLD."requiresDateReview" THEN
      IF NOT EXISTS (SELECT 1 FROM journal_entries WHERE "shopId" = OLD."shopId"
                     AND "sourceType" = 'Expense' AND "sourceId" = OLD.id) THEN RETURN NULL; END IF;
      PERFORM dp_post(OLD."shopId", 'Expense reversal', OLD.id, OLD."spentAt", dp_tender(OLD."paymentMethod"), 'EXPENSES', OLD.amount);
    END IF;
  END IF;
  IF TG_OP <> 'DELETE' AND NOT NEW."requiresDateReview" THEN
    PERFORM dp_post(NEW."shopId", 'Expense', NEW.id, NEW."spentAt", 'EXPENSES', dp_tender(NEW."paymentMethod"), NEW.amount);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER book_expenses AFTER INSERT OR UPDATE OR DELETE ON expenses FOR EACH ROW EXECUTE FUNCTION dp_expense_journal();
