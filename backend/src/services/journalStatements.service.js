const { Prisma } = require("@prisma/client");
const { createHash } = require("node:crypto");
const { canUseFeature } = require("../lib/entitlements");
const { tanzaniaDateKey } = require("../lib/businessTime");

const cashAccounts = new Set(["CASH", "BANK", "MOBILE"]);
const openingAssets = ["CASH", "BANK", "MOBILE", "RECEIVABLES", "INVENTORY", "EQUIPMENT"];
const openingLiabilities = ["PAYABLES", "DEPOSITS", "LOANS", "TAX_DUE"];

function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function safe(value) {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) fail("Report amount exceeds the supported range.", 409);
  return n;
}

// Aging always refers to current operational balances. Due dates are kept
// separate from receipt ages, and supplier credits never hide overdue invoices.
async function outstanding(tx, ids, today) {
  const shops = Prisma.join(ids);
  const rows = await tx.$queryRaw`
    WITH invoices AS (
      SELECT 'customer' AS side, d.amount::bigint - d."amountPaid" AS amount,
        (d."dueDate" + interval '3 hours')::date AS due
      FROM debts d WHERE d."shopId" IN (${shops}) AND d.status IN ('OPEN','PARTIAL')
      UNION ALL
      SELECT 'supplier', r."totalLandedCost"::bigint - coalesce(c."correctedAmount",r."paidAtReceipt")
        - coalesce((SELECT sum(a.amount) FROM supplier_payment_allocations a
            JOIN supplier_payments p ON p.id = a."supplierPaymentId"
            WHERE a."stockReceiptId" = r.id AND p."shopId" = r."shopId"),0)
        - coalesce((SELECT sum(l.amount) FROM supplier_credits s JOIN supplier_credit_lines l ON l."supplierCreditId" = s.id
            WHERE s."stockReceiptId" = r.id AND s."shopId" = r."shopId"),0),
        r."paymentDueDate"
      FROM stock_receipts r
      LEFT JOIN LATERAL (
        SELECT pc."correctedAmount" FROM stock_receipt_payment_corrections pc
        WHERE pc."stockReceiptId" = r.id AND pc."shopId" = r."shopId"
          AND NOT EXISTS (SELECT 1 FROM stock_receipt_payment_corrections n WHERE n."previousCorrectionId" = pc.id)
        LIMIT 1
      ) c ON true
      WHERE r."shopId" IN (${shops}) AND r."voidedAt" IS NULL
    ), grouped AS (
      SELECT side, amount, CASE
        WHEN amount < 0 THEN 'credit'
        WHEN due IS NULL THEN 'undated'
        WHEN due >= ${today}::date THEN 'current'
        WHEN ${today}::date - due <= 30 THEN 'days1'
        WHEN ${today}::date - due <= 60 THEN 'days31'
        WHEN ${today}::date - due <= 90 THEN 'days61'
        ELSE 'days91' END AS bucket FROM invoices WHERE amount <> 0
    )
    SELECT side, bucket, sum(amount)::bigint AS total FROM grouped GROUP BY side, bucket`;
  const empty = () => ({ current: 0, undated: 0, days1: 0, days31: 0, days61: 0, days91: 0, credit: 0, overdue: 0, net: 0 });
  const result = { customer: empty(), supplier: empty() };
  for (const { side, bucket, total } of rows) {
    const group = result[side];
    group[bucket] = safe(total);
    group.net = safe(group.net + safe(total));
    if (bucket.startsWith("days")) group.overdue = safe(group.overdue + safe(total));
  }
  return result;
}

