const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizePhone, phoneLookupValues, isValidPhone } = require("../src/lib/phone");
const { requireAnyPermission } = require("../src/middleware/auth");

test("Tanzanian 07 and 255 formats normalize to one login number", () => {
  assert.equal(normalizePhone("0743 910 580"), "+255743910580");
  assert.equal(normalizePhone("255743910580"), "+255743910580");
  assert.equal(normalizePhone("+255743910580"), "+255743910580");
  assert.equal(isValidPhone("0743910580"), true);
  assert.equal(phoneLookupValues("0743910580").includes("+255743910580"), true);
});

test("local and international mobile formats find all legitimate legacy spellings", () => {
  for (const input of ["0654 321 098", "+255654321098", "255654321098"]) {
    assert.equal(normalizePhone(input), "+255654321098");
    for (const stored of ["0654321098", "+255654321098", "255654321098"]) {
      assert.ok(phoneLookupValues(input).includes(stored), `${input} should find ${stored}`);
    }
    assert.equal(phoneLookupValues(input).includes("+0654321098"), false);
  }
  for (const input of ["abc0754321098", "++255754321098", "+0754321098", "07543210", "07abc54321098"]) {
    assert.equal(isValidPhone(input), false, input);
  }
});

test("cashiers get read-only product access through sell permission", () => {
  let continued = false;
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json() {} };
  requireAnyPermission("canManageStock", "canSell")(
    { user: { role: "MERCHANT", staffId: "staff-1", permissions: { canSell: true, canManageStock: false } } },
    res,
    () => { continued = true; }
  );
  assert.equal(continued, true);
  assert.equal(res.statusCode, 200);
});
