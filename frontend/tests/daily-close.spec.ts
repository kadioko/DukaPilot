import { expect, test } from "@playwright/test";

test("an owner keeps a separate drawer while reviewing an open staff shift", async ({ page }) => {
  await page.route("**/*api/**", async (route) => {
    const url = route.request().url();
    if (url.includes("auth/me")) {
      return route.fulfill({ json: { user: { name: "Owner", role: "MERCHANT", language: "en", shop: { name: "KD Shop" }, features: { staff: true } } } });
    }
    if (url.includes("cash-sessions/current")) {
      return route.fulfill({ json: {
        session: {
          id: "owner-session",
          status: "OPEN",
          openingCash: 5000,
          openedByName: "Owner",
          openedAt: "2026-09-15T05:30:00.000Z",
          summary: { cashSales: 12000, debtCollections: 0, quotationCash: 0, cashExpenses: 0, inventoryCashOut: 0, cookingCashOut: 0, farmCashOut: 0, saleCount: 1, debtPaymentCount: 0, quotationPaymentCount: 0, expenseCount: 0, stockReceiptCount: 0, cookingCostCount: 0, farmProductionCostCount: 0, expectedCash: 17000 },
        },
        canManageAllSessions: true,
        canOpenOwnSession: true,
        sessions: [{
          id: "owner-session",
          status: "OPEN",
          openingCash: 5000,
          openedByName: "Owner",
          openedAt: "2026-09-15T05:30:00.000Z",
          summary: { cashSales: 12000, debtCollections: 0, quotationCash: 0, cashExpenses: 0, inventoryCashOut: 0, cookingCashOut: 0, farmCashOut: 0, saleCount: 1, debtPaymentCount: 0, quotationPaymentCount: 0, expenseCount: 0, stockReceiptCount: 0, cookingCostCount: 0, farmProductionCostCount: 0, expectedCash: 17000 },
        }, {
          id: "cashier-session",
          status: "OPEN",
          openingCash: 10000,
          openedByName: "Asha",
          openedAt: "2026-09-15T06:00:00.000Z",
          summary: { cashSales: 35000, debtCollections: 0, quotationCash: 0, cashExpenses: 0, inventoryCashOut: 0, cookingCashOut: 0, farmCashOut: 0, saleCount: 2, debtPaymentCount: 0, quotationPaymentCount: 0, expenseCount: 0, stockReceiptCount: 0, cookingCostCount: 0, farmProductionCostCount: 0, expectedCash: 45000 },
        }],
      } });
    }
    if (url.includes("cash-sessions/history")) return route.fulfill({ json: { sessions: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } } });
    if (url.includes("products/low-stock")) return route.fulfill({ json: { products: [] } });
    if (url.includes("subscription/status")) return route.fulfill({ json: { plan: "PRO", status: "active", isActive: true, daysLeft: 30 } });
    if (url.includes("notifications")) return route.fulfill({ json: { items: [], unreadCount: 0 } });
    return route.fulfill({ json: {} });
  });

  await page.goto("/daily-close");
  await expect(page.getByRole("heading", { name: "Your shift is in progress" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "1 team shift open" })).toBeVisible();
  await expect(page.getByText("Asha").first()).toBeVisible();

  await page.getByRole("button", { name: "Review / close" }).click();
  await expect(page.getByRole("heading", { name: "Reviewing a staff shift" })).toBeVisible();
  await expect(page.getByText("This is the staff member's drawer.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Return to my shift" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("a shift supervisor without Sell can still access only the team-shift screen", async ({ page }) => {
  await page.route("**/*api/**", async (route) => {
    const url = route.request().url();
    if (url.includes("auth/me")) {
      return route.fulfill({ json: { user: {
        name: "Neema", role: "MERCHANT", language: "en", shop: { name: "KD Shop" }, features: { staff: true },
        staff: { role: "MANAGER", permissions: { canSell: false, canManageStock: false, canManageFarm: false, canManageStaff: false, canViewReports: false, canRecordExpenses: false, canManageCashSessions: true, canUseAssistant: false, canViewQuotations: false } },
      } } });
    }
    if (url.includes("cash-sessions/current")) return route.fulfill({ json: { session: null, canManageAllSessions: true, canOpenOwnSession: false, sessions: [] } });
    if (url.includes("cash-sessions/history")) return route.fulfill({ json: { sessions: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } } });
    if (url.includes("products/low-stock")) return route.fulfill({ json: { products: [] } });
    if (url.includes("subscription/status")) return route.fulfill({ json: { plan: "PRO", status: "active", isActive: true, daysLeft: 30 } });
    if (url.includes("notifications")) return route.fulfill({ json: { items: [], unreadCount: 0 } });
    return route.fulfill({ json: {} });
  });

  await page.goto("/daily-close");
  await expect(page.getByRole("link", { name: "Daily Close" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sales" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Team shift supervision" })).toBeVisible();
});

test("a lost close response is verified against the saved shift", async ({ page }) => {
  let closed = false;
  const summary = { cashSales: 0, debtCollections: 0, quotationCash: 0, cashRefunds: 0, cashRefundCount: 0, cashExpenses: 0, inventoryCashOut: 0, cookingCashOut: 0, farmCashOut: 0, saleCount: 0, debtPaymentCount: 0, quotationPaymentCount: 0, expenseCount: 0, stockReceiptCount: 0, cookingCostCount: 0, farmProductionCostCount: 0, expectedCash: 1000 };
  const session = () => ({ id: "shift-1", status: closed ? "CLOSED" : "OPEN", openingCash: 1000, countedCash: closed ? 1000 : null, variance: closed ? 0 : null, openedByName: "Owner", openedAt: "2026-10-26T06:00:00.000Z", summary });
  await page.route("**/*api/**", async (route) => {
    const url = route.request().url();
    if (url.includes("auth/me")) return route.fulfill({ json: { user: { name: "Owner", role: "MERCHANT", language: "en", shop: { name: "Test Shop" }, features: { staff: true } } } });
    if (url.includes("cash-sessions/shift-1/close")) {
      closed = true;
      return route.fulfill({ status: 504, json: { error: "Upstream timeout" } });
    }
    if (url.includes("cash-sessions/shift-1")) return route.fulfill({ json: { session: session() } });
    if (url.includes("cash-sessions/current")) return route.fulfill({ json: { session: closed ? null : session(), sessions: [session()], canManageAllSessions: true, canOpenOwnSession: true } });
    if (url.includes("cash-sessions/history")) return route.fulfill({ json: { sessions: closed ? [session()] : [], pagination: { page: 1, limit: 10, total: closed ? 1 : 0, totalPages: closed ? 1 : 0 } } });
    if (url.includes("subscription/status")) return route.fulfill({ json: { plan: "PRO", status: "active", isActive: true, daysLeft: 30 } });
    if (url.includes("notifications")) return route.fulfill({ json: { items: [], unreadCount: 0 } });
    return route.fulfill({ json: {} });
  });

  await page.goto("/daily-close");
  await page.getByLabel("Cash counted (TZS)").fill("1000");
  await page.getByRole("button", { name: "Close day" }).click();
  await expect(page.getByText("The shift was closed; only the response was lost.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Open your shift for today" })).toBeVisible();
  await expect(page.getByText("CLOSED").first()).toBeVisible();
});

test("a lost shift-open response retries with the same key and creates one shift", async ({ page }) => {
  const attempts: Array<{ clientRequestId: string; openingCash: number; note?: string }> = [];
  const createdSessions: Array<Record<string, unknown>> = [];
  const summary = { cashSales: 0, debtCollections: 0, quotationCash: 0, cashRefunds: 0, cashRefundCount: 0, cashExpenses: 0, inventoryCashOut: 0, cookingCashOut: 0, farmCashOut: 0, saleCount: 0, debtPaymentCount: 0, quotationPaymentCount: 0, expenseCount: 0, stockReceiptCount: 0, cookingCostCount: 0, farmProductionCostCount: 0, expectedCash: 5000 };
  await page.route("**/*api/**", async (route) => {
    const url = route.request().url();
    if (url.includes("auth/me")) return route.fulfill({ json: { user: { name: "Owner", role: "MERCHANT", language: "en", shop: { name: "Test Shop" }, features: { staff: true } } } });
    if (url.includes("cash-sessions/open") && route.request().method() === "POST") {
      attempts.push(route.request().postDataJSON());
      if (!createdSessions.length) {
        createdSessions.push({ id: "opened-once", status: "OPEN", openingCash: 5000, note: "Morning", openedByName: "Owner", openedAt: "2026-11-11T06:00:00.000Z", summary });
        return route.fulfill({ status: 504, json: { error: "Upstream timeout" } });
      }
      return route.fulfill({ status: 200, json: { session: createdSessions[0] } });
    }
    if (url.includes("cash-sessions/current")) return route.fulfill({ json: {
      session: createdSessions[0] || null,
      sessions: createdSessions,
      canManageAllSessions: true,
      canOpenOwnSession: true,
    } });
    if (url.includes("cash-sessions/history")) return route.fulfill({ json: { sessions: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } } });
    if (url.includes("subscription/status")) return route.fulfill({ json: { plan: "PRO", status: "active", isActive: true, daysLeft: 30 } });
    if (url.includes("notifications")) return route.fulfill({ json: { items: [], unreadCount: 0 } });
    return route.fulfill({ json: {} });
  });

  await page.goto("/daily-close");
  await page.getByLabel("Opening cash (TZS)").fill("5000");
  await page.getByLabel("Note (optional)").fill("Morning");
  await page.getByRole("button", { name: "Open shift" }).click();

  await expect(page.getByRole("heading", { name: "Your shift is in progress" })).toBeVisible();
  await expect.poll(() => attempts.length).toBe(2);
  expect(attempts[0].clientRequestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  expect(attempts[1]).toEqual(attempts[0]);
  expect(createdSessions).toHaveLength(1);
  expect(createdSessions[0].id).toBe("opened-once");
});

test("a transient non-JSON 200 response is retried for a safe Daily Close read", async ({ page }) => {
  let currentAttempts = 0;
  const currentRequestTimes: number[] = [];
  await page.route("**/*api/**", async (route) => {
    const url = route.request().url();
    if (url.includes("auth/me")) return route.fulfill({ json: { user: { name: "Owner", role: "MERCHANT", language: "en", shop: { name: "Test Shop" }, features: { staff: true } } } });
    if (url.includes("cash-sessions/current")) {
      currentAttempts += 1;
      currentRequestTimes.push(Date.now());
      if (currentAttempts === 1) return route.fulfill({ status: 200, contentType: "text/html", body: "<html>temporary proxy response</html>" });
      return route.fulfill({ json: { session: null, sessions: [], canManageAllSessions: true, canOpenOwnSession: true } });
    }
    if (url.includes("cash-sessions/history")) return route.fulfill({ json: { sessions: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } } });
    if (url.includes("subscription/status")) return route.fulfill({ json: { plan: "PRO", status: "active", isActive: true, daysLeft: 30 } });
    if (url.includes("notifications")) return route.fulfill({ json: { items: [], unreadCount: 0 } });
    return route.fulfill({ json: {} });
  });

  await page.goto("/daily-close");
  await expect(page.getByRole("heading", { name: "Open your shift for today" })).toBeVisible();
  await expect.poll(() => currentRequestTimes.some((time) => time - currentRequestTimes[0] >= 300)).toBe(true);
  expect(currentAttempts).toBeGreaterThanOrEqual(2);
});

