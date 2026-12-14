const { tanzaniaDateKey, startOfTanzaniaDay, endOfTanzaniaDay } = require("../lib/businessTime");

const methods = ["CASH", "MPESA", "TIGOPESA", "AIRTEL_MONEY", "HALOPESA", "BANK"];

function dayRange(day = tanzaniaDateKey()) {
  const date = new Date(day + "T00:00:00Z");
  if (typeof day !== "string" || !/^\d{4}-\d\d-\d\d$/.test(day) || !Number.isFinite(+date)
      || date.toISOString().slice(0, 10) !== day || day > tanzaniaDateKey()) {
    throw Object.assign(new Error("Choose a valid business day through today."), { status: 400 });
  }
  return { from: startOfTanzaniaDay(date), to: endOfTanzaniaDay(date), day };
}

// Only customer money. Cash expenses, supplier payments and the opening float
// belong to the shift summary. A converted quotation retains its original paidAt.
async function dailyCollections(db, shopId, date) {
  const { from, to, day } = dayRange(date);
  const totals = await db.$queryRaw`
    WITH receipts AS (
      SELECT "paymentMethod"::text AS method, "totalAmount"::bigint AS amount, "paymentRef" AS ref
      FROM sales WHERE "shopId" = ${shopId} AND "createdAt" >= ${from} AND "createdAt" < ${to}
        AND status='COMPLETED' AND "quotationId" IS NULL
      UNION ALL
      SELECT dp."paymentMethod"::text, dp.amount, dp."paymentRef" FROM debt_payments dp
      JOIN debts d ON d.id=dp."debtId"
      WHERE d."shopId"=${shopId} AND dp."createdAt">=${from} AND dp."createdAt"<${to}
        AND NOT EXISTS (SELECT 1 FROM quotation_payments qp WHERE qp."debtPaymentId"=dp.id)
      UNION ALL
      SELECT qp."paymentMethod"::text, CASE WHEN qp.kind='REFUND' THEN -qp.amount ELSE qp.amount END, qp."paymentRef"
      FROM quotation_payments qp JOIN quotations q ON q.id=qp."quotationId"
      WHERE q."shopId"=${shopId} AND qp."paidAt">=${from} AND qp."paidAt"<${to}
      UNION ALL
      SELECT "refundMethod"::text, -"refundAmount", "paymentRef" FROM sale_returns
      WHERE "shopId"=${shopId} AND "createdAt">=${from} AND "createdAt"<${to} AND "refundAmount">0
      UNION ALL
      SELECT "recoveryMethod"::text, "refundRecoveredAmount", "paymentRef" FROM sale_return_reversals
      WHERE "shopId"=${shopId} AND "createdAt">=${from} AND "createdAt"<${to} AND "refundRecoveredAmount">0
    ), normalized AS (
      SELECT method, amount, nullif(upper(trim(ref)), '') AS reference FROM receipts WHERE method <> 'CREDIT'
    )
    SELECT method, sum(amount)::text AS net, count(*)::int AS count,
      count(*) FILTER (WHERE reference IS NULL)::int AS missing,
      (count(reference)-count(DISTINCT reference))::int AS duplicates
    FROM normalized GROUP BY method`;
  return {
    day, methods: methods.map((method) => {
      const row = totals.find((item) => item.method === method);
      return { method, net: Number(row?.net ?? 0), count: row?.count ?? 0,
        missing: method === "CASH" ? 0 : row?.missing ?? 0,
        duplicates: method === "CASH" ? 0 : row?.duplicates ?? 0 };
    }),
  };
}
module.exports = { dayRange, dailyCollections };
