const crypto = require("node:crypto");
const { performance } = require("node:perf_hooks");
const prisma = require("../lib/prisma");
const { getShopIdForUser } = require("../lib/shopAccess");
const { startOfTanzaniaDay, endOfTanzaniaDay } = require("../lib/businessTime");
const { occurredExpenseDateSql } = require("../lib/expenseReporting");
const { cashSessionActorId, findOpenCashSession } = require("../lib/cashSession");
const { recordRequestPhase } = require("../middleware/requestDiagnostics");
const { recordAutomaticCashEvent } = require("../services/cashHolding.service");

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function recordElapsedPhase(req, name, startedAt) {
  recordRequestPhase(req, name, performance.now() - startedAt);
}

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function canManageAllSessions(req) {
  return req.user.role === "ADMIN" || !req.user.staffId || Boolean(req.user.permissions?.canManageCashSessions);
}

function canOpenOwnSession(req) {
  return !req.user.staffId || Boolean(req.user.permissions?.canSell);
}

function paginationValue(value, fallback, maximum) {
  return Math.min(Math.max(Number(value) || fallback, 1), maximum);
}

function publicCashSession(session) {
  if (!session) return session;
  const safeSession = { ...session };
  delete safeSession.openRequestId;
  delete safeSession.openRequestHash;
  return safeSession;
}

function expenseDateRangeForSession(session, now = new Date()) {
  const openedAt = session.openedAt || now;
  const through = session.status === "CLOSED" ? (session.closedAt || session.openedAt) : now;
  return { gte: startOfTanzaniaDay(openedAt), lt: endOfTanzaniaDay(through || openedAt) };
}

async function sessionExpenseAggregate(tx, session) {
  const range = expenseDateRangeForSession(session);
  if (typeof tx.$queryRawUnsafe !== "function") {
    return tx.expense.aggregate({ where: { cashSessionId: session.id, paymentMethod: "CASH", spentAt: range }, _sum: { amount: true }, _count: { id: true } });
  }
  const rows = await tx.$queryRawUnsafe(
    `SELECT COALESCE(SUM(e.amount), 0)::bigint AS amount, COUNT(*)::int AS count
     FROM expenses e
     WHERE e."cashSessionId" = $1 AND e."shopId" = $2 AND e."paymentMethod" = 'CASH'
       AND e."spentAt" >= $3 AND e."spentAt" < $4 AND ${occurredExpenseDateSql("e")}`,
    session.id, session.shopId, range.gte, range.lt,
  );
  return { _sum: { amount: Number(rows[0]?.amount || 0) }, _count: { id: Number(rows[0]?.count || 0) } };
}

async function sessionExpenseGroups(tx, sessions) {
  const sessionIds = sessions.map((session) => session.id);
  if (typeof tx.$queryRawUnsafe !== "function") {
    return tx.expense.groupBy({
      by: ["cashSessionId"],
      where: {
        cashSessionId: { in: sessionIds },
        paymentMethod: "CASH",
        OR: sessions.map((session) => ({ cashSessionId: session.id, spentAt: expenseDateRangeForSession(session) })),
      },
      _sum: { amount: true },
      _count: { id: true },
    });
  }
  return tx.$queryRawUnsafe(
    `SELECT e."cashSessionId", COALESCE(SUM(e.amount), 0)::bigint AS amount, COUNT(*)::int AS count
     FROM expenses e JOIN cash_sessions cs ON cs.id = e."cashSessionId"
     WHERE e."cashSessionId" = ANY($1::text[]) AND e."paymentMethod" = 'CASH'
       AND e."spentAt" >= (date_trunc('day', cs."openedAt" AT TIME ZONE 'Africa/Dar_es_Salaam') AT TIME ZONE 'Africa/Dar_es_Salaam')
       AND e."spentAt" < ((date_trunc('day', COALESCE(cs."closedAt", $2::timestamptz) AT TIME ZONE 'Africa/Dar_es_Salaam') + interval '1 day') AT TIME ZONE 'Africa/Dar_es_Salaam')
       AND ${occurredExpenseDateSql("e")}
     GROUP BY e."cashSessionId"`,
    sessionIds, new Date(),
  );
}

