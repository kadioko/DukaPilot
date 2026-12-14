const { setTimeout: wait } = require("node:timers/promises");
const Sentry = require("../src/lib/sentry");
const prisma = require("../src/lib/prisma");
const { INTERVAL_MS, runSweep } = require("../src/services/paymentSweep.service");

async function main() {
  if (process.env.PAYMENT_WORKER_ENABLED !== "true" || !process.env.DATABASE_URL) {
    throw new Error("Payment worker is not configured");
  }
  const stop = new AbortController();
  for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => stop.abort());
  let previousAlert;
  while (!stop.signal.aborted) {
    const start = Date.now();
    try {
      const result = await runSweep("worker");
      const log = result.outcome === "REVIEW" ? console.error : console.log;
      log("Payment reconciliation", result);
      if (result.outcome === "REVIEW" && previousAlert !== "REVIEW") {
        Sentry.captureMessage("Payment reconciliation needs operator review", "warning");
      }
      if (!result.busy) previousAlert = result.outcome;
    } catch {
      console.error("Payment sweep failed. Check admin wallet health.");
      if (previousAlert !== "ERROR") Sentry.captureMessage("Payment reconciliation worker failed", "error");
      previousAlert = "ERROR";
    }
    await wait(Math.max(1000, INTERVAL_MS - (Date.now() - start)), undefined, { signal: stop.signal })
      .catch((error) => { if (error.name !== "AbortError") throw error; });
  }
}

main().catch(() => {
  console.error("Payment worker stopped. Check configuration and database access.");
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
