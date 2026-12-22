const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const test = require("node:test");
const { diagnosticRoute, recordRequestPhase, requestDiagnostics } = require("../src/middleware/requestDiagnostics");

function makeResponse() {
  const response = new EventEmitter();
  response.statusCode = 200;
  response.writableFinished = false;
  response.headers = {};
  response.setHeader = (name, value) => { response.headers[name] = value; };
  return response;
}

test("request diagnostics correlate allowed API requests and log only safe timing fields", () => {
  const requestId = "6a96c140-3837-4c4d-9e92-22858be82789";
  const req = { method: "POST", path: "/api/products", originalUrl: "/api/products?secret=query-value", headers: { "x-request-id": requestId } };
  const res = makeResponse();
  const originalInfo = console.info;
  const entries = [];
  console.info = (line) => entries.push(JSON.parse(line));
  try {
    requestDiagnostics(req, res, () => {});
    recordRequestPhase(req, "product.insert", 12.6);
    recordRequestPhase(req, "secret=not-a-valid-phase", 5);
    assert.equal(req.requestId, requestId);
    assert.equal(res.headers["X-Request-ID"], requestId);
    assert.equal(diagnosticRoute(req), "/api/products");
    res.writableFinished = true;
    res.emit("finish");
  } finally {
    console.info = originalInfo;
  }

  assert.equal(entries.length, 1);
  assert.deepEqual(entries[0], {
    event: "api_request_timing",
    requestId,
    method: "POST",
    path: "/api/products",
    status: 200,
    durationMs: entries[0].durationMs,
    outcome: "completed",
    phases: { "product.insert": 13 },
  });
  assert.equal(JSON.stringify(entries).includes("secret=query-value"), false);
});

test("request diagnostics generate a UUID and record client disconnects for monitored routes", () => {
  const req = { method: "GET", path: "/api/auth/me", headers: { "x-request-id": "invalid" } };
  const res = makeResponse();
  const originalInfo = console.info;
  const entries = [];
  console.info = (line) => entries.push(JSON.parse(line));
  try {
    requestDiagnostics(req, res, () => {});
    res.writableFinished = false;
    res.emit("close");
  } finally {
    console.info = originalInfo;
  }

  assert.match(req.requestId, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.equal(res.headers["X-Request-ID"], req.requestId);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].path, "/api/auth/me");
  assert.equal(entries[0].outcome, "client_disconnected");
});

test("request diagnostics omit bodies, IDs, queries, and unrelated routes", () => {
  assert.equal(diagnosticRoute({ method: "GET", path: "/api/dashboard", originalUrl: "/api/dashboard?shopId=private" }), "/api/dashboard");
  assert.equal(diagnosticRoute({ method: "GET", path: "/api/products", originalUrl: "/api/products?page=1&secret=private" }), "/api/products");
  assert.equal(diagnosticRoute({ method: "GET", path: "/api/products/summary", originalUrl: "/api/products/summary" }), "/api/products/summary");
  assert.equal(diagnosticRoute({ method: "GET", path: "/api/expenses", originalUrl: "/api/expenses?period=week" }), "/api/expenses");
  assert.equal(diagnosticRoute({ method: "GET", path: "/api/services", originalUrl: "/api/services?page=1&search=private" }), "/api/services");
  assert.equal(diagnosticRoute({ method: "PATCH", path: "/api/settings/profile", originalUrl: "/api/settings/profile" }), "/api/settings/profile");
  assert.equal(diagnosticRoute({ method: "POST", path: "/api/cash-sessions/open", originalUrl: "/api/cash-sessions/open" }), "/api/cash-sessions/open");
  assert.equal(diagnosticRoute({ method: "POST", path: "/api/products/abc", originalUrl: "/api/products/abc" }), null);
});

test("slow-read diagnostics omit healthy fast requests but retain failed request timing", () => {
  const originalInfo = console.info;
  const entries = [];
  console.info = (line) => entries.push(JSON.parse(line));
  try {
    const fastReq = { method: "GET", path: "/api/expenses", originalUrl: "/api/expenses?period=week", headers: {} };
    const fastRes = makeResponse();
    requestDiagnostics(fastReq, fastRes, () => {});
    fastRes.writableFinished = true;
    fastRes.emit("finish");
    assert.equal(entries.length, 0);

    const failedReq = { method: "GET", path: "/api/services", originalUrl: "/api/services?page=1&search=private", headers: {} };
    const failedRes = makeResponse();
    requestDiagnostics(failedReq, failedRes, () => {});
    failedRes.statusCode = 503;
    failedRes.writableFinished = true;
    failedRes.emit("finish");
  } finally {
    console.info = originalInfo;
  }

  assert.equal(entries.length, 1);
  assert.equal(entries[0].path, "/api/services");
  assert.equal(entries[0].status, 503);
  assert.equal(JSON.stringify(entries).includes("period=week"), false);
});

test("login, adjustment, history and withdrawal diagnostics only log safe timing for abnormal requests", () => {
  const entries = [];
  const originalInfo = console.info;
  console.info = (line) => entries.push(JSON.parse(line));
  const routes = [
    ["POST", "/api/auth/login"], ["POST", "/api/stock/adjust"], ["GET", "/api/sales"],
    ["POST", "/api/wallet/withdrawals/quote"], ["POST", "/api/wallet/withdrawals"],
  ];
  try {
    for (const [method, path] of routes) {
      for (const status of [200, 401, 502]) {
        const req = {
          method, originalUrl: path + "?private=value", headers: { authorization: "private-header" },
          body: { pin: "private-pin", phone: "private-phone", requestKey: "private-key" },
        };
        const res = makeResponse();
        requestDiagnostics(req, res, () => {});
        res.statusCode = status;
        res.writableFinished = true;
        res.emit("finish");
      }
    }
  } finally {
    console.info = originalInfo;
  }
  assert.deepEqual(entries.map(entry => [entry.method, entry.path]), routes);
  assert.ok(entries.every(entry => entry.status === 502));
  assert.equal(JSON.stringify(entries).includes("private"), false);
});

test("product edit outcomes can be correlated without logging the product ID", () => {
  const req = { method: "PATCH", path: "/api/products/private-product-id", headers: {} };
  const res = makeResponse();
  const originalInfo = console.info;
  const entries = [];
  console.info = (line) => entries.push(JSON.parse(line));
  try {
    requestDiagnostics(req, res, () => {});
    res.writableFinished = true;
    res.emit("finish");
  } finally {
    console.info = originalInfo;
  }
  assert.equal(entries.length, 1);
  assert.equal(entries[0].path, "/api/products/:id");
  assert.equal(entries[0].requestId, res.headers["X-Request-ID"]);
  assert.equal(JSON.stringify(entries).includes("private-product-id"), false);
  for (const path of ["/api/settings", "/api/barcodes/settings", "/api/debts/customers"]) {
    assert.equal(diagnosticRoute({ method: "GET", path }), path);
  }
});
