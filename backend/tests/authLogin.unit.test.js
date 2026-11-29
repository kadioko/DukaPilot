const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const bcrypt = require("bcryptjs");

const prismaPath = path.resolve(__dirname, "../src/lib/prisma.js");
const authPath = path.resolve(__dirname, "../src/controllers/auth.controller.js");
const authMiddlewarePath = path.resolve(__dirname, "../src/middleware/auth.js");

function response() {
  const headers = {};
  return {
    statusCode: 200,
    payload: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; },
    getHeader(name) { return headers[name]; },
    setHeader(name, value) { headers[name] = value; },
  };
}

function loadAuth(prisma) {
  require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: prisma };
  delete require.cache[authPath];
  return require(authPath);
}

test("login distinguishes an unregistered phone from an incorrect PIN", async () => {
  const failures = [];
  require.cache[prismaPath] = {
    id: prismaPath,
    filename: prismaPath,
    loaded: true,
    exports: {
      user: { findFirst: async () => null },
      staffMember: { findFirst: async () => null },
      loginFailureEvent: { create: async ({ data }) => failures.push(data) },
    },
  };
  delete require.cache[authPath];
  const { login } = require(authPath);
  const res = response();

  await login({ body: { phone: "+255700000003", pin: "1234" } }, res, (error) => { throw error; });

  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.payload, { error: "No account found for this phone number", code: "ACCOUNT_NOT_FOUND" });
  assert.deepEqual(failures, [{ reason: "ACCOUNT_NOT_FOUND" }]);
});

test("owner login finds local and international legacy formats and persists an explicit language", async () => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "local-test-secret";
  try {
    for (const [stored, input] of [["0754321098", "+255754321098"], ["+255754321098", "0754 321 098"], ["255754321098", "+255754321098"]]) {
      const user = { id: "owner-1", phone: stored, pin: await bcrypt.hash("1234", 4), name: "Test", role: "MERCHANT", sessionVersion: 1, language: "sw" };
      let updateCount = 0;
      const ctrl = loadAuth({
        user: {
          findMany: async ({ where }) => where.phone.in.includes(user.phone) ? [user] : [],
          update: async ({ data }) => { updateCount++; user.language = data.language; return user; },
          findUnique: async () => ({ ...user, shop: null, supplier: null }),
        },
        staffMember: { findMany: async () => [] },
      });
      const res = response();
      await ctrl.login({ body: { phone: input, pin: "1234", language: "en" } }, res, (error) => { throw error; });
      assert.equal(res.statusCode, 200, input);
      assert.equal(res.payload.user.language, "en");
      assert.equal(updateCount, 1);
    }
  } finally {
    if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret;
  }
});

test("conflicting legacy accounts are not selected arbitrarily during login", async () => {
  const ctrl = loadAuth({
    user: { findMany: async () => [{ id: "one" }, { id: "two" }] },
    staffMember: { findMany: async () => [] },
  });
  const res = response();
  await ctrl.login({ body: { phone: "0754321098", pin: "1234" } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 409);
  assert.equal(res.payload.code, "PHONE_ACCOUNT_CONFLICT");
});

test("login without a new language keeps the account preference", async () => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "local-test-secret";
  try {
    const user = { id: "owner-1", phone: "+255754321098", pin: await bcrypt.hash("1234", 4), name: "Test", role: "MERCHANT", sessionVersion: 1, language: "en" };
    let updated = false;
    const ctrl = loadAuth({
      user: { findMany: async () => [user], findUnique: async () => ({ ...user, shop: null, supplier: null }), update: async () => { updated = true; } },
      staffMember: { findMany: async () => [] },
    });
    const res = response();
    await ctrl.login({ body: { phone: "0754321098", pin: "1234" } }, res, (error) => { throw error; });
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.user.language, "en");
    assert.equal(updated, false);
  } finally {
    if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret;
  }
});

test("staff login finds a legacy local number and saves language only on the staff account", async () => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "local-test-secret";
  try {
    const owner = { id: "owner-1", phone: "+255700000001", role: "MERCHANT", name: "Owner", language: "sw", sessionVersion: 1 };
    const shop = { id: "shop-1", name: "Shop", user: owner, isActive: true, plan: "PRO", subscriptionEndsAt: new Date(Date.now() + 86400000) };
    const staff = { id: "staff-1", name: "Worker", phone: "0654321098", pin: await bcrypt.hash("1234", 4), language: "sw", role: "CASHIER", isActive: true, sessionVersion: 1, shop };
    let changed;
    const ctrl = loadAuth({
      user: { findMany: async () => [], update: async () => { throw new Error("Must not change the owner"); } },
      staffMember: {
        findMany: async ({ where }) => where.phone.in.includes(staff.phone) ? [staff] : [],
        findUnique: async () => staff,
        update: async ({ data }) => { changed = data; staff.language = data.language; return staff; },
      },
    });
    const res = response();
    await ctrl.login({ body: { phone: "+255654321098", pin: "1234", language: "en" } }, res, (error) => { throw error; });
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.user.language, "en");
    assert.equal(res.payload.user.staff.id, "staff-1");
    assert.deepEqual(changed, { language: "en" });
    assert.equal(owner.language, "sw");
  } finally {
    if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret;
  }
});

test("registration stores the selected language for the new user", async () => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "local-test-secret";
  try {
    let created;
    const prisma = {
      user: {
        findFirst: async () => null,
        create: async ({ data }) => { created = { id: "owner-1", sessionVersion: 1, ...data }; return created; },
        findUnique: async () => ({ ...created, shop: null, supplier: null }),
      },
      staffMember: { findFirst: async () => null },
      shop: { create: async () => ({ id: "shop-1" }) },
    };
    const ctrl = loadAuth(prisma);
    const res = response();
    await ctrl.register({ body: { phone: "0754321098", pin: "1234", name: "Test", language: "en" } }, res, (error) => { throw error; });
    assert.equal(res.statusCode, 201);
    assert.equal(created.phone, "+255754321098");
    assert.equal(created.language, "en");
    assert.equal(res.payload.user.language, "en");
  } finally {
    if (previousSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousSecret;
  }
});

test("registration rejects an international number already stored in local format", async () => {
  let created = false;
  const ctrl = loadAuth({
    user: { findFirst: async ({ where }) => where.phone.in.includes("0754321098") ? { id: "existing-owner" } : null, create: async () => { created = true; } },
    staffMember: { findFirst: async () => null },
  });
  const res = response();
  await ctrl.register({ body: { phone: "+255754321098", pin: "1234", name: "Test" } }, res, (error) => { throw error; });
  assert.equal(res.statusCode, 409);
  assert.equal(created, false);
});

test("malformed session cookies are ignored instead of throwing", () => {
  require.cache[prismaPath] = {
    id: prismaPath,
    filename: prismaPath,
    loaded: true,
    exports: {},
  };
  delete require.cache[authMiddlewarePath];
  const { readCookieToken } = require(authMiddlewarePath);

  assert.doesNotThrow(() => readCookieToken({ headers: { cookie: "dukapilot_token=%E0%A4%A" } }));
  assert.equal(readCookieToken({ headers: { cookie: "dukapilot_token=%E0%A4%A" } }), null);
  assert.equal(readCookieToken({ headers: { cookie: "dukapilot_token=%E0%A4%A; dukaos_token=valid-token" } }), "valid-token");
});