test("a transient Vercel external-target error is retried for a safe Daily Close read", async ({ page }) => {
  let currentAttempts = 0;
  const currentRequestTimes: number[] = [];
  await page.route("**/*api/**", async (route) => {
    const url = route.request().url();
    if (url.includes("auth/me")) return route.fulfill({ json: { user: { name: "Owner", role: "MERCHANT", language: "en", shop: { name: "Test Shop" }, features: { staff: true } } } });
    if (url.includes("cash-sessions/current")) {
      currentAttempts += 1;
      currentRequestTimes.push(Date.now());
      if (currentAttempts === 1) return route.fulfill({ status: 500, json: { error: "ROUTER_EXTERNAL_TARGET_ERROR" } });
      return route.fulfill({ json: { session: null, sessions: [], canManageAllSessions: true, canOpenOwnSession: true } });
    }
    if (url.includes("cash-sessions/history")) return route.fulfill({ json: { sessions: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 0 } } });
    if (url.includes("subscription/status")) return route.fulfill({ json: { plan: "PRO", status: "active", isActive: true, daysLeft: 30 } });
    if (url.includes("notifications")) return route.fulfill({ json: { items: [], unreadCount: 0 } });
    return route.fulfill({ json: {} });
  });

  await page.goto("/daily-close");
  await expect(page.getByRole("heading", { name: "Open your shift for today" })).toBeVisible();
  await expect.poll(() => currentRequestTimes.some((time) => time - currentRequestTimes[0] >= 300)).toBe(true);
  expect(currentAttempts).toBeGreaterThanOrEqual(2);
});

