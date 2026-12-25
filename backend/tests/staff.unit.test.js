const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const path = require("node:path");

const prismaPath = path.resolve(__dirname, "../src/lib/prisma.js");
const controllerPath = path.resolve(__dirname, "../src/controllers/staff.controller.js");
const shopAccessPath = path.resolve(__dirname, "../src/lib/shopAccess.js");

function response() { return { statusCode: 200, payload: null, status(code) { this.statusCode = code; return this; }, json(payload) { this.payload = payload; return this; } }; }

test("new staff with a phone receive the default 1234 PIN and canonical Tanzania number", async () => {
  let created;
  require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: {
    shop: { findUnique: async () => ({ id: "shop-1" }) },
    user: { findFirst: async () => null },
    staffMember: {
      findFirst: async () => null,
      create: async ({ data }) => { created = data; return { id: "staff-1", ...data }; },
    },
  } };
  delete require.cache[shopAccessPath];
  delete require.cache[controllerPath];
  const controller = require(controllerPath);
  const res = response();
  await controller.create({ user: { userId: "owner-1" }, body: { name: "Asha", phone: "0743 910 580", role: "CASHIER", canRecordExpenses: true } }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(created.phone, "+255743910580");
  assert.equal(await bcrypt.compare("1234", created.pin), true);
  assert.equal(created.canSell, true);
  assert.equal(created.canManageStock, false);
  assert.equal(created.canRecordExpenses, true);
  assert.equal(created.canManageExpenseSchedules, false);
  assert.equal(created.canManageCashSessions, false);
});

test("an owner login phone cannot be reused to create a staff login", async () => {
  let createCalled = false;
  require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: {
    shop: { findUnique: async () => ({ id: "shop-1" }) },
    user: { findFirst: async ({ where }) => where.phone.in.includes("+255700000101") ? { id: "owner-1" } : null },
    staffMember: { findFirst: async () => null, create: async () => { createCalled = true; } },
  } };
  delete require.cache[shopAccessPath];
  delete require.cache[controllerPath];
  const controller = require(controllerPath);
  const res = response();
  await controller.create({ user: { userId: "owner-1" }, body: { name: "Test cashier", phone: "0700000101", role: "CASHIER" } }, res);

  assert.equal(res.statusCode, 409);
  assert.equal(res.payload.code, "STAFF_PHONE_IN_USE");
  assert.equal(createCalled, false);
});

test("scheduled expense access is opt-in and is revoked when expense recording is removed", async () => {
  let updated;
  const existing = {
    id: "staff-1", shopId: "shop-1", name: "Asha", phone: "+255743910580", role: "CASHIER", isActive: true,
    canRecordExpenses: true, canManageExpenseSchedules: true,
  };
  require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: {
    shop: { findUnique: async () => ({ id: "shop-1" }) },
    staffMember: {
      findFirst: async () => existing,
      update: async ({ data }) => { updated = data; return { ...existing, ...data }; },
    },
  } };
  delete require.cache[shopAccessPath];
  delete require.cache[controllerPath];
  const controller = require(controllerPath);
  const res = response();

  await controller.update({ user: { userId: "owner-1" }, params: { id: "staff-1" }, body: { canRecordExpenses: false } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(updated.canRecordExpenses, false);
  assert.equal(updated.canManageExpenseSchedules, false);
});

test("new managers can review team cash sessions by default", async () => {
  let created;
  require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: {
    shop: { findUnique: async () => ({ id: "shop-1" }) },
    user: { findFirst: async () => null },
    staffMember: {
      findFirst: async () => null,
      create: async ({ data }) => { created = data; return { id: "staff-1", ...data }; },
    },
  } };
  delete require.cache[shopAccessPath];
  delete require.cache[controllerPath];
  const controller = require(controllerPath);
  const res = response();

  await controller.create({ user: { userId: "owner-1" }, body: { name: "Asha", phone: "0712345678", role: "MANAGER" } }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(created.canSell, true);
  assert.equal(created.canManageCashSessions, true);
});

test("Basic limits the owner to one active staff member", async () => {
  let createCalled = false;
  require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: {
    shop: { findUnique: async (args) => args.where.userId ? { id: "shop-1" } : { id: "shop-1", plan: "BASIC", subscriptionEndsAt: new Date(Date.now() + 86400000), trialEndsAt: null, isActive: true } },
    user: { findFirst: async () => null },
    staffMember: {
      findFirst: async () => null,
      count: async () => 1,
      create: async () => { createCalled = true; },
    },
  } };
  delete require.cache[shopAccessPath];
  delete require.cache[controllerPath];
  const controller = require(controllerPath);
  const res = response();

  await controller.create({ user: { userId: "owner-1" }, body: { name: "Baraka", phone: "0712345678", role: "CASHIER" } }, res);

  assert.equal(res.statusCode, 403);
  assert.equal(res.payload.code, "BASIC_STAFF_LIMIT");
  assert.equal(createCalled, false);
});

