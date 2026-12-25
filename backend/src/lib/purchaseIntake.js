const { tanzaniaDateKey } = require("./businessTime");
const MAX_MONEY = 2147483647;

function invalid(message) {
  throw Object.assign(new Error(message), { status: 400 });
}

function dateOnly(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

function normalizePurchaseFx(value, receivedAt, now = new Date()) {
  if (!value || typeof value !== "object" || Array.isArray(value)) invalid("Provide the published BoT USD mean rate and dates.");
  const { purchaseDate, rateDate, rate } = value;
  if (!dateOnly(purchaseDate) || !dateOnly(rateDate) || rateDate > purchaseDate ||
      purchaseDate > tanzaniaDateKey(receivedAt) || purchaseDate > tanzaniaDateKey(now)) {
    invalid("Use a rate published on or before the purchase date; the purchase date must not be after receipt or today.");
  }
  if (typeof rate !== "string" || !/^\d{1,5}(?:\.\d{1,6})?$/.test(rate) || Number(rate) <= 0) invalid("Enter a positive USD exchange rate with up to six decimals.");
  if (rateDate !== purchaseDate && value.confirmEarlierRate !== true) invalid("Confirm the earlier published rate before saving.");
  return { source: "BOT_MEAN_MANUAL", purchaseDate, rateDate, rate };
}

function convertUsdLine(centsPerUnit, quantity, rate) {
  if (!Number.isSafeInteger(centsPerUnit) || centsPerUnit < 0) invalid("Enter each USD unit cost in cents.");
  const [whole, fraction = ""] = rate.split(".");
  const scaledRate = BigInt(whole + fraction.padEnd(6, "0"));
  const cents = BigInt(centsPerUnit) * BigInt(quantity);
  const tzs = (cents * scaledRate + 50000000n) / 100000000n;
  if (cents > BigInt(MAX_MONEY) || tzs > BigInt(MAX_MONEY)) invalid("Purchase cost exceeds the supported range.");
  return { cents: Number(cents), tzs: Number(tzs) };
}

function normalizeReceivedBatches(value, quantity) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length < 1 || value.length > 30) invalid("Enter between 1 and 30 batches per product.");
  const batches = value.map((batch) => {
    if (!batch || !Number.isSafeInteger(batch.quantity) || batch.quantity <= 0 || !dateOnly(batch.expiryDate) ||
        (batch.code != null && (typeof batch.code !== "string" || batch.code.length > 80))) invalid("Enter a whole batch quantity, valid expiry date and optional batch number.");
    return { quantity: batch.quantity, expiryDate: batch.expiryDate, code: batch.code?.trim() || null };
  });
  if (batches.reduce((sum, batch) => sum + batch.quantity, 0) !== quantity) invalid("Batch quantities must add up to the received quantity.");
  return batches;
}

module.exports = { normalizePurchaseFx, convertUsdLine, normalizeReceivedBatches, MAX_MONEY };
