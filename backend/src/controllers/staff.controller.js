const prisma = require("../lib/prisma");
const bcrypt = require("bcryptjs");
const { getBillingShopIdForUser, getShopIdForUser } = require("../lib/shopAccess");
const { normalizePhone, phoneLookupValues } = require("../lib/phone");
const { activePlan, canUseFeature } = require("../lib/entitlements");

const DEFAULT_STAFF_PIN = "1234";

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

const ROLES = new Set(["OWNER", "MANAGER", "CASHIER", "STOCK_CLERK"]);
const SAFE_STAFF_SELECT = {
  id: true,
  name: true,
  phone: true,
  role: true,
  canSell: true,
  canManageStock: true,
  canViewStock: true,
  canViewSalePrices: true,
  canCorrectStock: true,
  canManageFarm: true,
  canManageStaff: true,
  canViewReports: true,
  canRecordExpenses: true,
  canManageExpenseSchedules: true,
  canManageCashSessions: true,
  canUseAssistant: true,
  canViewQuotations: true,
  canCreateQuotations: true,
  canEditSentQuotations: true,
  canViewQuotationCosts: true,
  canApproveQuotationDiscounts: true,
  canSendQuotations: true,
  canAcceptQuotations: true,
  canConvertQuotations: true,
  canRecordQuotationPayments: true,
  canArchiveQuotations: true,
  canDeleteQuotationDrafts: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
};

const permissionFields = Object.keys(SAFE_STAFF_SELECT).filter(field => field.startsWith("can"));

function canManageAccount(user, account) {
  if (!user.staffId) return true;
  return account.role !== "OWNER" && permissionFields.every(field => !account[field] || user.permissions?.[field] === true);
}

function staffAccessDenied(res) {
  return res.status(403).json({ error: "Ask the owner to manage staff with broader access or grant additional permissions.",
    code: "OWNER_REQUIRED_FOR_STAFF_ACCESS" });
}

function permissionsFor(role) {
  const quotationManager = { canViewQuotations: true, canCreateQuotations: true, canEditSentQuotations: true, canViewQuotationCosts: true, canApproveQuotationDiscounts: true, canSendQuotations: true, canAcceptQuotations: true, canConvertQuotations: true, canRecordQuotationPayments: true, canArchiveQuotations: true, canDeleteQuotationDrafts: true };
  if (role === "OWNER") return { canSell: true, canManageStock: true, canManageFarm: true, canManageStaff: true, canViewReports: true, canRecordExpenses: true, canManageCashSessions: true, ...quotationManager };
  if (role === "MANAGER") return { canSell: true, canManageStock: true, canManageFarm: true, canManageStaff: true, canViewReports: true, canRecordExpenses: true, canManageCashSessions: true, ...quotationManager };
  if (role === "STOCK_CLERK") return { canSell: false, canManageStock: true, canManageFarm: false, canManageStaff: false, canViewReports: false, canRecordExpenses: false, canManageCashSessions: false, canViewQuotations: true, canCreateQuotations: false, canEditSentQuotations: false, canViewQuotationCosts: false, canApproveQuotationDiscounts: false, canSendQuotations: false, canAcceptQuotations: false, canConvertQuotations: false, canRecordQuotationPayments: false, canArchiveQuotations: false, canDeleteQuotationDrafts: false };
  return { canSell: true, canManageStock: false, canManageFarm: false, canManageStaff: false, canViewReports: false, canRecordExpenses: false, canManageCashSessions: false, canViewQuotations: false, canCreateQuotations: false, canEditSentQuotations: false, canViewQuotationCosts: false, canApproveQuotationDiscounts: false, canSendQuotations: false, canAcceptQuotations: false, canConvertQuotations: false, canRecordQuotationPayments: false, canArchiveQuotations: false, canDeleteQuotationDrafts: false };
}

function boolValue(value, fallback) {
  return typeof value === "boolean" ? value : fallback;
}

function validatePin(pin) {
  return /^\d{4,8}$/.test(String(pin || "").trim());
}

