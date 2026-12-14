const prisma = require("../lib/prisma");
const bcrypt = require("bcryptjs");
const { getNextSmsMonitoring } = require("../services/nextsms-monitor.service");
const { verifyCoexistenceOnboarding, isMetaCoexistenceConfigured } = require("../services/meta-whatsapp-coexistence.service");

function listPagination(query, defaultLimit = 25) {
  const limit = Math.max(1, Math.min(100, Number.parseInt(query.limit, 10) || defaultLimit));
  const requestedPage = Math.max(1, Number.parseInt(query.page, 10) || 1);
  return { limit, requestedPage };
}

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

const overview = asyncHandler(async (req, res) => {
  const [
    users,
    merchants,
    suppliers,
    admins,
    shops,
    products,
    sales,
    orders,
    debts,
    expenses,
    auditLogs,
    recentPayments,
    onboardingRows,
    contactedShops,
    shopsWithNotes,
    recentlyContactedShops,
    marketingEvents,
    attributedShops,
    pushDeliveries,
    activePushDevices,
    shortcutEvents,
    merchantMetrics,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { role: "MERCHANT" } }),
    prisma.user.count({ where: { role: "SUPPLIER" } }),
    prisma.user.count({ where: { role: "ADMIN" } }),
    prisma.shop.count(),
    prisma.product.count({ where: { isActive: true } }),
    prisma.sale.count({ where: { status: "COMPLETED" } }),
    prisma.order.count(),
    prisma.debt.count(),
    prisma.expense.count(),
    prisma.auditLog.count(),
    prisma.subscriptionPayment.count({ where: { status: "CONFIRMED", shop: { isDemo: false }, paidAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } } }),
    prisma.shop.groupBy({ by: ["onboardingStatus"], _count: { id: true } }),
    prisma.shop.count({ where: { lastContactedAt: { not: null } } }),
    prisma.shop.count({ where: { followUpNotes: { not: null } } }),
    prisma.shop.count({ where: { lastContactedAt: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } } }),
    prisma.marketingEvent.groupBy({
      by: ["eventName"],
      where: { createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
      _count: { id: true },
    }),
    prisma.shop.findMany({
      where: { acquisitionSource: { not: null } },
      select: {
        acquisitionSource: true,
        products: { select: { id: true }, take: 10 },
        sales: { select: { id: true }, take: 10 },
      },
    }),
    prisma.pushDelivery.groupBy({
      by: ["status"],
      where: { createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
      _count: { id: true },
    }),
    prisma.pushSubscription.count({ where: { isActive: true } }),
    prisma.appUsageEvent.groupBy({
      by: ["action"],
      where: { eventName: "android_shortcut_opened", createdAt: { gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } },
      _count: { id: true },
    }),
    require("../services/merchantMetrics.service").merchantMetrics(prisma),
  ]);
  const paidShops = merchantMetrics.activePaid;
  const onboardingByStatus = Object.fromEntries(onboardingRows.map((row) => [row.onboardingStatus, row._count.id]));
  const eventsByName = Object.fromEntries(marketingEvents.map((row) => [row.eventName, row._count.id]));
  const deliveriesByStatus = Object.fromEntries(pushDeliveries.map((row) => [row.status, row._count.id]));
  const sourceSummary = Object.values(attributedShops.reduce((sources, shop) => {
    const source = shop.acquisitionSource || "direct";
    const current = sources[source] || { source, registrations: 0, activated: 0 };
    current.registrations += 1;
    if (shop.products.length >= 10 && shop.sales.length >= 10) current.activated += 1;
    sources[source] = current;
    return sources;
  }, {})).sort((a, b) => b.registrations - a.registrations).slice(0, 6);

  res.json({
    summary: { users, merchants, suppliers, admins, shops, products, sales, orders, debts, expenses, paidShops, auditLogs },
    merchantMetrics,
    launchAnalytics: {
      registrations: users,
      merchantShops: shops,
      firstProductProgress: products,
      firstSaleProgress: sales,
      firstDebtProgress: debts,
      expenseTrackingProgress: expenses,
      paidShops,
      paymentsConfirmed7d: recentPayments,
    },
    onboardingAnalytics: {
      totalShops: shops,
      new: onboardingByStatus.NEW || 0,
      contacted: onboardingByStatus.CONTACTED || 0,
      needsHelp: onboardingByStatus.NEEDS_HELP || 0,
      setupDone: onboardingByStatus.SETUP_DONE || 0,
      activated: onboardingByStatus.ACTIVATED || 0,
      paid: onboardingByStatus.PAID || 0,
      converted: onboardingByStatus.CONVERTED || 0,
      churnRisk: onboardingByStatus.CHURN_RISK || 0,
      contactedShops,
      shopsWithNotes,
      recentlyContactedShops,
      followUpCoverage: shops ? Math.round((contactedShops / shops) * 100) : 0,
      noteCoverage: shops ? Math.round((shopsWithNotes / shops) * 100) : 0,
    },
    marketingAnalytics: {
      storeClicks30d: eventsByName.store_click || 0,
      signupsStarted30d: eventsByName.signup_started || 0,
      trialsStarted30d: eventsByName.trial_started || 0,
      whatsappStarted30d: eventsByName.whatsapp_started || 0,
      topSources: sourceSummary,
    },
    pushAnalytics: {
      activeDevices: activePushDevices,
      queued: deliveriesByStatus.QUEUED || 0,
      retrying: deliveriesByStatus.RETRYING || 0,
      sent30d: deliveriesByStatus.SENT || 0,
      failed30d: deliveriesByStatus.FAILED || 0,
      shortcuts30d: shortcutEvents.map((row) => ({ action: row.action || "unknown", count: row._count.id })),
    },
  });
});

