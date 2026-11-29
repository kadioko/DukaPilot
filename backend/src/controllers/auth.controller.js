const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { performance } = require("node:perf_hooks");
const prisma = require("../lib/prisma");
const { recordRequestPhase } = require("../middleware/requestDiagnostics");
const { issueOtp, verifyOtp, isOtpChannelConfigured, normalizeDeliveryChannel } = require("../services/otp.service");
const { activePlan, canUseFeature, featureSnapshot } = require("../lib/entitlements");
const { normalizePhone, phoneLookupValues, isValidPhone } = require("../lib/phone");

const VALID_ROLES = new Set(["MERCHANT", "SUPPLIER"]);
const VALID_LANGUAGES = new Set(["en", "sw"]);
const VALID_SHOP_CATEGORIES = new Set(["grocery", "pharmacy", "beauty", "bar", "restaurant", "hardware", "electronics", "clothing", "livestock", "farm", "general"]);

// Access token: 1 hour. Refresh token: 30 days.
const ACCESS_TOKEN_EXPIRY = "1h";
const REFRESH_TOKEN_EXPIRY = "30d";
const REFRESH_TOKEN_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;

function asyncHandler(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function normalizeText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeAttribution(value) {
  const source = value && typeof value === "object" ? value : {};
  const clean = (field) => normalizeText(source[field]).slice(0, 120) || null;
  return {
    acquisitionSource: clean("source"),
    acquisitionMedium: clean("medium"),
    acquisitionCampaign: clean("campaign"),
    acquisitionContent: clean("content"),
  };
}

function normalizeReferralCode(value) {
  const code = normalizeText(value).toUpperCase();
  return /^DP-[A-Z0-9-]{8,80}$/.test(code) ? code : "";
}

function validatePhone(phone) {
  return isValidPhone(phone);
}

function validatePin(pin) {
  return /^\d{4,8}$/.test(pin);
}

function findByPhone(model, rawPhone) {
  const phone = normalizePhone(rawPhone);
  if (typeof model.findFirst === "function") {
    return model.findFirst({ where: { phone: { in: phoneLookupValues(rawPhone) } } });
  }
  // Keeps minimal test doubles and older integrations compatible.
  return model.findUnique({ where: { phone } });
}

async function findPhoneCandidates(model, rawPhone, include, extraWhere = {}) {
  const where = { phone: { in: phoneLookupValues(rawPhone) }, ...extraWhere };
  if (typeof model.findMany === "function") {
    return model.findMany({ where, ...(include ? { include } : {}), take: 2 });
  }
  const match = typeof model.findFirst === "function"
    ? await model.findFirst({ where, ...(include ? { include } : {}) })
    : await findByPhone(model, rawPhone);
  return match ? [match] : [];
}

// Registration creates a user plus a tenant-owned record. Keep those writes
// together so a failed nested shop/referral write cannot leave an orphaned user.
function withTransaction(work) {
  return typeof prisma.$transaction === "function" ? prisma.$transaction(work) : work(prisma);
}

function getCookieOptions(maxAge) {
  const secure = process.env.NODE_ENV === "production";
  return {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge,
  };
}

function setCookie(res, name, value, maxAge) {
  const options = getCookieOptions(maxAge);
  const cookie = [
    `${name}=${encodeURIComponent(value)}`,
    `Max-Age=${Math.floor(options.maxAge / 1000)}`,
    `Path=${options.path}`,
    `SameSite=${options.sameSite}`,
    options.httpOnly ? "HttpOnly" : "",
    options.secure ? "Secure" : "",
  ].filter(Boolean).join("; ");
  const existing = res.getHeader("Set-Cookie");
  const cookies = Array.isArray(existing) ? existing : existing ? [existing] : [];
  res.setHeader("Set-Cookie", [...cookies, cookie]);
}

function clearCookie(res, name) {
  const options = getCookieOptions(0);
  const cookie = [
    `${name}=`,
    "Max-Age=0",
    `Path=${options.path}`,
    `SameSite=${options.sameSite}`,
    options.httpOnly ? "HttpOnly" : "",
    options.secure ? "Secure" : "",
  ].filter(Boolean).join("; ");
  const existing = res.getHeader("Set-Cookie");
  const cookies = Array.isArray(existing) ? existing : existing ? [existing] : [];
  res.setHeader("Set-Cookie", [...cookies, cookie]);
}

function setAuthCookies(res, accessToken, refreshToken) {
  setCookie(res, "dukapilot_token", accessToken, 60 * 60 * 1000); // 1h
  setCookie(res, "dukapilot_refresh", refreshToken, REFRESH_TOKEN_EXPIRY_MS); // 30d
  clearCookie(res, "dukaos_token");
  clearCookie(res, "dukaos_refresh");
}

function clearAuthCookies(res) {
  clearCookie(res, "dukapilot_token");
  clearCookie(res, "dukapilot_refresh");
  clearCookie(res, "dukaos_token");
  clearCookie(res, "dukaos_refresh");
}

// Legacy alias for code that only sets one cookie
function setAuthCookie(res, token) {
  setAuthCookies(res, token, token);
}

function clearAuthCookie(res) {
  clearAuthCookies(res);
}

function staffPermissions(staff) {
  if (!staff) return null;
  return {
    canSell: Boolean(staff.canSell),
    canManageStock: Boolean(staff.canManageStock),
    canViewStock: Boolean(staff.canViewStock),
    canViewSalePrices: Boolean(staff.canViewSalePrices),
    canCorrectStock: Boolean(staff.canCorrectStock),
    canManageFarm: Boolean(staff.canManageFarm),
    canManageStaff: Boolean(staff.canManageStaff),
    canViewReports: Boolean(staff.canViewReports),
    canRecordExpenses: Boolean(staff.canRecordExpenses),
    canManageExpenseSchedules: Boolean(staff.canManageExpenseSchedules),
    canManageCashSessions: Boolean(staff.canManageCashSessions),
    canUseAssistant: Boolean(staff.canUseAssistant),
    canViewQuotations: Boolean(staff.canViewQuotations),
    canCreateQuotations: Boolean(staff.canCreateQuotations),
    canEditSentQuotations: Boolean(staff.canEditSentQuotations),
    canViewQuotationCosts: Boolean(staff.canViewQuotationCosts),
    canApproveQuotationDiscounts: Boolean(staff.canApproveQuotationDiscounts),
    canSendQuotations: Boolean(staff.canSendQuotations),
    canAcceptQuotations: Boolean(staff.canAcceptQuotations),
    canConvertQuotations: Boolean(staff.canConvertQuotations),
    canRecordQuotationPayments: Boolean(staff.canRecordQuotationPayments),
    canArchiveQuotations: Boolean(staff.canArchiveQuotations),
    canDeleteQuotationDrafts: Boolean(staff.canDeleteQuotationDrafts),
  };
}

function issueAccessToken(user, staff = null) {
  return jwt.sign(
    {
      userId: user.id,
      phone: staff?.phone || user.phone,
      role: staff ? "MERCHANT" : user.role,
      accountRole: user.role,
      staffId: staff?.id,
      staffRole: staff?.role,
      sessionVersion: staff?.sessionVersion ?? user.sessionVersion,
      permissions: staffPermissions(staff),
    },
    process.env.JWT_SECRET,
    { expiresIn: ACCESS_TOKEN_EXPIRY }
  );
}

function issueRefreshToken(user, staff = null) {
  return jwt.sign(
    { userId: user.id, staffId: staff?.id, sessionVersion: staff?.sessionVersion ?? user.sessionVersion, type: "refresh" },
    process.env.JWT_SECRET,
    { expiresIn: REFRESH_TOKEN_EXPIRY }
  );
}

// Keep legacy issueToken for any other callers
function issueToken(user) {
  return issueAccessToken(user);
}

const register = asyncHandler(async (req, res) => {
  const phone = normalizePhone(req.body.phone);
  const pin = String(req.body.pin || "").trim();
  const name = normalizeText(req.body.name);
  const role = normalizeText(req.body.role || "MERCHANT").toUpperCase();
  const shopName = normalizeText(req.body.shopName);
  const shopLocation = normalizeText(req.body.shopLocation);
  const shopCategory = normalizeText(req.body.shopCategory).toLowerCase();
  const shopDistrict = normalizeText(req.body.shopDistrict);
  const attribution = normalizeAttribution(req.body.acquisition);
  const referralCode = normalizeReferralCode(req.body.referralCode);
  const language = normalizeText(req.body.language).toLowerCase() || "sw";

  if (!phone || !pin || !name) {
    return res.status(400).json({ error: "Phone, PIN, and name are required" });
  }

  if (!validatePhone(phone)) {
    return res.status(400).json({ error: "Enter a valid phone number" });
  }

  if (!validatePin(pin)) {
    return res.status(400).json({ error: "PIN must be 4 to 8 digits" });
  }

  if (!VALID_ROLES.has(role)) {
    return res.status(400).json({ error: "Invalid role selected" });
  }
  if (!VALID_LANGUAGES.has(language)) return res.status(400).json({ error: "Language must be 'en' or 'sw'" });

  if (role === "MERCHANT" && shopCategory && !VALID_SHOP_CATEGORIES.has(shopCategory)) {
    return res.status(400).json({ error: "Choose a valid business category" });
  }

  const [existing, existingStaff] = await Promise.all([
    findByPhone(prisma.user, req.body.phone),
    findByPhone(prisma.staffMember, req.body.phone),
  ]);
  if (existing || existingStaff) {
    return res.status(409).json({ error: "Phone number already registered" });
  }

  const hashedPin = await bcrypt.hash(pin, 10);

  const { user, referrerShop } = await withTransaction(async (tx) => {
    let resolvedReferrer = null;
    if (role === "MERCHANT" && referralCode) {
      resolvedReferrer = await tx.shop.findUnique({
        where: { referralCode },
        select: { id: true, referralCode: true },
      });
      if (!resolvedReferrer) {
        throw Object.assign(new Error("This referral link is no longer valid. Ask your friend to share it again."), { status: 400 });
      }
    }

    const createdUser = await tx.user.create({
      data: {
        phone,
        pin: hashedPin,
        name,
        role,
        language,
      },
    });

    if (role === "MERCHANT") {
      const trialEndsAt = new Date();
      trialEndsAt.setDate(trialEndsAt.getDate() + 14);

      await tx.shop.create({
        data: {
          name: shopName || `${name}'s Business`,
          location: shopLocation || "Dar es Salaam",
          district: shopDistrict || null,
          category: shopCategory || "general",
          trialEndsAt,
          userId: createdUser.id,
          referralCode: `DP-U-${createdUser.id.toUpperCase()}`,
          ...attribution,
          ...(resolvedReferrer ? {
            referralReceived: {
              create: {
                referrerShopId: resolvedReferrer.id,
                referralCode: resolvedReferrer.referralCode,
              },
            },
          } : {}),
        },
      });
    }

    if (role === "SUPPLIER") {
      await tx.supplier.create({
        data: {
          name,
          phone,
          userId: createdUser.id,
        },
      });
    }

    return { user: createdUser, referrerShop: resolvedReferrer };
  });

  const accessToken = issueAccessToken(user);
  const refreshToken = issueRefreshToken(user);
  const profile = await getProfile(user.id);
  setAuthCookies(res, accessToken, refreshToken);
  req.audit = {
    action: "auth.register",
    resourceType: "user",
    resourceId: user.id,
    metadata: {
      role: user.role,
      referralCode: referrerShop?.referralCode || null,
      referrerShopId: referrerShop?.id || null,
    },
  };
  res.status(201).json({ user: profile });
});

const login = asyncHandler(async (req, res) => {
  const { recordLoginFailure } = require("../services/loginFailure.service");
  const phone = normalizePhone(req.body.phone);
  const pin = String(req.body.pin || "").trim();
  const language = normalizeText(req.body.language).toLowerCase();

  if (!phone || !pin) {
    return res.status(400).json({ error: "Phone and PIN required" });
  }

  if (!validatePhone(phone)) {
    return res.status(400).json({ error: "Enter a valid phone number" });
  }

  if (!validatePin(pin)) {
    return res.status(400).json({ error: "PIN must be 4 to 8 digits" });
  }
  if (language && !VALID_LANGUAGES.has(language)) return res.status(400).json({ error: "Language must be 'en' or 'sw'" });

  const [users, staffMatches] = await Promise.all([
    findPhoneCandidates(prisma.user, req.body.phone),
    findPhoneCandidates(prisma.staffMember, req.body.phone, { shop: { include: { user: true, parentShop: { include: { user: true } } } } }, { isActive: true, pin: { not: null } }),
  ]);
  if (users.length + staffMatches.length > 1) {
    return res.status(409).json({ error: "This phone number needs account review. Contact DukaPilot support.", code: "PHONE_ACCOUNT_CONFLICT" });
  }
  const user = users[0] || null;
  let staff = null;
  let accountUser = user;

  if (user) {
    const match = await bcrypt.compare(pin, user.pin);
    if (!match) {
      recordLoginFailure("INVALID_PIN");
      return res.status(401).json({ error: "Invalid phone or PIN" });
    }
  } else {
    staff = staffMatches[0] || null;
    if (!staff) {
      const unavailableStaff = await findByPhone(prisma.staffMember, req.body.phone);
      if (unavailableStaff) {
        recordLoginFailure("STAFF_UNAVAILABLE");
        return res.status(401).json({ error: "Invalid phone or PIN" });
      }
      recordLoginFailure("ACCOUNT_NOT_FOUND");
      return res.status(404).json({ error: "No account found for this phone number", code: "ACCOUNT_NOT_FOUND" });
    }
    if (!staff.isActive || !staff.pin) {
      recordLoginFailure("STAFF_UNAVAILABLE");
      return res.status(401).json({ error: "Invalid phone or PIN" });
    }
    const match = await bcrypt.compare(pin, staff.pin);
    if (!match) {
      recordLoginFailure("INVALID_PIN");
      return res.status(401).json({ error: "Invalid phone or PIN" });
    }
    if (!activePlan(staff.shop)) {
      return res.status(402).json({ error: "Subscription required", code: "SUBSCRIPTION_REQUIRED" });
    }
    if (!canUseFeature(staff.shop, "STAFF")) {
      return res.status(403).json({ error: "Staff login requires DukaPilot Pro", code: "PLAN_UPGRADE_REQUIRED" });
    }
    accountUser = staff.shop.user || staff.shop.parentShop?.user;
    if (!accountUser) return res.status(401).json({ error: "Staff account owner not found" });
  }

  if (language) {
    if (staff) await prisma.staffMember.update({ where: { id: staff.id }, data: { language } });
    else await prisma.user.update({ where: { id: user.id }, data: { language } });
  }
  const accessToken = issueAccessToken(accountUser, staff);
  const refreshToken = issueRefreshToken(accountUser, staff);
  const profile = staff ? await getStaffProfile(staff.id) : await getProfile(accountUser.id);
  setAuthCookies(res, accessToken, refreshToken);
  req.audit = { action: "auth.login", resourceType: staff ? "staff" : "user", resourceId: staff?.id || accountUser.id, metadata: { role: staff ? "MERCHANT" : accountUser.role, accountRole: accountUser.role, staffRole: staff?.role } };
  res.json({ user: profile });
});

const me = asyncHandler(async (req, res) => {
  const profileLookupStartedAt = performance.now();
  const profile = req.user.staffId ? await getStaffProfile(req.user.staffId) : await getProfile(req.user.userId);
  recordRequestPhase(req, "auth.profileLookup", performance.now() - profileLookupStartedAt);
  if (!profile) return res.status(404).json({ error: "User not found" });
  if (!req.user.staffId && profile.shop && req.user.resolvedShopId && req.user.resolvedShopId !== profile.shop.id) {
    profile.businessShopId = profile.shop.id;
    const branchProfileStartedAt = performance.now();
    profile.shop = await prisma.shop.findUnique({ where: { id: req.user.resolvedShopId }, select: { id: true, name: true, location: true, district: true, category: true, parentShopId: true, isActive: true, isCatalogPublished: true, productNameCase: true } });
    recordRequestPhase(req, "auth.branchProfileLookup", performance.now() - branchProfileStartedAt);
  }
  res.json({ user: profile });
});

const updateLanguage = asyncHandler(async (req, res) => {
  const language = normalizeText(req.body.language).toLowerCase();

  if (!VALID_LANGUAGES.has(language)) {
    return res.status(400).json({ error: "Language must be 'en' or 'sw'" });
  }

  if (req.user.staffId) {
    await prisma.staffMember.update({ where: { id: req.user.staffId }, data: { language } });
  } else {
    await prisma.user.update({ where: { id: req.user.userId }, data: { language } });
  }
  req.audit = { action: "auth.language.update", resourceType: req.user.staffId ? "staff" : "user", resourceId: req.user.staffId || req.user.userId, metadata: { language } };
  res.json({ message: "Language updated" });
});

const logout = asyncHandler(async (req, res) => {
  clearAuthCookies(res);
  req.audit = { action: "auth.logout", resourceType: "session", resourceId: req.user?.userId || null };
  res.json({ message: "Logged out" });
});

// POST /api/auth/refresh — issue new access token from refresh token cookie or body
const refresh = asyncHandler(async (req, res) => {
  const cookieHeader = req.headers.cookie || "";
  const cookies = Object.fromEntries(
    cookieHeader.split(";").map((p) => {
      const idx = p.indexOf("=");
      return idx >= 0 ? [p.slice(0, idx).trim(), decodeURIComponent(p.slice(idx + 1))] : [p.trim(), ""];
    })
  );

  const refreshToken = cookies.dukapilot_refresh || cookies.dukaos_refresh || req.body?.refreshToken;
  if (!refreshToken) return res.status(401).json({ error: "Refresh token required" });

  let payload;
  try {
    payload = jwt.verify(refreshToken, process.env.JWT_SECRET);
  } catch {
    return res.status(401).json({ error: "Invalid or expired refresh token" });
  }

  if (payload.type !== "refresh") {
    return res.status(401).json({ error: "Invalid token type" });
  }

  const user = await prisma.user.findUnique({ where: { id: payload.userId } });
  if (!user) return res.status(401).json({ error: "User not found" });

  let staff = null;
  if (payload.staffId) {
    staff = await prisma.staffMember.findFirst({ where: { id: payload.staffId, isActive: true } });
    if (!staff) return res.status(401).json({ error: "Staff access expired" });
  }
  const currentSessionVersion = staff?.sessionVersion ?? user.sessionVersion;
  if (payload.sessionVersion !== currentSessionVersion) return res.status(401).json({ error: "Session expired" });

  const newAccessToken = issueAccessToken(user, staff);
  setCookie(res, "dukapilot_token", newAccessToken, 60 * 60 * 1000);
  clearCookie(res, "dukaos_token");
  res.json({ message: "Session refreshed" });
});

// POST /api/auth/otp/request — send OTP to phone for PIN recovery
const requestOtp = asyncHandler(async (req, res) => {
  const phone = normalizePhone(req.body.phone);
  const channel = normalizeDeliveryChannel(req.body.channel);

  if (!validatePhone(phone)) {
    return res.status(400).json({ error: "Enter a valid phone number" });
  }
  if (!channel) {
    return res.status(400).json({ error: "Choose SMS or WhatsApp for PIN recovery." });
  }
  if (process.env.NODE_ENV === "production" && !isOtpChannelConfigured(channel)) {
    return res.status(503).json({ error: `${channel === "WHATSAPP" ? "WhatsApp" : "SMS"} PIN recovery is temporarily unavailable. Contact DukaPilot support on WhatsApp.` });
  }

  const [users, staffMembers] = await Promise.all([
    findPhoneCandidates(prisma.user, req.body.phone),
    findPhoneCandidates(prisma.staffMember, req.body.phone, undefined, { isActive: true, pin: { not: null } }),
  ]);
  // Don't reveal whether phone exists — always return success
  if (users.length + staffMembers.length === 1 && (users[0] || staffMembers[0]?.isActive)) {
    try {
      await issueOtp(phone, channel);
    } catch (err) {
      console.error("OTP send error:", err.message);
      // Don't expose internal error to client
    }
  }

  res.json({ message: "If this number is registered, an OTP has been sent.", channel });
});

// This exposes provider availability only, never account information. The
// sign-in screen uses it to avoid offering a channel that is not live yet.
const otpChannels = (_req, res) => {
  res.json({ sms: isOtpChannelConfigured("SMS"), whatsapp: isOtpChannelConfigured("WHATSAPP") });
};

// POST /api/auth/otp/verify-reset — verify OTP and reset PIN
const verifyOtpAndResetPin = asyncHandler(async (req, res) => {
  const phone = normalizePhone(req.body.phone);
  const code = String(req.body.code || "").trim();
  const newPin = String(req.body.newPin || "").trim();

  if (!phone || !code || !newPin) {
    return res.status(400).json({ error: "phone, code, and newPin are required" });
  }

  if (!validatePhone(phone)) {
    return res.status(400).json({ error: "Enter a valid phone number" });
  }

  if (!validatePin(newPin)) {
    return res.status(400).json({ error: "New PIN must be 4 to 8 digits" });
  }

  // OTP checks are persisted so resets work after restarts and across replicas.
  try {
    await verifyOtp(phone, code);
  } catch (err) {
    return res.status(err.status || 400).json({ error: err.message || "Invalid or expired OTP" });
  }

  const hashedPin = await bcrypt.hash(newPin, 10);
  const [users, staffMembers] = await Promise.all([
    findPhoneCandidates(prisma.user, req.body.phone),
    findPhoneCandidates(prisma.staffMember, req.body.phone, undefined, { isActive: true, pin: { not: null } }),
  ]);
  if (users.length + staffMembers.length > 1) return res.status(409).json({ error: "This phone number needs account review. Contact DukaPilot support.", code: "PHONE_ACCOUNT_CONFLICT" });
  const user = users[0] || null;
  const staff = staffMembers[0] || null;
  if (user) {
    await prisma.user.update({ where: { id: user.id }, data: { pin: hashedPin, sessionVersion: { increment: 1 } } });
  } else if (staff?.isActive) {
    await prisma.staffMember.update({ where: { id: staff.id }, data: { pin: hashedPin, sessionVersion: { increment: 1 } } });
  } else {
    return res.status(404).json({ error: "User not found" });
  }

  req.audit = { action: "auth.pin.resetViaOtp", resourceType: user ? "user" : "staff", resourceId: user?.id || staff.id };
  res.json({ message: "PIN reset successfully. You can now log in with your new PIN." });
});

async function getProfile(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      phone: true,
      name: true,
      role: true,
      language: true,
      shop: { select: { id: true, name: true, location: true, district: true, category: true, plan: true, trialEndsAt: true, subscriptionEndsAt: true, isActive: true, isCatalogPublished: true, hiddenMenuItems: true, referralCode: true, productNameCase: true } },
      supplier: { select: { id: true, name: true, phone: true, address: true } },
      createdAt: true,
    },
  });
  if (!user) return user;
  const withFeatures = user.shop ? { ...user, features: featureSnapshot(user.shop) } : user;
  if (user.supplier || user.role !== "ADMIN") return withFeatures;

  const userDigits = String(user.phone || "").replace(/\D/g, "");
  const suppliers = await prisma.supplier.findMany({
    select: { id: true, name: true, phone: true, address: true },
    take: 500,
  });
  const supplier = suppliers.find((item) => {
    const supplierDigits = String(item.phone || "").replace(/\D/g, "");
    return supplierDigits && (supplierDigits === userDigits || supplierDigits.endsWith(userDigits.slice(-9)) || userDigits.endsWith(supplierDigits.slice(-9)));
  });

  return supplier ? { ...withFeatures, supplier } : withFeatures;
}