async function phoneConflict(phone, excludeStaffId = null) {
  if (!phone) return false;
  const phoneValues = phoneLookupValues(phone);
  const [user, staff] = await Promise.all([
    prisma.user.findFirst({ where: { phone: { in: phoneValues } }, select: { id: true } }),
    prisma.staffMember.findFirst({ where: { phone: { in: phoneValues } }, select: { id: true } }),
  ]);
  return Boolean(user || (staff && staff.id !== excludeStaffId));
}

async function basicStaffLimitReached(shopId, excludeStaffId = null) {
  const shop = await prisma.shop.findUnique({
    where: { id: shopId },
    select: { plan: true, trialEndsAt: true, subscriptionEndsAt: true, isActive: true },
  });
  if (activePlan(shop) !== "BASIC") return false;
  const where = { shopId, isActive: true };
  if (excludeStaffId) where.id = { not: excludeStaffId };
  return (await prisma.staffMember.count({ where })) >= 1;
}

async function proAssistantAvailable(shopId) {
  const shop = await prisma.shop.findUnique({
    where: { id: shopId },
    select: { plan: true, trialEndsAt: true, subscriptionEndsAt: true, isActive: true },
  });
  return canUseFeature(shop, "ASSISTANT");
}

function basicStaffLimitError(res) {
  return res.status(403).json({
    error: "Basic includes one active staff member. Deactivate the current staff member or upgrade to Pro for more staff.",
    code: "BASIC_STAFF_LIMIT",
  });
}

const list = asyncHandler(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const staff = await prisma.staffMember.findMany({
    where: { shopId },
    select: SAFE_STAFF_SELECT,
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
  });
  res.json({ staff });
});

const create = asyncHandler(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const billingShopId = await getBillingShopIdForUser(req.user);
  const name = String(req.body.name || "").trim();
  const role = String(req.body.role || "CASHIER").toUpperCase();
  const phone = normalizePhone(req.body.phone);
  const pin = String(req.body.pin || DEFAULT_STAFF_PIN).trim();
  if (!name) return res.status(400).json({ error: "Staff name is required" });
  if (!phone) return res.status(400).json({ error: "Staff phone is required for login" });
  if (!ROLES.has(role)) return res.status(400).json({ error: "Invalid staff role" });
  if (!validatePin(pin)) return res.status(400).json({ error: "Staff PIN must be 4 to 8 digits" });
  if (await phoneConflict(phone)) return res.status(409).json({
    error: "This phone number already belongs to another DukaPilot login",
    code: "STAFF_PHONE_IN_USE",
  });
  if (await basicStaffLimitReached(billingShopId)) return basicStaffLimitError(res);
  if (req.body.canUseAssistant === true && !(await proAssistantAvailable(billingShopId))) {
    return res.status(403).json({ error: "Staff AI access is available on an active Pro plan.", code: "PLAN_UPGRADE_REQUIRED" });
  }

  const defaults = permissionsFor(role);
  const data = {
    name,
    phone,
    role,
    canSell: boolValue(req.body.canSell, defaults.canSell),
    canManageStock: boolValue(req.body.canManageStock, defaults.canManageStock),
    canViewStock: boolValue(req.body.canViewStock, false),
    canViewSalePrices: boolValue(req.body.canViewSalePrices, false),
    canCorrectStock: boolValue(req.body.canCorrectStock, false),
    canManageFarm: boolValue(req.body.canManageFarm, defaults.canManageFarm),
    canManageStaff: boolValue(req.body.canManageStaff, defaults.canManageStaff),
    canViewReports: boolValue(req.body.canViewReports, defaults.canViewReports),
    canRecordExpenses: boolValue(req.body.canRecordExpenses, defaults.canRecordExpenses),
    canManageExpenseSchedules: boolValue(req.body.canManageExpenseSchedules, false) && boolValue(req.body.canRecordExpenses, defaults.canRecordExpenses),
    canManageCashSessions: boolValue(req.body.canManageCashSessions, defaults.canManageCashSessions),
    canUseAssistant: boolValue(req.body.canUseAssistant, false),
    canViewQuotations: boolValue(req.body.canViewQuotations, defaults.canViewQuotations),
    canCreateQuotations: boolValue(req.body.canCreateQuotations, defaults.canCreateQuotations),
    canEditSentQuotations: boolValue(req.body.canEditSentQuotations, defaults.canEditSentQuotations),
    canViewQuotationCosts: boolValue(req.body.canViewQuotationCosts, defaults.canViewQuotationCosts),
    canApproveQuotationDiscounts: boolValue(req.body.canApproveQuotationDiscounts, defaults.canApproveQuotationDiscounts),
    canSendQuotations: boolValue(req.body.canSendQuotations, defaults.canSendQuotations),
    canAcceptQuotations: boolValue(req.body.canAcceptQuotations, defaults.canAcceptQuotations),
    canConvertQuotations: boolValue(req.body.canConvertQuotations, defaults.canConvertQuotations),
    canRecordQuotationPayments: boolValue(req.body.canRecordQuotationPayments, defaults.canRecordQuotationPayments),
    canArchiveQuotations: boolValue(req.body.canArchiveQuotations, defaults.canArchiveQuotations),
    canDeleteQuotationDrafts: boolValue(req.body.canDeleteQuotationDrafts, defaults.canDeleteQuotationDrafts),
    shopId,
  };
  if (!canManageAccount(req.user, data)) return staffAccessDenied(res);
  const staff = await prisma.staffMember.create({
    data: { ...data, pin: await bcrypt.hash(pin, 10) }, select: SAFE_STAFF_SELECT,
  });

  req.audit = { action: "staff.create", resourceType: "staff", resourceId: staff.id };
  res.status(201).json({ staff });
});

