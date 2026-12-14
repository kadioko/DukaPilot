const { Client } = require("pg");
const prisma = require("../lib/prisma");
const wallet = require("./merchantWallet.service");
const checkout = require("../controllers/subscriptionCheckout.controller");

const INTERVAL_MS = 5 * 60_000;
const finished = new Set(["CONFIRMED", "COMPLETED", "TREASURY_COMPLETED", "REVERSED", "FAILED", "CANCELLED"]);

function summarize(groups, unmatched = 0) {
  let review = unmatched;
  let pending = 0;
  let checked = 0;
  for (const group of groups) {
    for (const { status } of group.results) {
      checked++;
      if (status === "PENDING" || status === "TREASURY_PENDING") pending++;
      else if (!finished.has(status)) review++;
    }
  }
  return { outcome: review ? "REVIEW" : pending ? "PENDING" : "CLEAN", checked, review, pending };
}

async function reconcile() {
  const held = await prisma.merchantWalletTransaction.count({
    where: { ...wallet.treasuryOutstanding, failureCode: { equals: "insufficient_balance", mode: "insensitive" } },
  });
  const merchant = await wallet.reconcilePending(100, { excludeHeld: true });
  const subscriptions = await checkout.reconcilePendingCheckouts(100);
  // Missing references require an operator, never initiate a fresh debit from a timer.
  const unmatchedWallet = await prisma.merchantWalletTransaction.count({
    where: { kind: { in: ["DEPOSIT", "WITHDRAWAL"] }, providerId: null, status: { in: ["PENDING", "REVIEW"] } },
  });
  const unmatchedCheckout = await prisma.subscriptionCheckout.count({
    where: { providerId: null, status: { in: ["PENDING", "REVIEW"] } },
  });
  const summary = summarize([merchant, subscriptions], unmatchedCheckout + unmatchedWallet + held);
  if (summary.outcome === "CLEAN" && (merchant.checked === 100 || subscriptions.checked === 100)) {
    // A full batch can leave more work for the next pass.
    summary.outcome = "PENDING";
  }
  return summary;
}

// A session-scoped lock spans provider requests without holding a database
// transaction open. Disconnecting releases it, including after a worker crash.
async function runSweep(source, execute = reconcile) {
  const lock = new Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 8000, keepAlive: true });
  let disconnected = false;
  lock.on("error", () => { disconnected = true; });
  await lock.connect();
  try {
    const { rows } = await lock.query("SELECT pg_try_advisory_lock(10427, 1) AS acquired");
    if (!rows[0].acquired) return { busy: true };
    const run = await prisma.paymentSweep.create({ data: { source } });
    try {
      const result = await execute();
      if (disconnected) throw new Error("Payment sweep connection closed");
      await prisma.paymentSweep.update({ where: { id: run.id }, data: { ...result, finishedAt: new Date() } });
      return result;
    } catch (error) {
      await prisma.paymentSweep.update({ where: { id: run.id }, data: { outcome: "ERROR", finishedAt: new Date() } });
      throw error;
    }
  } finally {
    await lock.end();
  }
}

async function sweepHealth(now = Date.now()) {
  const recent = await prisma.paymentSweep.findMany({
    orderBy: { startedAt: "desc" }, take: 6,
    select: { source: true, startedAt: true, finishedAt: true, outcome: true, checked: true, review: true, pending: true },
  });
  const last = await prisma.paymentSweep.findFirst({
    where: { source: { not: "admin" }, outcome: { in: ["CLEAN", "PENDING", "REVIEW"] } },
    orderBy: { startedAt: "desc" }, select: { finishedAt: true },
  });
  const lastCompletedAt = last?.finishedAt ?? null;
  return { recent, lastCompletedAt, stale: !lastCompletedAt || now - lastCompletedAt.getTime() > 3 * INTERVAL_MS };
}

module.exports = { INTERVAL_MS, summarize, runSweep, sweepHealth };
