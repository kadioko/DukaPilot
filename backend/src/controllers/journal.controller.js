const prisma = require("../lib/prisma");
const { getShopIdForUser } = require("../lib/shopAccess");
const { tanzaniaDateKey } = require("../lib/businessTime");
const { dayRange } = require("../services/dailyCollections.service");

const statements = require("../services/journalStatements.service");

const chart = {
  CASH: "ASSET", BANK: "ASSET", MOBILE: "ASSET", RECEIVABLES: "ASSET", INVENTORY: "ASSET", EQUIPMENT: "ASSET",
  SUSPENSE_OUT: "ASSET", SUSPENSE_IN: "LIABILITY",
  DEPOSITS: "LIABILITY", PAYABLES: "LIABILITY", LOANS: "LIABILITY", TAX_DUE: "LIABILITY",
  CAPITAL: "EQUITY", DRAWINGS: "EQUITY", RETAINED: "EQUITY",
  SALES: "INCOME", OTHER_INCOME: "INCOME", COST_OF_SALES: "EXPENSE", EXPENSES: "EXPENSE",
};
const fields = { id: true, day: true, debit: true, credit: true, amount: true, memo: true, sourceType: true, sourceId: true, reversalOfId: true };
function fail(message, status = 400) { throw Object.assign(new Error(message), { status }); }
function owner(fn) {
  return (req, res, next) => {
    if (req.user.staffId) return res.status(403).json({ error: "Only owners can access the journal." });
    return Promise.resolve(fn(req, res)).catch(next);
  };
}
function businessDate(day) {
  if (!day || typeof day !== "string" || day < "0001-01-01") fail("Choose a business day.");
  dayRange(day);
  return new Date(day + "T00:00:00Z");
}

function balances(debits, credits) {
  const accounts = Object.entries(chart).map(([code, type]) => {
    const debit = debits.find(row => row.debit === code)?._sum.amount || 0;
    const credit = credits.find(row => row.credit === code)?._sum.amount || 0;
    const net = debit - credit;
    return { code, type, debit, credit, debitBalance: Math.max(net, 0), creditBalance: Math.max(-net, 0) };
  });
  const sum = type => accounts.filter(row => row.type === type).reduce((n, row) => n + row.debit - row.credit, 0);
  const profit = -(sum("INCOME") + sum("EXPENSE")) || 0;
  const assets = sum("ASSET");
  const liabilities = -sum("LIABILITY") || 0;
  const equity = -sum("EQUITY") + profit;
  const debitTotal = accounts.reduce((n, row) => n + row.debitBalance, 0);
  const creditTotal = accounts.reduce((n, row) => n + row.creditBalance, 0);
  if (![assets, liabilities, equity, profit, debitTotal, creditTotal].every(Number.isSafeInteger)
      || debitTotal !== creditTotal || assets !== liabilities + equity) fail("Journal totals need review.", 409);
  return { accounts, assets, liabilities, equity, profit, debitTotal, creditTotal };
}