test("owner records a bank transfer before counting the drawer in Daily Close", async ({ page }) => {
  const summary = {
    cashSales: 5000, debtCollections: 0, quotationCash: 0, cashRefunds: 0, cashRefundCount: 0,
    cashRefundRecoveries: 0, cashRefundRecoveryCount: 0, cashExpenses: 0, inventoryCashOut: 0,
    receiptPaymentCorrectionCashOut: 0, supplierCashOut: 0, supplierRefundsReceived: 0,
    cookingCashOut: 0, farmCashOut: 0, saleCount: 1, debtPaymentCount: 0,
    quotationPaymentCount: 0, expenseCount: 0, stockReceiptCount: 0,
    receiptPaymentCorrectionCount: 0, supplierPaymentCount: 0, supplierRefundCount: 0,
    cookingCostCount: 0, farmProductionCostCount: 0, expectedCash: 5000,
  };
  let closed = false;
  let closeBody: Record<string, unknown> | null = null;
  const session = () => ({
    id: "transfer-shift", status: closed ? "CLOSED" : "OPEN", openingCash: 0,
    expectedCash: closed ? 4000 : null, countedCash: closed ? 4000 : null,
    variance: closed ? 0 : null, cashTransferredOut: closed ? 1000 : 0,
    cashTransferDestination: closed ? "BANK" : null, openedByName: "Owner",
    openedAt: "2026-11-14T06:00:00.000Z", closedAt: closed ? "2026-11-14T12:00:00.000Z" : null,
    summary: { ...summary, expectedCash: closed ? 4000 : 5000, cashTransferredOut: closed ? 1000 : 0, cashTransferDestination: closed ? "BANK" : null },
  });

  await page.route("**/*api/**", async (route) => {
    const url = route.request().url();
    if (url.includes("auth/me")) return route.fulfill({ json: { user: { id: "owner-1", name: "Owner", role: "MERCHANT", language: "en", shop: { id: "shop-1", name: "Test Shop" }, features: { staff: true } } } });
    if (url.includes("cash-sessions/transfer-shift/close") && route.request().method() === "POST") {
      closeBody = route.request().postDataJSON();
      closed = true;
      return route.fulfill({ json: { session: session() } });
    }
    if (url.includes("cash-sessions/current")) return route.fulfill({ json: { session: closed ? null : session(), sessions: closed ? [] : [session()], canManageAllSessions: true, canOpenOwnSession: true } });
    if (url.includes("cash-sessions/history")) return route.fulfill({ json: { sessions: closed ? [session()] : [], pagination: { page: 1, limit: 10, total: closed ? 1 : 0, totalPages: closed ? 1 : 0 } } });
    if (url.includes("subscription/status")) return route.fulfill({ json: { plan: "PRO", status: "active", isActive: true, daysLeft: 30 } });
    if (url.includes("notifications")) return route.fulfill({ json: { items: [], unreadCount: 0 } });
    return route.fulfill({ json: {} });
  });

  await page.goto("/daily-close");
  await expect(page.getByRole("heading", { name: "Your shift is in progress" })).toBeVisible();
  await page.getByLabel("Cash removed from this drawer before counting (TZS)").fill("1000");
  await page.getByLabel("Where did the cash go?").selectOption("BANK");
  await page.getByLabel("Cash counted (TZS)").fill("4000");
  await page.getByRole("button", { name: "Close day" }).click();

  await expect(page.getByText("Day closed. Cash balances.")).toBeVisible();
  expect(closeBody).toMatchObject({ countedCash: 4000, cashTransferredOut: 1000, cashTransferDestination: "BANK" });
  await page.locator("details").filter({ hasText: /Cash moved before count/ }).locator("summary").click();
  await expect(page.getByText(/Cash moved before count/).first()).toBeVisible();
});

