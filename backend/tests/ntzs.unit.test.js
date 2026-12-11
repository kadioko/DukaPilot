const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const path = require("node:path");
const ntzs = require("../src/lib/ntzs");

const checkout = { id: "checkout-1", shopId: "shop-1", providerId: "provider-1", providerUserId: "payer-1", amount: 15000, plan: "BASIC", status: "PENDING" };
const deposit = { id: "provider-1", userId: "payer-1", amountTzs: 15000, paymentMethod: "mobile_money", status: "completed", collectToTreasury: true };

test("verified completion requires exact ID, integer amount and payment method", () => {
  assert.equal(ntzs.verifyDeposit(checkout, deposit), true);
  assert.equal(ntzs.verifyDeposit(checkout, { ...deposit, status: "minted" }), true);
  for (const patch of [{ id: "other" }, { userId: "other-payer" }, { amountTzs: "15000" }, { amountTzs: 14999 }, { paymentMethod: "card" }, { livemode: false }, { collectToTreasury: false }]) {
    assert.throws(() => ntzs.verifyDeposit(checkout, { ...deposit, ...patch }), /mismatch/);
  }
  for (const status of ["submitted", "pending", "review", "failed", "rejected"]) assert.equal(ntzs.verifyDeposit(checkout, { ...deposit, status }), false);
  assert.equal(ntzs.isDepositTerminalFailureStatus("rejected"), true);
  assert.equal(ntzs.isDepositReviewStatus("review"), true);
});

test("a direct-treasury checkout rejects a deposit assigned to a user wallet", () => {
  const treasuryCheckout = { ...checkout, providerUserId: null };
  const treasuryDeposit = { ...deposit };
  delete treasuryDeposit.userId;
  delete treasuryDeposit.collectToTreasury;
  assert.equal(ntzs.verifyDeposit(treasuryCheckout, treasuryDeposit), true);
  assert.throws(() => ntzs.verifyDeposit(treasuryCheckout, { ...treasuryDeposit, userId: "unexpected-wallet-user" }), /mismatch/);
  assert.throws(() => ntzs.verifyDeposit(treasuryCheckout, { ...treasuryDeposit, collectToTreasury: false }), /mismatch/);
});

test("a merchant-wallet deposit rejects a provider record routed to treasury", () => {
  const transaction = { providerId: deposit.id, amountTzs: deposit.amountTzs };
  const providerUserId = "11111111-1111-4111-8111-111111111111";
  const merchantDeposit = { ...deposit, userId: providerUserId };
  delete merchantDeposit.collectToTreasury;
  assert.equal(ntzs.verifyMerchantDeposit(transaction, merchantDeposit, providerUserId), true);
  assert.throws(
    () => ntzs.verifyMerchantDeposit(transaction, { ...merchantDeposit, collectToTreasury: true }, providerUserId),
    /mismatch/
  );
});

test("webhooks reject bad signatures, stale payloads and changed bodies", () => {
  const raw = Buffer.from('{"type":"deposit.completed"}');
  const timestamp = String(Math.floor(Date.now() / 1000));
  const sign = (time) => crypto.createHmac("sha256", "test-secret").update(`${time}.`).update(raw).digest("hex");
  assert.equal(ntzs.verifySignature(raw, timestamp, sign(timestamp), "test-secret"), true);
  assert.equal(ntzs.verifySignature(Buffer.from("{}"), timestamp, sign(timestamp), "test-secret"), false);
  assert.equal(ntzs.verifySignature(raw, timestamp, "bad", "test-secret"), false);
  assert.equal(ntzs.verifySignature(raw, timestamp, sign(timestamp), ""), false);
  const old = String(Number(timestamp) - 600);
  assert.equal(ntzs.verifySignature(raw, old, sign(old), "test-secret"), false);
});

test("renewal preserves prepaid days and clamps month end", () => {
  assert.equal(ntzs.renewalEnd({ subscriptionEndsAt: new Date("2027-01-31T12:00:00Z") }, new Date("2027-01-01")).toISOString(), "2027-02-28T12:00:00.000Z");
  assert.equal(ntzs.renewalEnd({ subscriptionEndsAt: new Date("2025-01-01") }, new Date("2026-09-06T00:00:00Z")).toISOString(), "2026-10-06T00:00:00.000Z");
});