const report = owner(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const day = req.query.day ?? tanzaniaDateKey();
  const account = req.query.account || "";
  if (account && !Object.hasOwn(chart, account)) fail("Choose an account.");
  const page = Math.max(1, Math.min(100000, parseInt(req.query.page, 10) || 1));
  const where = { shopId, day: { lte: businessDate(day) } };
  const [shop, debits, credits, entries] = await prisma.$transaction([
    prisma.shop.findUniqueOrThrow({ where: { id: shopId }, select: { journalClosedThrough: true, automaticBooksFrom: true } }),
    prisma.journalEntry.groupBy({ by: ["debit"], where, _sum: { amount: true } }),
    prisma.journalEntry.groupBy({ by: ["credit"], where, _sum: { amount: true } }),
    prisma.journalEntry.findMany({
      where: { ...where, ...(account ? { OR: [{ debit: account }, { credit: account }] } : {}) },
      orderBy: [{ day: "desc" }, { createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * 25, take: 26,
      select: { ...fields, reversal: { select: { id: true, day: true } } },
    }),
  ], { isolationLevel: "RepeatableRead" });
  res.set("Cache-Control", "private, no-store");
  res.json({ ...balances(debits, credits), shopId, day, automaticBooksFrom: shop.automaticBooksFrom, closedThrough: shop.journalClosedThrough, entries: entries.slice(0, 25), more: entries.length > 25 });
});

async function lockedShop(tx, shopId) {
  await tx.$queryRaw`SELECT id FROM shops WHERE id = ${shopId} FOR UPDATE`;
  return tx.shop.findUniqueOrThrow({ where: { id: shopId }, select: { journalClosedThrough: true, automaticBooksFrom: true } });
}

const post = owner(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const { requestKey, reversalOfId = null } = req.body;
  const day = businessDate(req.body.day);
  const memo = String(req.body.memo || "").trim();
  if (!memo || memo.length > 300 || typeof requestKey !== "string" || !/^[a-f0-9-]{16,80}$/i.test(requestKey)) {
    fail("Enter a memo and a valid retry key.");
  }
  const result = await prisma.$transaction(async tx => {
    const shop = await lockedShop(tx, shopId);
    let { debit, credit, amount } = req.body;
    let original;
    if (reversalOfId !== null) {
      if (typeof reversalOfId !== "string" || !reversalOfId) fail("Choose a valid entry.");
      original = await tx.journalEntry.findFirst({ where: { id: reversalOfId, shopId }, include: { reversal: true } });
      if (!original) fail("Entry not found.", 404);
      if (original.sourceType) fail("Correct this entry at its source.", 409);
      if (await tx.statementMatch.count({ where: { entryId: original.id } })) fail("Undo the statement match first.", 409);
      if (original.reversalOfId || day < original.day) fail("Invalid reversal date or entry.");
      debit = original.credit;
      credit = original.debit;
      amount = original.amount;
    }
    if (typeof debit !== "string" || typeof credit !== "string" || !Object.hasOwn(chart, debit) || !Object.hasOwn(chart, credit)
        || debit === credit || !Number.isSafeInteger(amount) || amount < 1 || amount > 2147483647) fail("Use distinct accounts and a positive whole TZS amount.");
    if ([debit, credit].some(code => code.startsWith("SUSPENSE_"))) fail("Use Statement reconciliation to post to suspense.");
    const prior = await tx.journalEntry.findUnique({ where: { shopId_requestKey: { shopId, requestKey } }, select: fields });
    if (prior) {
      if (+prior.day !== +day || prior.debit !== debit || prior.credit !== credit || prior.amount !== amount ||
          prior.memo !== memo || prior.reversalOfId !== reversalOfId) fail("This key belongs to a different entry.", 409);
      return { entry: prior, replay: true };
    }
    if (original?.reversal) fail("Entry already reversed.", 409);
    if (shop.journalClosedThrough && day <= shop.journalClosedThrough) fail("This journal period is locked.", 409);
    const entry = await tx.journalEntry.create({ data: {
      shopId, requestKey, day, debit, credit, amount, memo, reversalOfId, recordedBy: req.user.userId,
    }, select: fields });
    return { entry };
  });
  req.audit = { action: reversalOfId ? "journal.reverse" : "journal.post", resourceType: "journal_entry", resourceId: result.entry.id };
  res.status(result.replay ? 200 : 201).json(result);
});

const close = owner(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const through = businessDate(req.body.day);
  if (req.body.confirm !== true || req.body.day >= tanzaniaDateKey()) fail("Confirm a completed business day.");
  await prisma.$transaction(async tx => {
    const current = await lockedShop(tx, shopId);
    if (current.journalClosedThrough && through < current.journalClosedThrough) fail("Closed dates cannot be reopened here.", 409);
    await tx.shop.update({ where: { id: shopId }, data: { journalClosedThrough: through } });
  });
  req.audit = { action: "journal.close", resourceType: "shop", resourceId: shopId, metadata: { day: req.body.day } };
  res.json({ closedThrough: through });
});

const opening = owner(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const result = await prisma.$transaction(tx => statements.preview(tx, shopId), { isolationLevel: "RepeatableRead" });
  res.set("Cache-Control", "private, no-store");
  res.json(result);
});

const financials = owner(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const from = businessDate(req.query.from);
  const through = businessDate(req.query.through);
  if (from > through) fail("Start date must be on or before the end date.");
  if (!["branch", "all"].includes(req.query.scope || "branch")) fail("Invalid reporting scope.");
  const result = await prisma.$transaction(
    tx => statements.statements(tx, shopId, from, through, req.query.scope === "all", balances),
    { isolationLevel: "RepeatableRead", timeout: 15000 });
  res.set("Cache-Control", "private, no-store");
  res.json(result);
});

const enable = owner(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  if (req.body.confirm !== true || req.body.shopId !== shopId) fail("Confirm opening balances for this branch.");
  const result = await prisma.$transaction(async tx => {
    const shop = await lockedShop(tx, shopId);
    if (shop.automaticBooksFrom) return { automaticBooksFrom: shop.automaticBooksFrom };
    const count = await statements.saveOpening(tx, req, shopId);
    const [updated] = await tx.$queryRaw`UPDATE shops SET "automaticBooksFrom" = clock_timestamp() AT TIME ZONE 'UTC'
      WHERE id = ${shopId} RETURNING "automaticBooksFrom"`;
    return { automaticBooksFrom: updated.automaticBooksFrom, count };
  }, { timeout: 15000 });
  req.audit = { action: "journal.enable", resourceType: "shop", resourceId: shopId, metadata: { openingEntries: result.count } };
  res.json({ automaticBooksFrom: result.automaticBooksFrom });
});

module.exports = { report, post, close, enable, opening, financials, owner, businessDate, lockedShop, chart };