test("branch collections compare statement amounts separately from drawer cash", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/*api/**", async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.endsWith("/auth/me")) return route.fulfill({ json: { user: { id: "owner", role: "MERCHANT", language: "en", shop: { id: "shop", name: "Shop" } } } });
    if (path.endsWith("/cash-sessions/current")) return route.fulfill({ json: { session: null, sessions: [], canManageAllSessions: true, canViewCollections: true } });
    if (path.endsWith("/cash-sessions/collections")) return route.fulfill({ json: { day: url.searchParams.get("day"), methods: [
      { method: "MPESA", net: 14000, count: 3, missing: 1, duplicates: 1 },
    ] } });
    if (path.endsWith("/cash-sessions/history")) return route.fulfill({ json: { sessions: [], pagination: { page: 1, totalPages: 1 } } });
    if (path.endsWith("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    return route.fulfill({ json: { items: [], unreadCount: 0 } });
  });
  await page.goto("/daily-close");
  await page.getByText("Compare branch collections").click();
  await page.getByRole("button", { name: "Load collections" }).click();
  await expect(page.getByText(/Missing references 1/)).toBeVisible();
  await page.getByLabel(/M-Pesa.*Actual/).fill("13000");
  await expect(page.getByText(/Difference.*1,000/)).toBeVisible();
  await page.getByLabel(/M-Pesa.*Actual/).fill("14000");
  await expect(page.getByText("Matched", { exact: true })).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download CSV" }).click();
  const csv = await (await download).createReadStream();
  let text = "";
  for await (const chunk of csv) text += chunk;
  expect(text).toContain(",MPESA,14000,14000,0,3,1,1");
  await page.getByLabel("Collections date").fill("2025-01-01");
  await expect(page.getByText("Matched", { exact: true })).toHaveCount(0);
});