test("online checkout stays disabled without all launch variables", () => {
  const before = { enabled: process.env.NTZS_ENABLED, key: process.env.NTZS_API_KEY, secret: process.env.NTZS_WEBHOOK_SECRET };
  try {
    process.env.NTZS_ENABLED = "false";
    assert.equal(ntzs.configured(), false);
    process.env.NTZS_ENABLED = "true";
    process.env.NTZS_API_KEY = "ntzs_test_placeholder";
    process.env.NTZS_WEBHOOK_SECRET = "placeholder";
    assert.equal(ntzs.configured(), false);
    process.env.NTZS_API_KEY = "ntzs_live_placeholder";
    process.env.NTZS_WEBHOOK_SECRET = "";
    assert.equal(ntzs.configured(), false);
  } finally {
    for (const [key, value] of Object.entries({ NTZS_ENABLED: before.enabled, NTZS_API_KEY: before.key, NTZS_WEBHOOK_SECRET: before.secret })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test("online configuration tolerates secret-manager whitespace without exposing the key", () => {
  const previous = { enabled: process.env.NTZS_ENABLED, key: process.env.NTZS_API_KEY, secret: process.env.NTZS_WEBHOOK_SECRET };
  process.env.NTZS_ENABLED = "true"; process.env.NTZS_API_KEY = "ntzs_live_example\n"; process.env.NTZS_WEBHOOK_SECRET = "whsec_example\n";
  assert.equal(ntzs.configured(), true);
  process.env.NTZS_ENABLED = previous.enabled; process.env.NTZS_API_KEY = previous.key; process.env.NTZS_WEBHOOK_SECRET = previous.secret;
});

test("reconciliation activates once and never overrides suspension or pending payments", async () => {
  let current = { ...checkout };
  let shop = { id: "shop-1", isActive: true, plan: "BASIC", subscriptionEndsAt: null };
  let payments = 0;
  let updates = 0;
  let provider = { ...deposit };
  const prismaPath = path.resolve(__dirname, "../src/lib/prisma.js");
  const db = {
    $queryRaw: async () => [],
    subscriptionCheckout: {
      findUnique: async () => current,
      findMany: async () => [current],
      update: async ({ data }) => (current = { ...current, ...data }),
    },
    subscriptionPayment: { create: async () => { payments++; } },
    shop: { count: async () => 0, findUnique: async () => shop, update: async ({ data }) => { updates++; shop = { ...shop, ...data }; } },
  };
  db.$transaction = async (fn) => fn(db);
  require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: db };
  const original = ntzs.request;
  ntzs.request = async () => provider;
  try {
    const { reconcile, reconcilePendingCheckouts, ownerOnly, publicCheckout, providerDefinitelyRejectedInitiation } = require("../src/controllers/subscriptionCheckout.controller");
    assert.equal(providerDefinitelyRejectedInitiation({ providerStatus: 400 }), true);
    assert.equal(providerDefinitelyRejectedInitiation({ providerCode: "initiation_failed" }), true);
    assert.equal(providerDefinitelyRejectedInitiation({ providerStatus: 409 }), false);
    assert.equal(providerDefinitelyRejectedInitiation({ providerStatus: 429 }), false);
    assert.equal(providerDefinitelyRejectedInitiation({ providerStatus: 503 }), false);
    provider.status = "pending";
    await reconcile(current);
    assert.equal(payments, 0);
    provider.status = "minted";
    await reconcile(current);
    await reconcile(current);
    assert.equal(payments, 1);
    assert.equal(updates, 1);
    assert.equal(current.status, "CONFIRMED");
    assert.equal(current.activeShopKey, null);
    current = { ...checkout }; shop.isActive = false;
    await reconcile(current);
    assert.equal(current.status, "REVIEW");
    assert.equal(payments, 1);
    current = { ...checkout }; shop.isActive = true; provider.status = "rejected";
    await reconcile(current);
    assert.equal(current.status, "FAILED");
    assert.equal(current.activeShopKey, null);
    assert.equal(payments, 1);
    current = { ...checkout }; provider.status = "completed";
    const sweep = await reconcilePendingCheckouts(10);
    assert.equal(sweep.checked, 1);
    assert.equal(sweep.results[0].status, "CONFIRMED");
    assert.equal(payments, 2);
    assert.equal("phone" in publicCheckout({ ...checkout, phone: "private" }), false);
    let denied;
    ownerOnly({ user: { role: "MERCHANT", staffId: "staff" } }, { status: (code) => { denied = code; return { json: () => {} }; } }, () => assert.fail("Staff allowed"));
    assert.equal(denied, 403);
  } finally { ntzs.request = original; }
});

test("signed nTZS webhooks reconcile the documented event envelope and ignore test deposits", async (t) => {
  const prismaPath = require.resolve("../src/lib/prisma");
  const walletPath = require.resolve("../src/services/merchantWallet.service");
  const controllerPath = require.resolve("../src/controllers/subscriptionCheckout.controller");
  const cachedModules = [prismaPath, walletPath, controllerPath].map((id) => [id, require.cache[id]]);
  const secret = "test-webhook-secret";
  const sandboxSecret = "sandbox-webhook-secret";
  const previousSecret = process.env.NTZS_WEBHOOK_SECRET;
  const previousSandboxSecret = process.env.NTZS_SANDBOX_WEBHOOK_SECRET;
  t.after(() => {
    if (previousSecret === undefined) delete process.env.NTZS_WEBHOOK_SECRET;
    else process.env.NTZS_WEBHOOK_SECRET = previousSecret;
    if (previousSandboxSecret === undefined) delete process.env.NTZS_SANDBOX_WEBHOOK_SECRET;
    else process.env.NTZS_SANDBOX_WEBHOOK_SECRET = previousSandboxSecret;
    for (const [id, cached] of cachedModules) {
      if (cached) require.cache[id] = cached;
      else delete require.cache[id];
    }
  });
  process.env.NTZS_WEBHOOK_SECRET = secret;
  process.env.NTZS_SANDBOX_WEBHOOK_SECRET = sandboxSecret;

  let current = { ...checkout };
  let payments = 0;
  const shop = { id: checkout.shopId, plan: checkout.plan, isActive: true, subscriptionEndsAt: null };
  const walletLookup = t.mock.fn(async () => null);
  const db = {
    merchantWalletTransaction: { findUnique: walletLookup },
    subscriptionCheckout: {
      findUnique: async () => current,
      update: async ({ data }) => (current = { ...current, ...data }),
    },
    subscriptionPayment: { create: async () => { payments++; } },
    shop: { count: async () => 0, findUnique: async () => shop, update: async () => {} },
    $queryRaw: async () => [],
    $transaction: async (callback) => callback(db),
  };
  require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: db };
  delete require.cache[walletPath];
  delete require.cache[controllerPath];
  const { webhook } = require(controllerPath);
  const readDeposit = t.mock.method(ntzs, "request", async (url) => {
    assert.equal(url, `/deposits/${checkout.providerId}`);
    return { ...deposit, status: "minted", livemode: true };
  });

  const timestamp = String(Math.floor(Date.now() / 1000));
  async function send(body, { signingSecret = secret, signatureOverride } = {}) {
    const rawBody = Buffer.from(JSON.stringify(body));
    const signature = crypto.createHmac("sha256", signingSecret).update(`${timestamp}.`).update(rawBody).digest("hex");
    let status = 200;
    let response;
    await webhook({
      body,
      rawBody,
      headers: { "x-webhook-timestamp": timestamp, "x-webhook-signature": signatureOverride ?? signature },
    }, {
      status(code) { status = code; return this; },
      json(value) { response = value; },
    }, (error) => { throw error; });
    return { status, response };
  }

  const payload = { event: "deposit.completed", data: { depositId: checkout.providerId, livemode: true }, timestamp };
  assert.equal((await send(payload, { signatureOverride: "0".repeat(64) })).status, 401);
  assert.equal((await send(payload, { signingSecret: sandboxSecret })).status, 401);
  assert.deepEqual(await send({ ...payload, data: { ...payload.data, livemode: false } }),
    { status: 200, response: { received: true } });
  assert.deepEqual(await send({ ...payload, data: { ...payload.data, livemode: false } }, { signingSecret: sandboxSecret }),
    { status: 200, response: { received: true } });
  assert.deepEqual(await send({ event: "webhook.test", data: {}, timestamp }, { signingSecret: sandboxSecret }),
    { status: 200, response: { received: true } });
  assert.equal(walletLookup.mock.callCount(), 0);
  assert.equal(readDeposit.mock.callCount(), 0);

  assert.deepEqual(await send(payload), { status: 200, response: { received: true } });
  assert.equal(current.status, "CONFIRMED");
  assert.equal(readDeposit.mock.callCount(), 1);
  assert.deepEqual(await send({ type: payload.event, data: payload.data }), { status: 200, response: { received: true } });
  assert.equal(walletLookup.mock.callCount(), 2);
  assert.equal(readDeposit.mock.callCount(), 1);
  assert.equal(payments, 1);
});

test("review recovery reuses the original checkout for provider idempotency", async () => {
  const prismaPath = path.resolve(__dirname, "../src/lib/prisma.js");
  const controllerPath = path.resolve(__dirname, "../src/controllers/subscriptionCheckout.controller.js");
  const calls = [];
  const record = { id: "11111111-1111-4111-8111-111111111111", shopId: "shop-1", phone: "+255700000001", amount: 15000, providerUserId: null };
  require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: {
    subscriptionCheckout: { update: async ({ data }) => Object.assign(record, data) },
  } };
  const original = ntzs.request;
  ntzs.request = async (url, options) => {
    calls.push({ url, options });
    return { id: "33333333-3333-4333-8333-333333333333" };
  };
  delete require.cache[controllerPath];
  try {
    const { initiateProviderCheckout } = require(controllerPath);
    const result = await initiateProviderCheckout(record);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "/deposits");
    assert.equal(calls[0].options.headers["Idempotency-Key"], record.id);
    assert.deepEqual(JSON.parse(calls[0].options.body), {
      amountTzs: 15000,
      phoneNumber: "255700000001",
      paymentMethod: "mobile_money",
    });
    assert.equal(result.providerId, "33333333-3333-4333-8333-333333333333");
    assert.equal(result.status, "PENDING");
  } finally {
    ntzs.request = original;
    delete require.cache[controllerPath];
  }
});