const listUsers = asyncHandler(async (req, res) => {
  const { limit, requestedPage } = listPagination(req.query);
  const search = String(req.query.search || "").trim().slice(0, 120);
  const role = String(req.query.role || "ALL").trim().toUpperCase();
  if (!["ALL", "ADMIN", "MERCHANT", "SUPPLIER"].includes(role)) {
    return res.status(400).json({ error: "Invalid user role filter" });
  }
  const where = {
    ...(role === "ALL" ? {} : { role }),
    ...(search ? { OR: [
      { name: { contains: search, mode: "insensitive" } },
      { phone: { contains: search } },
      { shop: { is: { name: { contains: search, mode: "insensitive" } } } },
      { supplier: { is: { name: { contains: search, mode: "insensitive" } } } },
    ] } : {}),
  };
  const total = await prisma.user.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(requestedPage, totalPages);
  const users = await prisma.user.findMany({
    where,
    select: {
      id: true,
      phone: true,
      name: true,
      role: true,
      language: true,
      createdAt: true,
      shop: { select: { id: true, name: true } },
      supplier: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    skip: (page - 1) * limit,
  });

  res.json({ users, total, page, limit, totalPages });
});

const listAuditLogs = asyncHandler(async (req, res) => {
  const { action, resourceType, userId } = req.query;
  const { limit, requestedPage } = listPagination(req.query, 50);
  const search = String(req.query.search || "").trim().slice(0, 120);
  const where = {};
  if (action) where.action = String(action);
  if (resourceType) where.resourceType = String(resourceType);
  if (userId) where.userId = String(userId);
  if (search) where.OR = [
    { action: { contains: search, mode: "insensitive" } },
    { resourceType: { contains: search, mode: "insensitive" } },
    { resourceId: { contains: search, mode: "insensitive" } },
    { path: { contains: search, mode: "insensitive" } },
    { method: { contains: search, mode: "insensitive" } },
    { user: { is: { name: { contains: search, mode: "insensitive" } } } },
    { user: { is: { phone: { contains: search } } } },
  ];

  const total = await prisma.auditLog.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(requestedPage, totalPages);
  const logs = await prisma.auditLog.findMany({
    where,
    include: {
      user: {
        select: { id: true, name: true, phone: true, role: true },
      },
    },
    orderBy: { createdAt: "desc" },
    take: limit,
    skip: (page - 1) * limit,
  });

  res.json({ logs, total, page, limit, totalPages });
});

const deleteUser = asyncHandler(async (req, res) => {
  const { userId } = req.params;

  if (userId === req.user.userId) {
    return res.status(400).json({ error: "You cannot delete your own admin account" });
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      phone: true,
      name: true,
      role: true,
      shop: { select: { id: true, name: true } },
      supplier: { select: { id: true, name: true } },
    },
  });
  if (!user) return res.status(404).json({ error: "User not found" });

  if (user.role === "ADMIN") {
    const adminCount = await prisma.user.count({ where: { role: "ADMIN" } });
    if (adminCount <= 1) {
      return res.status(400).json({ error: "You cannot delete the last admin account" });
    }
  }

  if (user.shop) {
    await require("../services/accountDeletion.service").anonymizeMerchantAccount(userId);
  } else {
    await prisma.user.delete({ where: { id: userId } });
  }

  req.audit = {
    action: "admin.user.delete",
    resourceType: "user",
    resourceId: userId,
    metadata: {
      adminId: req.user.userId,
      deletedUser: {
        phone: user.phone,
        role: user.role,
        shopId: user.shop?.id || null,
        supplierId: user.supplier?.id || null,
      },
    },
  };

  res.json({ message: user.shop ? "Merchant account access removed and personal data anonymized" : "User removed", deletedUser: user });
});