test("only an active Pro shop can grant a staff member AI access", async () => {
  let created;
  require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: {
    shop: { findUnique: async (args) => args.where.userId ? { id: "shop-1" } : { id: "shop-1", plan: "PRO", subscriptionEndsAt: new Date(Date.now() + 86400000), trialEndsAt: null, isActive: true } },
    user: { findFirst: async () => null },
    staffMember: { findFirst: async () => null, create: async ({ data }) => { created = data; return { id: "staff-1", ...data }; } },
  } };
  delete require.cache[shopAccessPath];
  delete require.cache[controllerPath];
  const controller = require(controllerPath);
  const res = response();

  await controller.create({ user: { userId: "owner-1" }, body: { name: "Asha", phone: "0712345678", role: "CASHIER", canUseAssistant: true } }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(created.canUseAssistant, true);
  assert.equal(created.canViewReports, false);
});

test("Basic cannot grant staff AI access", async () => {
  let createCalled = false;
  require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: {
    shop: { findUnique: async (args) => args.where.userId ? { id: "shop-1" } : { id: "shop-1", plan: "BASIC", subscriptionEndsAt: new Date(Date.now() + 86400000), trialEndsAt: null, isActive: true } },
    user: { findFirst: async () => null },
    staffMember: { findFirst: async () => null, count: async () => 0, create: async () => { createCalled = true; } },
  } };
  delete require.cache[shopAccessPath];
  delete require.cache[controllerPath];
  const controller = require(controllerPath);
  const res = response();

  await controller.create({ user: { userId: "owner-1" }, body: { name: "Baraka", phone: "0712345678", role: "CASHIER", canUseAssistant: true } }, res);

  assert.equal(res.statusCode, 403);
  assert.equal(res.payload.code, "PLAN_UPGRADE_REQUIRED");
  assert.equal(createCalled, false);
});

test("deactivating staff revokes their active push subscriptions", async () => {
  let revokedWhere;
  const existing = { id: "staff-1", shopId: "shop-1", name: "Asha", phone: "+255712345678", role: "CASHIER", isActive: true, canSell: true, canManageStock: false, canManageStaff: false, canViewReports: false, canRecordExpenses: false, canManageCashSessions: false, canUseAssistant: false };
  require.cache[prismaPath] = { id: prismaPath, filename: prismaPath, loaded: true, exports: {
    shop: { findUnique: async () => ({ id: "shop-1" }) },
    staffMember: {
      findFirst: async () => existing,
      update: async ({ data }) => ({ ...existing, ...data, isActive: false }),
    },
    pushSubscription: { updateMany: async ({ where }) => { revokedWhere = where; return { count: 1 }; } },
  } };
  delete require.cache[shopAccessPath];
  delete require.cache[controllerPath];
  const controller = require(controllerPath);
  const res = response();

  await controller.update({ user: { userId: "owner-1" }, params: { id: "staff-1" }, body: { isActive: false } }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(revokedWhere, { shopId: "shop-1", staffId: "staff-1", isActive: true });
});