async function preview(tx, shopId) {
  const day = tanzaniaDateKey();
  const shop = await tx.shop.findUniqueOrThrow({ where: { id: shopId },
    select: { name: true, nextSaleNumber: true, automaticBooksFrom: true, journalClosedThrough: true } });
  if (shop.automaticBooksFrom) fail("Automatic posting is already enabled.", 409);
  const journal = await tx.journalEntry.groupBy({ by: ["debit", "credit"], where: { shopId }, _sum: { amount: true }, _count: true,
    orderBy: [{ debit: "asc" }, { credit: "asc" }] });
  const existing = journal.reduce((n, row) => n + row._count, 0);
  const aging = await outstanding(tx, [shopId], day);
  // A cash sale or expense can change counted funds without changing any
  // of the suggested amounts. Invalidate the review for those events too.
  const [hints] = await tx.$queryRaw`SELECT
    (SELECT count(*)::int FROM sales WHERE "shopId" = ${shopId} AND status = 'COMPLETED') AS sales,
    (SELECT count(*)::int FROM expenses WHERE "shopId" = ${shopId}) AS expenses,
    (SELECT max("updatedAt") FROM expenses WHERE "shopId" = ${shopId}) AS last_expense,
    (SELECT count(*)::int FROM stock_receipts WHERE "shopId" = ${shopId}) AS receipts,
    (SELECT count(*)::int FROM sale_returns WHERE "shopId" = ${shopId}) AS returns,
    (SELECT count(*)::int FROM sale_return_reversals WHERE "shopId" = ${shopId}) AS recoveries,
    (SELECT count(*)::int FROM supplier_payments WHERE "shopId" = ${shopId}) AS settlements,
    (SELECT count(*)::int FROM stock_receipt_payment_corrections WHERE "shopId" = ${shopId}) AS corrections,
    (SELECT max("updatedAt") FROM debts WHERE "shopId" = ${shopId}) AS last_debt,
    (SELECT coalesce(round(sum("currentStock"::numeric * "buyingPrice")),0)::bigint FROM products
     WHERE "shopId" = ${shopId} AND "isActive") AS inventory,
    (SELECT coalesce(sum(q."amountPaid"),0)::bigint FROM quotations q
     WHERE q."shopId" = ${shopId} AND NOT EXISTS (SELECT 1 FROM sales s WHERE s."quotationId" = q.id)) AS deposits`;
  const { inventory, deposits, ...activity } = hints;
  const suggested = { INVENTORY: safe(inventory), RECEIVABLES: aging.customer.net,
    PAYABLES: aging.supplier.net, DEPOSITS: safe(deposits) };
  const version = createHash("sha256").update(JSON.stringify({ shopId, day, journal, suggested, shop, activity })).digest("hex");
  return { shopId, name: shop.name, day, suggested, existing, version };
}

async function saveOpening(tx, req, shopId) {
  const { opening, version } = req.body;
  if (!opening || typeof opening !== "object" || Array.isArray(opening) || typeof version !== "string")
    fail("Review the opening balances first.");
  const current = await preview(tx, shopId);
  if (version !== current.version) fail("Balances changed. Refresh and review the opening figures again.", 409);
  const entries = [];
  const codes = [...openingAssets, ...openingLiabilities];
  if (current.existing && Object.keys(opening).length) fail("This branch already has journal entries. Use its recorded balances.", 409);
  for (const [code, amount] of Object.entries(opening)) {
    if (!codes.includes(code) || !Number.isSafeInteger(amount) || amount > 2147483647 ||
        amount < (code === "PAYABLES" ? -2147483647 : 0)) fail("Check opening amounts. Use whole TZS.");
    if (!amount) continue;
    const debit = openingAssets.includes(code) || amount < 0;
    entries.push({ shopId, day: new Date(current.day + "T00:00:00Z"), debit: debit ? code : "CAPITAL",
      credit: debit ? "CAPITAL" : code, amount: Math.abs(amount), recordedBy: req.user.userId,
      memo: "Opening balance · " + code, requestKey: "opening:" + code, sourceType: "Opening", sourceId: shopId });
  }
  if (entries.length) await tx.journalEntry.createMany({ data: entries });
  return entries.length;
}

