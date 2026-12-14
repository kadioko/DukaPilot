const test = require("node:test");
const assert = require("node:assert/strict");
const { summarize } = require("../src/services/paymentSweep.service");
const { dayRange } = require("../src/services/dailyCollections.service");

test("payment check summaries do not expose transaction IDs or hide reviews", () => {
  const results = ["TREASURY_REVIEW", "CONFIRMED", "PENDING", "UNKNOWN", "TREASURY_COMPLETED", "REVERSED"]
    .map(status => ({ status, id: "private" }));
  assert.deepEqual(summarize([{ results }], 1), { outcome: "REVIEW", checked: 6, pending: 1, review: 3 });
  assert.equal(summarize([{ results: [{ status: "PENDING" }] }]).outcome, "PENDING");
  assert.equal(summarize([{ results: [{ status: "COMPLETED" }] }]).outcome, "CLEAN");
});

test("collections use Tanzania midnight and reject invalid or future dates", () => {
  const range = dayRange("2026-01-01");
  assert.equal(range.from.toISOString(), "2025-12-31T21:00:00.000Z");
  assert.equal(range.to.toISOString(), "2026-01-01T21:00:00.000Z");
  for (const date of ["2026-02-30", "2026-01-1", "2100-01-01", ""]) assert.throws(() => dayRange(date), { status: 400 });
});