test("a legacy checkout retry preserves its original treasury-collection payload", async () => {
  const prismaPath = path.resolve(__dirname, "../src/lib/prisma.js");
  const controllerPath = path.resolve(__dirname, "../src/controllers/subscriptionCheckout.controller.js");
  const record = {
    id: "44444444-4444-4444-8444-444444444444",
    shopId: "shop-1",
    phone: "+255700000001",
    amount: 15000,
    providerUserId: "55555555-5555-4555-8555-555555555555",
    providerId: null,
  };
  const calls = [];
  require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: {
    subscriptionCheckout: { update: async ({ data }) => Object.assign(record, data) },
  } };
  const original = ntzs.request;
  ntzs.request = async (url, options) => {
    calls.push({ url, options });
    return { id: "66666666-6666-4666-8666-666666666666" };
  };
  delete require.cache[controllerPath];
  try {
    const { initiateProviderCheckout } = require(controllerPath);
    await initiateProviderCheckout(record);
    assert.equal(record.providerUserId, "55555555-5555-4555-8555-555555555555");
    assert.deepEqual(JSON.parse(calls[0].options.body), {
      userId: record.providerUserId,
      collectToTreasury: true,
      amountTzs: 15000,
      phoneNumber: "255700000001",
      paymentMethod: "mobile_money",
    });
  } finally {
    ntzs.request = original;
    delete require.cache[controllerPath];
  }
});
