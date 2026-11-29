export function normalizePhone(value: string): string {
  const raw = value.replace(/[\s()-]/g, "").trim();
  if (/^0[67]\d{8}$/.test(raw)) return `+255${raw.slice(1)}`;
  if (/^\+?255[67]\d{8}$/.test(raw)) return `+${raw.replace(/^\+/, "")}`;
  return raw;
}

export function isValidPhone(value: string): boolean {
  return /^\+?[1-9]\d{8,14}$/.test(normalizePhone(value));
}

export function normalizeWhatsAppNumber(value: string | null | undefined): string | null {
  const digits = String(value || "").replace(/\D/g, "");
  if (/^0[67]\d{8}$/.test(digits)) return `255${digits.slice(1)}`;
  if (/^255[67]\d{8}$/.test(digits)) return digits;
  if (/^[1-9]\d{8,14}$/.test(digits)) return digits;
  return null;
}