// Admin: reset a user's PIN (requires new PIN in body)
const resetUserPin = asyncHandler(async (req, res) => {
  const { userId } = req.params;
  const newPin = String(req.body.newPin || "").trim();

  if (!/^\d{4,8}$/.test(newPin)) {
    return res.status(400).json({ error: "New PIN must be 4 to 8 digits" });
  }

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) return res.status(404).json({ error: "User not found" });

  const hashedPin = await bcrypt.hash(newPin, 10);
  await prisma.user.update({ where: { id: userId }, data: { pin: hashedPin, sessionVersion: { increment: 1 } } });

  req.audit = {
    action: "admin.user.resetPin",
    resourceType: "user",
    resourceId: userId,
    metadata: { adminId: req.user.userId },
  };

  res.json({ message: "PIN reset successfully" });
});

const resetStaffPin = asyncHandler(async (req, res) => {
  const { staffId } = req.params;
  const newPin = String(req.body.newPin || "").trim();

  if (!/^\d{4,8}$/.test(newPin)) {
    return res.status(400).json({ error: "New PIN must be 4 to 8 digits" });
  }

  const staff = await prisma.staffMember.findUnique({ where: { id: staffId } });
  if (!staff) return res.status(404).json({ error: "Staff member not found" });

  const hashedPin = await bcrypt.hash(newPin, 10);
  await prisma.staffMember.update({ where: { id: staffId }, data: { pin: hashedPin, sessionVersion: { increment: 1 } } });

  req.audit = {
    action: "admin.staff.resetPin",
    resourceType: "staff",
    resourceId: staffId,
    metadata: { adminId: req.user.userId },
  };

  res.json({ message: "Staff PIN reset successfully" });
});

// Admin: find user by phone (for support lookup)
const findUserByPhone = asyncHandler(async (req, res) => {
  const phone = String(req.query.phone || "").replace(/[\s()-]/g, "").trim();
  if (!phone) return res.status(400).json({ error: "phone query parameter required" });

  const user = await prisma.user.findUnique({
    where: { phone },
    select: {
      id: true,
      phone: true,
      name: true,
      role: true,
      language: true,
      createdAt: true,
      shop: { select: { id: true, name: true, location: true, district: true, category: true } },
      supplier: { select: { id: true, name: true, phone: true } },
    },
  });

  if (!user) return res.status(404).json({ error: "User not found" });
  res.json({ user });
});

const findStaffByPhone = asyncHandler(async (req, res) => {
  const phone = String(req.query.phone || "").replace(/[\s()-]/g, "").trim();
  if (!phone) return res.status(400).json({ error: "phone query parameter required" });

  const staff = await prisma.staffMember.findFirst({
    where: { phone },
    select: {
      id: true,
      phone: true,
      name: true,
      role: true,
      isActive: true,
      createdAt: true,
      shop: { select: { id: true, name: true, user: { select: { name: true, phone: true } } } },
    },
  });

  if (!staff) return res.status(404).json({ error: "Staff member not found" });
  res.json({ staff });
});

// This route is mounted behind requireRole("ADMIN"). It deliberately exposes
// delivery metadata only: OTP contents and full recipient numbers stay private.
const smsMonitoring = asyncHandler(async (req, res) => {
  const data = await getNextSmsMonitoring({ force: req.query.refresh === "true" });
  res.json(data);
});

// The browser receives Meta's short-lived authorization code. Exchange it only
// on the server, never persist or return it, then verify the exact coexistence state.
const completeWhatsAppCoexistence = asyncHandler(async (req, res) => {
  if (!isMetaCoexistenceConfigured()) {
    return res.status(503).json({ error: "Meta coexistence is not configured on the server" });
  }

  const connection = await verifyCoexistenceOnboarding({
    code: req.body?.code,
    wabaId: req.body?.wabaId,
  });

  req.audit = {
    action: "admin.whatsapp.coexistence.complete",
    resourceType: "meta_whatsapp_connection",
    resourceId: connection.phoneNumberId || null,
    metadata: {
      wabaId: connection.wabaId || String(req.body?.wabaId || "").slice(0, 32),
      connected: connection.connected,
      platformType: connection.platformType || null,
      isOnBusinessApp: connection.isOnBusinessApp === true,
    },
  };
  res.json(connection);
});

module.exports = { overview, listUsers, listAuditLogs, deleteUser, resetUserPin, resetStaffPin, findUserByPhone, findStaffByPhone, smsMonitoring, completeWhatsAppCoexistence };
