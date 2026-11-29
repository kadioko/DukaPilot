function compactPhone(value) {
  return String(value || "").replace(/[\s()-]/g, "").trim();
}

// DukaPilot stores Tanzanian mobile numbers in one canonical form. The lookup
// variants keep older accounts accessible while their details are gradually updated.
function normalizePhone(value) {
  const raw = compactPhone(value);
  if (/^0[67]\d{8}$/.test(raw)) return `+255${raw.slice(1)}`;
  if (/^\+?255[67]\d{8}$/.test(raw)) return `+${raw.replace(/^\+/, "")}`;
  return raw;
}

function phoneLookupValues(value) {
  const raw = compactPhone(value);
  const normalized = normalizePhone(raw);
  if (!/^\+?\d+$/.test(raw)) return [raw].filter(Boolean);
  const digits = raw.replace(/^\+/, "");
  const tanzanianLocal = /^\+255[67]\d{8}$/.test(normalized) ? `0${normalized.slice(4)}` : "";
  const normalizedDigits = normalized.replace(/^\+/, "");
  if (tanzanianLocal) return [normalized, normalizedDigits, tanzanianLocal];
  return [...new Set([normalized, normalizedDigits, tanzanianLocal, raw, `+${digits}`, digits].filter(Boolean))];
}

function isValidPhone(value) {
  return /^\+?[1-9]\d{8,14}$/.test(normalizePhone(value));
}

module.exports = { normalizePhone, phoneLookupValues, isValidPhone };