// Inter-account transfers are excluded. Opening balances are included in
// starting cash even when the wizard ran on the first day of the period.
function cashFlow(groups, closing) {
  const result = { operating: 0, investing: 0, financing: 0, receipts: 0, payments: 0, closing };
  for (const { debit, credit, _sum } of groups) {
    const incoming = cashAccounts.has(debit);
    if (incoming === cashAccounts.has(credit)) continue;
    const other = incoming ? credit : debit;
    const kind = other.startsWith("SUSPENSE_") ? "unclassified" : other === "EQUIPMENT" ? "investing"
      : ["CAPITAL", "DRAWINGS", "LOANS", "RETAINED"].includes(other) ? "financing" : "operating";
    const amount = safe(_sum.amount);
    const key = incoming ? "receipts" : "payments";
    result[key] = safe(result[key] + amount);
    result[kind] = safe((result[kind] || 0) + (incoming ? amount : -amount));
  }
  result.change = safe(result.receipts - result.payments);
  result.opening = safe(closing - result.change);
  return result;
}

async function statements(tx, shopId, from, through, combined, balances) {
  const selected = await tx.shop.findUniqueOrThrow({ where: { id: shopId }, select: { name: true, parentShopId: true, automaticBooksFrom: true } });
  const rootId = selected.parentShopId || shopId;
  const root = await tx.shop.findUniqueOrThrow({ where: { id: rootId },
    select: { name: true, plan: true, isActive: true, trialEndsAt: true, subscriptionEndsAt: true } });
  const canCombine = canUseFeature(root, "BRANCHES");
  if (combined && !canCombine) fail("An active branch plan is required.", 403);
  const branches = combined ? await tx.shop.findMany({
    where: { OR: [{ id: rootId }, { parentShopId: rootId, branchArchived: false, isActive: true }] },
    orderBy: { name: "asc" }, select: { id: true, name: true, automaticBooksFrom: true },
  }) : [{ id: shopId, ...selected }];
  const ids = branches.map(b => b.id);
  const where = { shopId: { in: ids }, day: { lte: through } };
  const ending = balances(
    await tx.journalEntry.groupBy({ by: ["debit"], where, _sum: { amount: true } }),
    await tx.journalEntry.groupBy({ by: ["credit"], where, _sum: { amount: true } }));
  const movements = await tx.journalEntry.groupBy({ by: ["debit", "credit"], _sum: { amount: true },
    where: { ...where, day: { gte: from, lte: through }, OR: [{ sourceType: null }, { sourceType: { not: "Opening" } }] } });
  const net = code => safe(movements.reduce((sum, g) => sum + (g.debit === code ? g._sum.amount : g.credit === code ? -g._sum.amount : 0), 0));
  const sales = -net("SALES"), cost = net("COST_OF_SALES"), expenses = net("EXPENSES"), other = -net("OTHER_INCOME");
  const gross = safe(sales - cost);
  const profit = safe(gross + other - expenses);
  const balance = code => {
    const a = ending.accounts.find(account => account.code === code);
    return safe(a.debitBalance - a.creditBalance);
  };
  const closing = safe(balance("CASH") + balance("BANK") + balance("MOBILE"));
  const today = tanzaniaDateKey();
  const aging = await outstanding(tx, ids, today);
  const differences = through.toISOString().slice(0, 10) === today ? {
    receivables: safe(balance("RECEIVABLES") - aging.customer.net),
    payables: safe(-balance("PAYABLES") - aging.supplier.net),
  } : null;
  return { ...ending, name: combined ? root.name : selected.name, combined, canCombine, branches: branches.map(b =>
      ({ name: b.name, automaticBooksFrom: b.automaticBooksFrom })),
    from: from.toISOString().slice(0, 10), through: through.toISOString().slice(0, 10),
    income: { sales, cost, gross, expenses, other, profit }, cash: cashFlow(movements, closing),
    aging: { ...aging, today }, differences };
}

module.exports = { preview, saveOpening, statements };