const update = asyncHandler(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const billingShopId = await getBillingShopIdForUser(req.user);
  const existing = await prisma.staffMember.findFirst({ where: { id: req.params.id, shopId } });
  if (!existing) return res.status(404).json({ error: "Staff member not found" });
  if (!canManageAccount(req.user, existing)) return staffAccessDenied(res);

  const role = String(req.body.role || existing.role).toUpperCase();
  const pin = req.body.pin === undefined ? undefined : String(req.body.pin || "").trim();
  if (!ROLES.has(role)) return res.status(400).json({ error: "Invalid staff role" });
  const nextPhone = req.body.phone === undefined ? existing.phone : normalizePhone(req.body.phone);
  if (pin !== undefined && pin && (!nextPhone || !validatePin(pin))) {
    return res.status(400).json({ error: "Staff login requires a phone and 4 to 8 digit PIN" });
  }
  if (nextPhone && nextPhone !== existing.phone && await phoneConflict(nextPhone, existing.id)) {
    return res.status(409).json({ error: "This phone number already belongs to another DukaPilot login" });
  }
  const nextIsActive = boolValue(req.body.isActive, existing.isActive);
  const nextCanRecordExpenses = boolValue(req.body.canRecordExpenses, existing.canRecordExpenses);
  if (nextIsActive && !existing.isActive && await basicStaffLimitReached(billingShopId, existing.id)) {
    return basicStaffLimitError(res);
  }
  if (req.body.canUseAssistant === true && !(await proAssistantAvailable(billingShopId))) {
    return res.status(403).json({ error: "Staff AI access is available on an active Pro plan.", code: "PLAN_UPGRADE_REQUIRED" });
  }

  const data = {
    name: req.body.name === undefined ? existing.name : String(req.body.name || "").trim(),
    phone: req.body.phone === undefined ? existing.phone : nextPhone || null,
    ...(pin !== undefined ? { sessionVersion: { increment: 1 } } : {}),
    role,
    canSell: boolValue(req.body.canSell, existing.canSell),
    canManageStock: boolValue(req.body.canManageStock, existing.canManageStock),
    canViewStock: boolValue(req.body.canViewStock, existing.canViewStock),
    canViewSalePrices: boolValue(req.body.canViewSalePrices, existing.canViewSalePrices),
    canCorrectStock: boolValue(req.body.canCorrectStock, existing.canCorrectStock),
    canManageFarm: boolValue(req.body.canManageFarm, existing.canManageFarm),
    canManageStaff: boolValue(req.body.canManageStaff, existing.canManageStaff),
    canViewReports: boolValue(req.body.canViewReports, existing.canViewReports),
    canRecordExpenses: nextCanRecordExpenses,
    canManageExpenseSchedules: nextCanRecordExpenses && boolValue(req.body.canManageExpenseSchedules, existing.canManageExpenseSchedules),
    canManageCashSessions: boolValue(req.body.canManageCashSessions, existing.canManageCashSessions),
    canUseAssistant: boolValue(req.body.canUseAssistant, existing.canUseAssistant),
    canViewQuotations: boolValue(req.body.canViewQuotations, existing.canViewQuotations),
    canCreateQuotations: boolValue(req.body.canCreateQuotations, existing.canCreateQuotations),
    canEditSentQuotations: boolValue(req.body.canEditSentQuotations, existing.canEditSentQuotations),
    canViewQuotationCosts: boolValue(req.body.canViewQuotationCosts, existing.canViewQuotationCosts),
    canApproveQuotationDiscounts: boolValue(req.body.canApproveQuotationDiscounts, existing.canApproveQuotationDiscounts),
    canSendQuotations: boolValue(req.body.canSendQuotations, existing.canSendQuotations),
    canAcceptQuotations: boolValue(req.body.canAcceptQuotations, existing.canAcceptQuotations),
    canConvertQuotations: boolValue(req.body.canConvertQuotations, existing.canConvertQuotations),
    canRecordQuotationPayments: boolValue(req.body.canRecordQuotationPayments, existing.canRecordQuotationPayments),
    canArchiveQuotations: boolValue(req.body.canArchiveQuotations, existing.canArchiveQuotations),
    canDeleteQuotationDrafts: boolValue(req.body.canDeleteQuotationDrafts, existing.canDeleteQuotationDrafts),
    isActive: nextIsActive,
  };
  if (!canManageAccount(req.user, data)) return staffAccessDenied(res);
  if (pin !== undefined) data.pin = pin ? await bcrypt.hash(pin, 10) : null;
  let staff;
  try {
    staff = await prisma.staffMember.update({
      where: { id: existing.id, ...(req.user.staffId ? { updatedAt: existing.updatedAt } : {}) },
      data, select: SAFE_STAFF_SELECT,
    });
  } catch (error) {
    if (req.user.staffId && error.code === "P2025") return res.status(409).json({ error: "Staff access changed. Refresh and try again." });
    throw error;
  }

  if (!staff.isActive) {
    await prisma.pushSubscription.updateMany({ where: { shopId, staffId: staff.id, isActive: true }, data: { isActive: false } });
  }

  req.audit = { action: "staff.update", resourceType: "staff", resourceId: staff.id };
  res.json({ staff });
});

