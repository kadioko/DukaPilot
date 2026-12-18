#!/usr/bin/env node
const { performance } = require("node:perf_hooks");
const assert = require("node:assert/strict");

const origin = new URL(process.env.LOAD_DRILL_ORIGIN || "http://127.0.0.1:4000");
const production = origin.origin === "https://www.dukapilot.com";
const local = origin.protocol === "http:" && ["127.0.0.1", "localhost"].includes(origin.hostname);
assert(production || local, "Use DukaPilot production or a loopback test server.");
assert(!origin.username && !origin.password, "The origin must not include credentials.");
const checks = [
  { path: "/health", productionPath: "/_api/health", status: 200, verify: data => data.status === "ok" },
  { path: "/api/public/products", productionPath: "/_api/public/products", status: 200, verify: data => Array.isArray(data.products) },
  { path: "/api/journal/reconciliation", productionPath: "/_api/journal/reconciliation", status: 401, verify: data => typeof data.error === "string" },
];
const requestCount = production ? 30 : 300;
const workers = production ? 3 : 12;

async function main() {
  let next = 0;
  let firstFailure;
  const measurements = checks.map(() => []);
  const start = performance.now();
  async function worker() {
    while (!firstFailure && next < requestCount) {
      const i = next++ % checks.length;
      const check = checks[i];
      const began = performance.now();
      try {
        const path = production ? check.productionPath : check.path;
        const response = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(12000), redirect: "error" });
        if (response.status !== check.status) throw new Error(path + " returned " + response.status);
        if (!check.verify(await response.json())) throw new Error(path + " returned an unexpected response");
        measurements[i].push(Math.round(performance.now() - began));
      } catch (error) {
        firstFailure ??= error;
      }
    }
  }

  await Promise.all(Array.from({ length: workers }, worker));
  for (const [i, values] of measurements.entries()) {
    if (!values.length) continue;
    values.sort((a, b) => a - b);
    console.log(JSON.stringify({ path: production ? checks[i].productionPath : checks[i].path,
      count: values.length, p95Ms: values[Math.ceil(values.length * 0.95) - 1], maxMs: values.at(-1) }));
  }
  if (firstFailure) throw firstFailure;
  console.log(JSON.stringify({ target: production ? "production" : "loopback", requestCount, workers,
    elapsedMs: Math.round(performance.now() - start), failed: 0 }));
}

main().catch(error => { console.error(error.message); process.exitCode = 1; });
