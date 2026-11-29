const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const bcrypt = require("bcryptjs");

const database = new URL(process.env.DATABASE_URL || "postgresql://invalid");
if (!["localhost", "127.0.0.1"].includes(database.hostname) || !database.pathname.startsWith("/dukapilot_test")) {
  throw new Error("Authentication integration tests require a local dukapilot_test database");
}
process.env.JWT_SECRET = "local-auth-integration-test-secret";
const prisma = require("../src/lib/prisma");
const { login } = require("../src/controllers/auth.controller");
test.after(async () => prisma.$disconnect());

function localNumber() { return `07${String(crypto.randomInt(0, 100000000)).padStart(8, "0")}`; }
function international(local) { return `+255${local.slice(1)}`; }
async function invoke(body) {
  const headers = {};
  const res = { statusCode: 200, payload: null, status(code) { this.statusCode = code; return this; }, json(value) { this.payload = value; return this; }, getHeader(name) { return headers[name]; }, setHeader(name, value) { headers[name] = value; } };
  await login({ body }, res, (error) => { throw error; });
  return res;
}

test("local and international phone formats authenticate the same owner and staff accounts", async (t) => {
  const ownerPhone = localNumber();
  let staffPhone = localNumber();
  while (staffPhone === ownerPhone) staffPhone = localNumber();
  const pin = await bcrypt.hash("1234", 4);
  const owner = await prisma.user.create({ data: { phone: international(ownerPhone), pin, name: "Synthetic owner", language: "sw" } });
  const shop = await prisma.shop.create({ data: { name: "Synthetic shop", location: "Test", userId: owner.id, referralCode: `AUTH-${crypto.randomUUID()}`, plan: "PRO", subscriptionEndsAt: new Date(Date.now() + 86400000) } });
  t.after(async () => { await prisma.shop.deleteMany({ where: { id: shop.id } }); await prisma.user.deleteMany({ where: { id: owner.id } }); });
  const staff = await prisma.staffMember.create({ data: { shopId: shop.id, name: "Synthetic staff", phone: staffPhone, pin, language: "sw" } });
  const ownerLogin = await invoke({ phone: ownerPhone, pin: "1234", language: "en" });
  assert.equal(ownerLogin.statusCode, 200);
  assert.equal(ownerLogin.payload.user.id, owner.id);
  assert.equal(ownerLogin.payload.user.language, "en");
  const staffLogin = await invoke({ phone: international(staffPhone), pin: "1234", language: "en" });
  assert.equal(staffLogin.statusCode, 200);
  assert.equal(staffLogin.payload.user.staff.id, staff.id);
  assert.equal((await prisma.staffMember.findUnique({ where: { id: staff.id } })).language, "en");
});

test("ambiguous legacy phone variants never select an arbitrary account", async (t) => {
  const phone = localNumber();
  const pin = await bcrypt.hash("1234", 4);
  const users = await Promise.all([phone, international(phone)].map((value) => prisma.user.create({ data: { phone: value, pin, name: "Synthetic conflicting account" } })));
  t.after(async () => { await prisma.user.deleteMany({ where: { id: { in: users.map((user) => user.id) } } }); });
  const result = await invoke({ phone, pin: "1234" });
  assert.equal(result.statusCode, 409);
  assert.equal(result.payload.code, "PHONE_ACCOUNT_CONFLICT");
});

test("an inactive legacy staff login does not block an active owner with the same number", async (t) => {
  const phone = localNumber();
  const pin = await bcrypt.hash("1234", 4);
  const owner = await prisma.user.create({ data: { phone: international(phone), pin, name: "Synthetic owner" } });
  const shop = await prisma.shop.create({ data: { name: "Synthetic shop", location: "Test", userId: owner.id, referralCode: `AUTH-${crypto.randomUUID()}` } });
  t.after(async () => { await prisma.shop.deleteMany({ where: { id: shop.id } }); await prisma.user.deleteMany({ where: { id: owner.id } }); });
  await prisma.staffMember.create({ data: { shopId: shop.id, name: "Inactive staff", phone, pin, isActive: false } });
  const result = await invoke({ phone, pin: "1234" });
  assert.equal(result.statusCode, 200);
  assert.equal(result.payload.user.id, owner.id);
});