const remove = asyncHandler(async (req, res) => {
  const shopId = await getShopIdForUser(req.user);
  const existing = await prisma.staffMember.findFirst({ where: { id: req.params.id, shopId } });
  if (!existing) return res.status(404).json({ error: "Staff member not found" });
  if (!canManageAccount(req.user, existing)) return staffAccessDenied(res);
  if (existing.isActive) {
    return res.status(409).json({ error: "Deactivate this staff member before removing their login", code: "STAFF_MUST_BE_INACTIVE" });
  }

  const removal = await prisma.staffMember.updateMany({
    where: { id: existing.id, shopId, isActive: false, ...(req.user.staffId ? { updatedAt: existing.updatedAt } : {}) },
    data: { phone: null, pin: null, sessionVersion: { increment: 1 }, isActive: false },
  });
  if (!removal.count) {
    const current = await prisma.staffMember.findFirst({ where: { id: existing.id, shopId }, select: { isActive: true } });
    if (!current) return res.status(404).json({ error: "Staff member not found" });
    if (req.user.staffId && !current.isActive) return res.status(409).json({ error: "Staff access changed. Refresh and try again." });
    return res.status(409).json({ error: "Deactivate this staff member before removing their login", code: "STAFF_MUST_BE_INACTIVE" });
  }
  const staff = await prisma.staffMember.findFirst({ where: { id: existing.id, shopId }, select: SAFE_STAFF_SELECT });
  await prisma.pushSubscription.updateMany({ where: { shopId, staffId: staff.id, isActive: true }, data: { isActive: false } });

  req.audit = { action: "staff.remove_login", resourceType: "staff", resourceId: staff.id };
  res.json({ staff });
});

module.exports = { list, create, update, remove };