function dateBoundary(value, endExclusive = false) {
  if (!value) return null;
  const text = String(value).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return undefined;
  const date = new Date(`${text}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text) return undefined;
  return endExclusive ? new Date(date.getTime() + 24 * 60 * 60 * 1000) : date;
}

// Quote payments already represent collected money. This avoids counting a
// legacy converted quote sale in the same cash session a second time.
function cashSaleWhere(cashSessionId) {
  return {
    cashSessionId,
    paymentMethod: "CASH",
    status: "COMPLETED",
    NOT: {
      quotation: {
        is: {
          payments: { some: { kind: "PAYMENT", paymentMethod: "CASH", debtPaymentId: null } },
        },
      },
    },
  };
}

async function actorName(tx, user) {
  if (user.staffId) {
    const staff = await tx.staffMember.findFirst({ where: { id: user.staffId, isActive: true }, select: { name: true } });
    return staff?.name || "Staff";
  }
  const owner = await tx.user.findUnique({ where: { id: user.userId }, select: { name: true } });
  return owner?.name || "Owner";
}

async function summarizeSession(tx, session) {
  const [sales, debtPayments, quotationPayments, quotationRefunds, saleRefunds, saleRefundRecoveries, expenses, stockReceipts, receiptPaymentCorrections, supplierPayments, supplierRefunds, foodPreparation, farmProduction, cropInputs] = await Promise.all([
    tx.sale.aggregate({ where: cashSaleWhere(session.id), _sum: { totalAmount: true }, _count: { id: true } }),
    tx.debtPayment.aggregate({ where: { cashSessionId: session.id, paymentMethod: "CASH" }, _sum: { amount: true }, _count: { id: true } }),
    tx.quotationPayment?.aggregate
      ? tx.quotationPayment.aggregate({ where: { cashSessionId: session.id, paymentMethod: "CASH", debtPaymentId: null, kind: "PAYMENT" }, _sum: { amount: true }, _count: { id: true } })
      : Promise.resolve({ _sum: { amount: 0 }, _count: { id: 0 } }),
    tx.quotationPayment?.aggregate
      ? tx.quotationPayment.aggregate({ where: { cashSessionId: session.id, paymentMethod: "CASH", debtPaymentId: null, kind: "REFUND" }, _sum: { amount: true }, _count: { id: true } })
      : Promise.resolve({ _sum: { amount: 0 }, _count: { id: 0 } }),
    tx.saleReturn?.aggregate
      ? tx.saleReturn.aggregate({ where: { cashSessionId: session.id, refundMethod: "CASH" }, _sum: { refundAmount: true }, _count: { id: true } })
      : Promise.resolve({ _sum: { refundAmount: 0 }, _count: { id: 0 } }),
    tx.saleReturnReversal?.aggregate
      ? tx.saleReturnReversal.aggregate({ where: { cashSessionId: session.id, recoveryMethod: "CASH" }, _sum: { refundRecoveredAmount: true }, _count: { id: true } })
      : Promise.resolve({ _sum: { refundRecoveredAmount: 0 }, _count: { id: 0 } }),
    sessionExpenseAggregate(tx, session),
    tx.stockReceipt?.aggregate
      ? tx.stockReceipt.aggregate({ where: { cashSessionId: session.id, paymentMethod: "CASH" }, _sum: { paidAtReceipt: true }, _count: { id: true } })
      : Promise.resolve({ _sum: { totalLandedCost: 0 }, _count: { id: 0 } }),
    tx.stockReceiptPaymentCorrection?.aggregate
      ? tx.stockReceiptPaymentCorrection.aggregate({ where: { cashSessionId: session.id }, _sum: { cashOutAdjustment: true }, _count: { id: true } })
      : Promise.resolve({ _sum: { cashOutAdjustment: 0 }, _count: { id: 0 } }),
    tx.supplierPayment?.aggregate
      ? tx.supplierPayment.aggregate({ where: { cashSessionId: session.id, paymentMethod: "CASH", kind: "PAYMENT" }, _sum: { amount: true }, _count: { id: true } })
      : Promise.resolve({ _sum: { amount: 0 }, _count: { id: 0 } }),
    tx.supplierPayment?.aggregate
      ? tx.supplierPayment.aggregate({ where: { cashSessionId: session.id, paymentMethod: "CASH", kind: "REFUND" }, _sum: { amount: true }, _count: { id: true } })
      : Promise.resolve({ _sum: { amount: 0 }, _count: { id: 0 } }),
    tx.foodPreparationBatch?.aggregate
      ? tx.foodPreparationBatch.aggregate({ where: { cashSessionId: session.id, paymentMethod: "CASH" }, _sum: { additionalCost: true }, _count: { id: true } })
      : Promise.resolve({ _sum: { additionalCost: 0 }, _count: { id: 0 } }),
    tx.farmProductionBatch?.aggregate
      ? tx.farmProductionBatch.aggregate({ where: { cashSessionId: session.id, paymentMethod: "CASH" }, _sum: { additionalCost: true }, _count: { id: true } })
      : Promise.resolve({ _sum: { additionalCost: 0 }, _count: { id: 0 } }),
    tx.cropInputUsage?.aggregate
      ? tx.cropInputUsage.aggregate({ where: { cashSessionId: session.id, paymentMethod: "CASH" }, _sum: { totalCost: true }, _count: { id: true } })
      : Promise.resolve({ _sum: { totalCost: 0 }, _count: { id: 0 } }),
  ]);
  const cashSales = sales._sum.totalAmount || 0;
  const debtCollections = debtPayments._sum.amount || 0;
  const quotationCash = (quotationPayments._sum.amount || 0) - (quotationRefunds._sum.amount || 0);
  const quotationPaymentCount = (quotationPayments._count.id || 0) + (quotationRefunds._count.id || 0);
  const cashRefunds = saleRefunds._sum.refundAmount || 0;
  const cashRefundRecoveries = saleRefundRecoveries._sum.refundRecoveredAmount || 0;
  const cashExpenses = expenses._sum.amount || 0;
  const inventoryCashOut = stockReceipts._sum.paidAtReceipt || 0;
  const receiptPaymentCorrectionCashOut = receiptPaymentCorrections._sum.cashOutAdjustment || 0;
  const supplierCashOut = supplierPayments._sum.amount || 0;
  const supplierRefundsReceived = Math.abs(Math.min(0, supplierRefunds._sum.amount || 0));
  const cookingCashOut = foodPreparation._sum.additionalCost || 0;
  const farmCashOut = farmProduction._sum.additionalCost || 0;
  const cropCashOut = cropInputs._sum.totalCost || 0;
  return {
    cashSales,
    debtCollections,
    quotationCash,
    cashRefunds,
    cashRefundCount: saleRefunds._count.id,
    cashRefundRecoveries,
    cashRefundRecoveryCount: saleRefundRecoveries._count.id,
    cashExpenses,
    inventoryCashOut,
    receiptPaymentCorrectionCashOut,
    supplierCashOut,
    supplierRefundsReceived,
    supplierRefundCount: supplierRefunds._count.id,
    cookingCashOut,
    farmCashOut,
    cropCashOut,
    saleCount: sales._count.id,
    debtPaymentCount: debtPayments._count.id,
    quotationPaymentCount,
    expenseCount: expenses._count.id,
    stockReceiptCount: stockReceipts._count.id,
    receiptPaymentCorrectionCount: receiptPaymentCorrections._count.id,
    cookingCostCount: foodPreparation._count.id,
    farmProductionCostCount: farmProduction._count.id,
    cropInputCostCount: cropInputs._count.id,
    expectedCash: session.openingCash + cashSales + debtCollections + quotationCash + cashRefundRecoveries - cashRefunds - cashExpenses - inventoryCashOut - receiptPaymentCorrectionCashOut - supplierCashOut + supplierRefundsReceived - cookingCashOut - farmCashOut - cropCashOut - (session.cashTransferredOut || 0),
    cashTransferredOut: session.cashTransferredOut || 0,
    cashTransferDestination: session.cashTransferDestination || null,
  };
}

async function decorateSessions(tx, sessions) {
  if (!sessions.length) return [];
  const sessionIds = sessions.map((session) => session.id);

  // The daily-close history used to run five aggregates for every session.
  // Group the same facts once per table, then attach them to the sessions.
  const [sales, debtPayments, quotationPayments, saleRefunds, saleRefundRecoveries, expenses, stockReceipts, receiptPaymentCorrections, supplierPayments, supplierRefunds, foodPreparation, farmProduction, cropInputs] = await Promise.all([
    tx.sale.groupBy({ by: ["cashSessionId"], where: cashSaleWhere({ in: sessionIds }), _sum: { totalAmount: true }, _count: { id: true } }),
    tx.debtPayment.groupBy({ by: ["cashSessionId"], where: { cashSessionId: { in: sessionIds }, paymentMethod: "CASH" }, _sum: { amount: true }, _count: { id: true } }),
    tx.quotationPayment.groupBy({ by: ["cashSessionId", "kind"], where: { cashSessionId: { in: sessionIds }, paymentMethod: "CASH", debtPaymentId: null, kind: { in: ["PAYMENT", "REFUND"] } }, _sum: { amount: true }, _count: { id: true } }),
    tx.saleReturn?.groupBy
      ? tx.saleReturn.groupBy({ by: ["cashSessionId"], where: { cashSessionId: { in: sessionIds }, refundMethod: "CASH" }, _sum: { refundAmount: true }, _count: { id: true } })
      : Promise.resolve([]),
    tx.saleReturnReversal?.groupBy
      ? tx.saleReturnReversal.groupBy({ by: ["cashSessionId"], where: { cashSessionId: { in: sessionIds }, recoveryMethod: "CASH" }, _sum: { refundRecoveredAmount: true }, _count: { id: true } })
      : Promise.resolve([]),
    sessionExpenseGroups(tx, sessions),
    tx.stockReceipt?.groupBy
      ? tx.stockReceipt.groupBy({ by: ["cashSessionId"], where: { cashSessionId: { in: sessionIds }, paymentMethod: "CASH" }, _sum: { paidAtReceipt: true }, _count: { id: true } })
      : Promise.resolve([]),
    tx.stockReceiptPaymentCorrection?.groupBy
      ? tx.stockReceiptPaymentCorrection.groupBy({ by: ["cashSessionId"], where: { cashSessionId: { in: sessionIds } }, _sum: { cashOutAdjustment: true }, _count: { id: true } })
      : Promise.resolve([]),
    tx.supplierPayment?.groupBy
      ? tx.supplierPayment.groupBy({ by: ["cashSessionId"], where: { cashSessionId: { in: sessionIds }, paymentMethod: "CASH", kind: "PAYMENT" }, _sum: { amount: true }, _count: { id: true } })
      : Promise.resolve([]),
    tx.supplierPayment?.groupBy
      ? tx.supplierPayment.groupBy({ by: ["cashSessionId"], where: { cashSessionId: { in: sessionIds }, paymentMethod: "CASH", kind: "REFUND" }, _sum: { amount: true }, _count: { id: true } })
      : Promise.resolve([]),
    tx.foodPreparationBatch?.groupBy
      ? tx.foodPreparationBatch.groupBy({ by: ["cashSessionId"], where: { cashSessionId: { in: sessionIds }, paymentMethod: "CASH" }, _sum: { additionalCost: true }, _count: { id: true } })
      : Promise.resolve([]),
    tx.farmProductionBatch?.groupBy
      ? tx.farmProductionBatch.groupBy({ by: ["cashSessionId"], where: { cashSessionId: { in: sessionIds }, paymentMethod: "CASH" }, _sum: { additionalCost: true }, _count: { id: true } })
      : Promise.resolve([]),
    tx.cropInputUsage?.groupBy
      ? tx.cropInputUsage.groupBy({ by: ["cashSessionId"], where: { cashSessionId: { in: sessionIds }, paymentMethod: "CASH" }, _sum: { totalCost: true }, _count: { id: true } })
      : Promise.resolve([]),
  ]);
  const bySession = new Map(sessionIds.map((id) => [id, { cashSales: 0, debtCollections: 0, quotationCash: 0, cashRefunds: 0, cashRefundCount: 0, cashRefundRecoveries: 0, cashRefundRecoveryCount: 0, cashExpenses: 0, inventoryCashOut: 0, receiptPaymentCorrectionCashOut: 0, receiptPaymentCorrectionCount: 0, supplierCashOut: 0, supplierRefundsReceived: 0, supplierRefundCount: 0, cookingCashOut: 0, farmCashOut: 0, cropCashOut: 0, saleCount: 0, debtPaymentCount: 0, quotationPaymentCount: 0, expenseCount: 0, stockReceiptCount: 0, supplierPaymentCount: 0, cookingCostCount: 0, farmProductionCostCount: 0, cropInputCostCount: 0 }]));
  for (const row of sales) {
    const summary = bySession.get(row.cashSessionId);
    if (summary) { summary.cashSales = row._sum.totalAmount || 0; summary.saleCount = row._count.id; }
  }
  for (const row of debtPayments) {
    const summary = bySession.get(row.cashSessionId);
    if (summary) { summary.debtCollections = row._sum.amount || 0; summary.debtPaymentCount = row._count.id; }
  }
  for (const row of quotationPayments) {
    const summary = bySession.get(row.cashSessionId);
    if (summary) {
      summary.quotationCash += (row.kind === "REFUND" ? -1 : 1) * (row._sum.amount || 0);
      summary.quotationPaymentCount += row._count.id;
    }
  }
  for (const row of saleRefunds) {
    const summary = bySession.get(row.cashSessionId);
    if (summary) { summary.cashRefunds = row._sum.refundAmount || 0; summary.cashRefundCount = row._count.id; }
  }
  for (const row of saleRefundRecoveries) {
    const summary = bySession.get(row.cashSessionId);
    if (summary) { summary.cashRefundRecoveries = row._sum.refundRecoveredAmount || 0; summary.cashRefundRecoveryCount = row._count.id; }
  }
  for (const row of expenses) {
    const summary = bySession.get(row.cashSessionId);
    if (summary) {
      summary.cashExpenses = row.amount !== undefined ? Number(row.amount) : (row._sum.amount || 0);
      summary.expenseCount = row.count !== undefined ? Number(row.count) : row._count.id;
    }
  }
  for (const row of stockReceipts) {
    const summary = bySession.get(row.cashSessionId);
    if (summary) { summary.inventoryCashOut = row._sum.paidAtReceipt || 0; summary.stockReceiptCount = row._count.id; }
  }
  for (const row of receiptPaymentCorrections) {
    const summary = bySession.get(row.cashSessionId);
    if (summary) { summary.receiptPaymentCorrectionCashOut = row._sum.cashOutAdjustment || 0; summary.receiptPaymentCorrectionCount = row._count.id; }
  }
  for (const row of supplierPayments) {
    const summary = bySession.get(row.cashSessionId);
    if (summary) { summary.supplierCashOut = row._sum.amount || 0; summary.supplierPaymentCount = row._count.id; }
  }
  for (const row of supplierRefunds) {
    const summary = bySession.get(row.cashSessionId);
    if (summary) { summary.supplierRefundsReceived = Math.abs(Math.min(0, row._sum.amount || 0)); summary.supplierRefundCount = row._count.id; }
  }
  for (const row of foodPreparation) {
    const summary = bySession.get(row.cashSessionId);
    if (summary) { summary.cookingCashOut = row._sum.additionalCost || 0; summary.cookingCostCount = row._count.id; }
  }
  for (const row of farmProduction) {
    const summary = bySession.get(row.cashSessionId);
    if (summary) { summary.farmCashOut = row._sum.additionalCost || 0; summary.farmProductionCostCount = row._count.id; }
  }
  for (const row of cropInputs) {
    const summary = bySession.get(row.cashSessionId);
    if (summary) { summary.cropCashOut = row._sum.totalCost || 0; summary.cropInputCostCount = row._count.id; }
  }
  return sessions.map((session) => {
    const summary = bySession.get(session.id);
    return { ...session, summary: { ...summary, expectedCash: session.openingCash + summary.cashSales + summary.debtCollections + summary.quotationCash + summary.cashRefundRecoveries - summary.cashRefunds - summary.cashExpenses - summary.inventoryCashOut - summary.receiptPaymentCorrectionCashOut - summary.supplierCashOut + summary.supplierRefundsReceived - summary.cookingCashOut - summary.farmCashOut - summary.cropCashOut - (session.cashTransferredOut || 0), cashTransferredOut: session.cashTransferredOut || 0, cashTransferDestination: session.cashTransferDestination || null } };
  });
}

const collections = asyncHandler(async (req, res) => {
  const { dailyCollections } = require("../services/dailyCollections.service");
  res.set("Cache-Control", "private, no-store");
  res.json(await dailyCollections(prisma, await getShopIdForUser(req.user), req.query.day));
});

const current = asyncHandler(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const actorId = cashSessionActorId(req.user);
  const session = await findOpenCashSession(prisma, shopId, req.user);
  const todayStart = startOfTanzaniaDay();
  const todayEnd = new Date(todayStart.getTime() + 24 * 60 * 60 * 1000);
  const where = canManageAllSessions(req)
    ? { shopId, OR: [{ openedAt: { gte: todayStart, lt: todayEnd } }, { closedAt: { gte: todayStart, lt: todayEnd } }, { status: "OPEN" }] }
    : { shopId, openedById: actorId, OR: [{ openedAt: { gte: todayStart, lt: todayEnd } }, { closedAt: { gte: todayStart, lt: todayEnd } }, { status: "OPEN" }] };
  const sessions = await prisma.cashSession.findMany({ where, orderBy: { openedAt: "desc" }, take: 30 });
  const decoratedSessions = await decorateSessions(prisma, sessions);
  res.json({
    session: session ? publicCashSession(decoratedSessions.find((item) => item.id === session.id) || { ...session, summary: await summarizeSession(prisma, session) }) : null,
    sessions: decoratedSessions.map(publicCashSession),
    canViewCollections: canManageAllSessions(req) && (!req.user.staffId || Boolean(req.user.permissions?.canViewReports)),
    canManageAllSessions: canManageAllSessions(req),
    canOpenOwnSession: canOpenOwnSession(req),
  });
});

const history = asyncHandler(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const page = paginationValue(req.query.page, 1, 100000);
  const limit = paginationValue(req.query.limit, 10, 50);
  const status = String(req.query.status || "CLOSED").toUpperCase();
  const from = dateBoundary(req.query.from);
  const to = dateBoundary(req.query.to, true);
  const search = String(req.query.search || "").trim();
  if (!new Set(["ALL", "OPEN", "CLOSED"]).has(status)) return res.status(400).json({ error: "Status must be ALL, OPEN, or CLOSED" });
  if (from === undefined || to === undefined) return res.status(400).json({ error: "Dates must use YYYY-MM-DD" });
  if (from && to && from >= to) return res.status(400).json({ error: "The start date must be before the end date" });

  const where = { shopId };
  if (!canManageAllSessions(req)) where.openedById = cashSessionActorId(req.user);
  if (status !== "ALL") where.status = status;
  if (search) where.openedByName = { contains: search, mode: "insensitive" };
  const dateField = status === "CLOSED" ? "closedAt" : "openedAt";
  if (from || to) where[dateField] = { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) };

  const [sessions, total] = await Promise.all([
    prisma.cashSession.findMany({ where, orderBy: [{ openedAt: "desc" }], skip: (page - 1) * limit, take: limit }),
    prisma.cashSession.count({ where }),
  ]);
  res.json({
    sessions: (await decorateSessions(prisma, sessions)).map(publicCashSession),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    canManageAllSessions: canManageAllSessions(req),
  });
});

const get = asyncHandler(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const where = { id: req.params.id, shopId };
  if (!canManageAllSessions(req)) where.openedById = cashSessionActorId(req.user);
  const session = await prisma.cashSession.findFirst({ where });
  if (!session) return res.status(404).json({ error: "Cash session not found" });
  res.json({ session: publicCashSession((await decorateSessions(prisma, [session]))[0]) });
});

const open = asyncHandler(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const openRequestId = req.body.clientRequestId;
  const openingCash = Number(req.body.openingCash || 0);
  const note = String(req.body.note || "").trim() || null;
  if (!Number.isInteger(openingCash) || openingCash < 0) {
    return res.status(400).json({ error: "Opening cash must be a whole TZS amount of 0 or more" });
  }
  if (openRequestId !== undefined && (typeof openRequestId !== "string" || !UUID_PATTERN.test(openRequestId))) {
    return res.status(400).json({ error: "Invalid cash-session retry key" });
  }

  const openedById = cashSessionActorId(req.user);
  const openRequestHash = openRequestId
    ? crypto.createHash("sha256").update(JSON.stringify({ openingCash, note })).digest("hex")
    : null;
  const transactionStartedAt = performance.now();
  let result;
  try {
    result = await prisma.$transaction(async (tx) => {
      let phaseStartedAt = performance.now();
      await tx.$queryRawUnsafe('SELECT "id" FROM "shops" WHERE "id" = $1 FOR UPDATE', shopId);
      recordElapsedPhase(req, "shop_lock", phaseStartedAt);

      if (openRequestId) {
        phaseStartedAt = performance.now();
        const replay = await tx.cashSession.findFirst({ where: { shopId, openedById, openRequestId } });
        recordElapsedPhase(req, "idempotency_lookup", phaseStartedAt);
        if (replay) {
          if (replay.openRequestHash !== openRequestHash) {
            throw Object.assign(new Error("This retry key was already used with different shift details."), { status: 409 });
          }
          if (replay.status !== "OPEN") {
            throw Object.assign(new Error("This shift request was already completed. Refresh the page before opening another shift."), { status: 409 });
          }
          return { session: replay, replayed: true };
        }
      }

      phaseStartedAt = performance.now();
      const existing = await findOpenCashSession(tx, shopId, req.user);
      recordElapsedPhase(req, "open_session_lookup", phaseStartedAt);
      if (existing) throw Object.assign(new Error("You already have an open cash session. Close it before opening another."), { status: 409 });

      phaseStartedAt = performance.now();
      const name = await actorName(tx, req.user);
      recordElapsedPhase(req, "actor_lookup", phaseStartedAt);

      phaseStartedAt = performance.now();
      const session = await tx.cashSession.create({
        data: {
          shopId,
          openingCash,
          note,
          openedById,
          openedByName: name,
          ...(openRequestId ? { openRequestId, openRequestHash } : {}),
        },
      });
      recordElapsedPhase(req, "session_create", phaseStartedAt);
      return { session, replayed: false };
    });
  } finally {
    recordElapsedPhase(req, "transaction", transactionStartedAt);
  }

  if (!result.replayed) {
    req.audit = { action: "cash_session.open", resourceType: "cash_session", resourceId: result.session.id, metadata: { openingCash } };
  }
  const summaryStartedAt = performance.now();
  const summary = await summarizeSession(prisma, result.session);
  recordElapsedPhase(req, "summary", summaryStartedAt);
  res.status(result.replayed ? 200 : 201).json({ session: publicCashSession({ ...result.session, summary }) });
});

const close = asyncHandler(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const countedCash = Number(req.body.countedCash);
  const cashTransferredOut = Number(req.body.cashTransferredOut || 0);
  const cashTransferDestination = String(req.body.cashTransferDestination || "").toUpperCase() || null;
  const note = String(req.body.note || "").trim() || null;
  if (!Number.isInteger(countedCash) || countedCash < 0) {
    return res.status(400).json({ error: "Cash counted must be a whole TZS amount of 0 or more" });
  }
  if (!Number.isInteger(cashTransferredOut) || cashTransferredOut < 0 || cashTransferredOut > 2_147_483_647) return res.status(400).json({ error: "Cash transferred must be a valid whole TZS amount" });
  const destinations = new Set(["SAFE", "BANK", "MOBILE_MONEY", "OWNER_WITHDRAWAL"]);
  if ((cashTransferredOut > 0 && !destinations.has(cashTransferDestination)) || (cashTransferredOut === 0 && cashTransferDestination)) return res.status(400).json({ error: "Choose where the cash was moved, or leave the transfer amount at 0" });
  if (cashTransferredOut > 0 && req.user.staffId) return res.status(403).json({ error: "Only the business owner can record a drawer cash transfer" });

  const { updated, summary } = await prisma.$transaction(async (tx) => {
    await tx.$queryRawUnsafe('SELECT "id" FROM "cash_sessions" WHERE "id" = $1 AND "shopId" = $2 FOR UPDATE', req.params.id, shopId);
    const session = await tx.cashSession.findFirst({ where: { id: req.params.id, shopId } });
    if (!session) throw Object.assign(new Error("Cash session not found"), { status: 404 });
    if (session.status !== "OPEN") throw Object.assign(new Error("This cash session is already closed"), { status: 409 });
    if (!canManageAllSessions(req) && session.openedById !== cashSessionActorId(req.user)) {
      throw Object.assign(new Error("You can close only your own cash session"), { status: 403 });
    }

    const summary = await summarizeSession(tx, session);
    if (cashTransferredOut > 0 && cashTransferredOut > summary.expectedCash) throw Object.assign(new Error("Cash transferred cannot exceed the drawer's expected cash"), { status: 409 });
    summary.expectedCash -= cashTransferredOut;
    summary.cashTransferredOut = cashTransferredOut;
    summary.cashTransferDestination = cashTransferDestination;
    const closedAt = new Date();
    const updated = await tx.cashSession.update({
      where: { id: session.id },
      data: { status: "CLOSED", expectedCash: summary.expectedCash, countedCash, variance: countedCash - summary.expectedCash, cashTransferredOut, cashTransferDestination, note: note || session.note, closedAt },
    });
    if (cashTransferredOut > 0 && cashTransferDestination !== "SAFE") await recordAutomaticCashEvent(tx, { shopId, sourceType: "SHIFT_CASH_TRANSFER", sourceId: session.id, amount: -cashTransferredOut, occurredAt: closedAt });
    return { updated, summary };
  });
  req.audit = { action: "cash_session.close", resourceType: "cash_session", resourceId: updated.id, metadata: { expectedCash: summary.expectedCash, countedCash, variance: updated.variance, cashTransferredOut, cashTransferDestination } };
  res.json({ session: publicCashSession({ ...updated, summary }) });
});

module.exports = { collections, current, history, get, open, close, summarizeSession, cashSaleWhere };