async function getStaffProfile(staffId) {
  const staff = await prisma.staffMember.findUnique({
    where: { id: staffId },
    include: {
      shop: {
        select: {
          id: true,
          name: true,
          location: true,
          district: true,
          category: true,
          plan: true,
          trialEndsAt: true,
          subscriptionEndsAt: true,
          isActive: true,
          isCatalogPublished: true,
          hiddenMenuItems: true,
          productNameCase: true,
          user: { select: { id: true, phone: true, name: true, role: true, language: true, createdAt: true } },
          parentShop: {
            select: {
              plan: true,
              trialEndsAt: true,
              subscriptionEndsAt: true,
              isActive: true,
              user: { select: { id: true, phone: true, name: true, role: true, language: true, createdAt: true } },
            },
          },
        },
      },
    },
  });
  if (!staff || !staff.isActive) return null;
  staff.shop.user = staff.shop.user || staff.shop.parentShop?.user;
  if (!staff.shop.user) return null;
  return {
    id: staff.shop.user.id,
    phone: staff.phone || staff.shop.user.phone,
    name: staff.name,
    role: "MERCHANT",
    accountRole: staff.shop.user.role,
    language: staff.language || staff.shop.user.language,
    shop: {
      id: staff.shop.id,
      name: staff.shop.name,
      location: staff.shop.location,
      district: staff.shop.district,
      category: staff.shop.category,
      hiddenMenuItems: staff.shop.hiddenMenuItems,
      productNameCase: staff.shop.productNameCase,
    },
    staff: {
      id: staff.id,
      name: staff.name,
      role: staff.role,
      permissions: staffPermissions(staff),
    },
    features: featureSnapshot(staff.shop.parentShop || staff.shop),
    createdAt: staff.shop.user.createdAt,
  };
}

module.exports = { register, login, me, updateLanguage, logout, refresh, requestOtp, otpChannels, verifyOtpAndResetPin, issueToken, setAuthCookie, clearAuthCookie, staffPermissions };
