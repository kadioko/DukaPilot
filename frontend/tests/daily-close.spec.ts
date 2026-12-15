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

test("saved collection comparisons require a variance explanation and show independent sign-off", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let saved = false;
  let approved = false;
  const method = { method: "BANK", net: 5000, count: 1, missing: 0, duplicates: 0 };
  await page.route("**/*api/**", async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.endsWith("/auth/me")) return route.fulfill({ json: { user: { id: "owner", name: "Owner", role: "MERCHANT", language: "en", shop: { id: "shop", name: "Test" } } } });
    if (path.endsWith("/cash-sessions/current")) return route.fulfill({ json: { session: null, sessions: [], canManageAllSessions: true, canViewCollections: true } });
    if (path.endsWith("/cash-sessions/history")) return route.fulfill({ json: { sessions: [], pagination: { page: 1, totalPages: 1 } } });
    if (path.endsWith("/collections/saved/approve")) {
      approved = true;
      return route.fulfill({ json: { id: "saved" } });
    }
    if (path.endsWith("/cash-sessions/collections")) {
      if (route.request().method() === "POST") {
        expect(route.request().postDataJSON()).toMatchObject({ actual: { BANK: 4500 }, note: "Pending bank entry", revision: "token" });
        saved = true;
        return route.fulfill({ json: { id: "saved" } });
      }
      return route.fulfill({ json: { day: url.searchParams.get("day"), revision: "token", methods: [method],
        reviews: saved ? [{ id: "saved", recordedAt: "2026-12-12T08:00:00Z", approvedAt: approved ? "2026-12-12T10:00:00Z" : null,
          canApprove: !approved, note: "Pending bank entry", methods: [{ ...method, actual: 4500, difference: -500 }] }] : [],
      } });
    }
    if (path.endsWith("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    return route.fulfill({ json: { items: [], unreadCount: 0 } });
  });
  await page.goto("/daily-close");
  await page.getByText("Compare branch collections").click();
  await page.getByRole("button", { name: "Load collections" }).click();
  await page.getByLabel(/Bank.*Actual/).fill("4500");
  const save = page.getByRole("button", { name: "Save comparison" });
  await expect(save).toBeDisabled();
  await page.getByLabel("Explanation of differences").fill("Pending bank entry");
  await save.click();
  await page.getByText(/· Recorded/).click();
  await expect(page.getByText("Pending bank entry", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sign off comparison" }).click();
  await expect(page.getByText(/· Signed off/)).toBeVisible();
});

test("owner posts a balanced journal entry, reviews the reports and reverses it on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let enabled = false;
  const writes: { amount?: number; debit?: string; credit?: string; requestKey: string; day: string; reversalOfId?: string }[] = [];
  await page.route("**/*api/**", async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.endsWith("/auth/me")) return route.fulfill({ json: { user: { id: "owner", role: "MERCHANT", language: "en", name: "Owner", shop: { id: "shop", name: "Test Shop" } } } });
    if (path.endsWith("/journal/opening")) return route.fulfill({ json: { shopId: "shop", name: "Test Shop",
      existing: writes.length, suggested: {}, version: "existing", day: "2026-12-15" } });
    if (path.endsWith("/journal/enable")) {
      expect(route.request().postDataJSON().opening).toEqual({});
      enabled = route.request().postDataJSON().confirm && route.request().postDataJSON().shopId === "shop";
      return route.fulfill({ json: {} });
    }
    if (path.endsWith("/journal")) {
      if (route.request().method() === "POST") {
        writes.push(route.request().postDataJSON());
        return route.fulfill({ status: 201, json: { entry: { id: "j1" } } });
      }
      const balance = writes.length === 1 ? 3000 : 0;
      const day = url.searchParams.get("day");
      return route.fulfill({ json: {
        shopId: "shop", automaticBooksFrom: enabled ? "2026-12-14T09:00:00Z" : null,
        accounts: [{ code: "CASH", type: "ASSET", debitBalance: balance, creditBalance: 0 },
          { code: "CAPITAL", type: "EQUITY", debitBalance: 0, creditBalance: balance }],
        day, assets: balance, liabilities: 0, equity: balance, profit: 0, debitTotal: balance, creditTotal: balance,
        entries: enabled ? [{ id: "a", day, sourceType: "Sale", sourceId: "sale-1", debit: "CASH", credit: "SALES", amount: 500, memo: "Sale" }] : writes.length ? [{ id: "j1", day, debit: "CASH", credit: "CAPITAL", amount: 3000,
          memo: "Opening cash", reversal: writes.length > 1 ? { day } : null }] : [], more: false,
      } });
    }
    if (path.endsWith("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    return route.fulfill({ json: { items: [], products: [], unreadCount: 0 } });
  });
  await page.goto("/daily-close/books");
  await expect(page.getByRole("heading", { name: "Accounting books" })).toBeVisible();
  await page.getByText("New journal entry").click();
  await page.getByLabel("Debit account").selectOption("CASH");
  await page.getByLabel("Credit account").selectOption("CASH");
  await page.getByLabel("Amount (TZS)").fill("3000");
  await page.getByLabel("Memo").fill("Opening cash");
  const post = page.getByRole("button", { name: /Post entry/ });
  await expect(post).toBeDisabled();
  await page.getByLabel("Credit account").selectOption("CAPITAL");
  await post.click();
  await expect(page.getByRole("table").getByText("TZS 3,000", { exact: true })).toHaveCount(4);
  expect(writes[0]).toMatchObject({ debit: "CASH", credit: "CAPITAL", amount: 3000 });
  expect(writes[0].requestKey).toBeTruthy();
  page.once("dialog", dialog => dialog.accept("Correct opening amount"));
  await page.getByRole("button", { name: /Reverse on/ }).click();
  await expect(page.getByText(/Reversed ·/)).toBeVisible();
  expect(writes[1].reversalOfId).toBe("j1");
  expect(writes[1].requestKey).not.toEqual(writes[0].requestKey);
  await page.getByText("Set up automatic posting").click();
  await expect(page.getByText(/This branch has 2 journal entries/)).toBeVisible();
  await page.getByLabel(/I verified this branch/).check();
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Enable for this branch" }).click();
  await expect(page.getByText(/Automatic posting since/)).toBeVisible();
  await expect(page.getByText(/Correct at the original transaction.*sale-1/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Reverse on/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("owner can check estimated opening balances and confirm a branch once", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  let activation: Record<string, unknown> | null = null;
  await page.route("**/*api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/auth/me")) return route.fulfill({ json: { user: { id: "owner", role: "MERCHANT", language: "en", name: "Owner", shop: { id: "s", name: "Arusha" } } } });
    if (path.endsWith("/journal/opening")) return route.fulfill({ json: { shopId: "s", name: "Arusha", day: "2026-12-15", existing: 0,
      suggested: { INVENTORY: 5500, PAYABLES: 3000 }, version: "review1" } });
    if (path.endsWith("/journal/enable")) {
      activation = route.request().postDataJSON();
      return route.fulfill({ json: {} });
    }
    if (path.endsWith("/journal")) return route.fulfill({ json: {
      shopId: "s", automaticBooksFrom: activation ? "2026-12-15T10:00:00Z" : null, accounts: [], assets: 0, liabilities: 0, equity: 0, profit: 0,
      debitTotal: 0, creditTotal: 0, entries: [], more: false,
    } });
    if (path.endsWith("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    return route.fulfill({ json: { items: [], products: [], unreadCount: 0 } });
  });
  await page.goto("/daily-close/books");
  await page.getByText("Set up automatic posting").click();
  await page.getByRole("button", { name: "Use TZS 5,500" }).click();
  await page.getByRole("button", { name: "Use TZS 3,000" }).click();
  await page.getByLabel("Cash", { exact: true }).fill("2000");
  await page.getByText("Review balances").click();
  await expect(page.getByText("Owner capital · TZS 4,500")).toBeVisible();
  const enable = page.getByRole("button", { name: "Enable for this branch" });
  await expect(enable).toBeDisabled();
  await page.getByLabel(/I verified this branch/).check();
  page.once("dialog", dialog => dialog.dismiss());
  await enable.click();
  expect(activation).toBeNull();
  page.once("dialog", dialog => dialog.accept());
  await enable.click();
  await expect(page.getByText(/Automatic posting since/)).toBeVisible();
  expect(activation).toMatchObject({ confirm: true, shopId: "s", version: "review1", opening: { CASH: 2000, INVENTORY: 5500, PAYABLES: 3000 } });
});

test("financial statements show period results, branch totals, discrepancies and downloadable reports on mobile", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  let scope = "";
  await page.route("**/*api/**", async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/auth/me")) return route.fulfill({ json: { user: { id: "owner", role: "MERCHANT", language: "en", name: "Owner", shop: { id: "shop", name: "Test Shop" } } } });
    if (url.pathname.endsWith("/journal/statements")) {
      scope = url.searchParams.get("scope") || "";
      const aging = { current: 0, undated: 100, days1: 100, days31: 0, days61: 0, days91: 0, credit: 0, net: 200, overdue: 100 };
      return route.fulfill({ json: {
        name: "Test Shop", combined: scope === "all", canCombine: true, from: url.searchParams.get("from"), through: url.searchParams.get("through"),
        branches: scope === "all" ? [{ name: "Arusha", automaticBooksFrom: null }, { name: "Moshi", automaticBooksFrom: null }] : [{ name: "Moshi", automaticBooksFrom: null }],
        income: { sales: 5000, cost: 2000, gross: 3000, expenses: 500, other: 0, profit: 2500 },
        cash: { opening: 0, receipts: 5000, payments: 2500, change: 2500, operating: 2500, investing: 0, financing: 0, closing: 2500 },
        aging: { today: "2026-12-15", customer: aging, supplier: aging }, differences: { receivables: -200, payables: -200 },
        assets: 2500, liabilities: 0, equity: 2500, profit: 2500, debitTotal: 5000, creditTotal: 5000,
        accounts: [{ code: "CASH", debitBalance: 2500, creditBalance: 0 }, { code: "SALES", debitBalance: 0, creditBalance: 5000 }],
      } });
    }
    if (url.pathname.endsWith("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    return route.fulfill({ json: { items: [], products: [], unreadCount: 0 } });
  });
  await page.goto("/daily-close/books/statements");
  await expect(page.getByRole("heading", { name: "Profit and loss" })).toBeVisible();
  await expect(page.getByText(/Outstanding balances differ/)).toBeVisible();
  await page.getByLabel("Combine all active branches").check();
  await expect(page.getByText("Arusha · Manual entries only")).toBeVisible();
  expect(scope).toBe("all");
  await expect(page.getByText("Gross profit").locator("..")).toContainText("3,000");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  for (const kind of ["PDF", "Excel"]) {
    const pending = page.waitForEvent("download", { timeout: 10000 });
    await page.getByRole("button", { name: "Download " + kind }).click();
    const download = await pending;
    const ext = kind === "PDF" ? "pdf" : "xlsx";
    expect(download.suggestedFilename()).toMatch(new RegExp("\\." + ext + "$"));
    await download.saveAs(testInfo.outputPath("statement." + ext));
    const stream = await download.createReadStream();
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(chunk);
    const contents = Buffer.concat(chunks);
    expect(contents.subarray(0, 2).toString()).toBe(kind === "PDF" ? "%P" : "PK");
    expect(contents.length).toBeGreaterThan(1500);
  }
  await page.getByLabel("From", { exact: true }).fill("");
  await expect(page.getByText(/Choose a valid date/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Download PDF" })).toHaveCount(0);
});

test("owner imports a statement and reviews a mobile money line without posting it twice", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let imported = false;
  let matched = false;
  let uploads = 0;
  const line = { id: "line", reference: "ABC-123", day: "2026-12-01", amount: 5000, description: "Deposit" };
  const entry = { id: "entry", day: line.day, debit: "MOBILE", credit: "SALES", amount: 5000, memo: "POS receipt" };
  await page.route("**/*api/**", async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/auth/me")) return route.fulfill({ json: { user: { id: "owner", role: "MERCHANT",
      language: "en", name: "Owner", shop: { id: "branch", name: "Branch" } } } });
    if (url.pathname.endsWith("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    if (url.pathname.endsWith("/reconciliation/import")) {
      expect(route.request().postDataJSON()).toMatchObject({ account: "MOBILE", csv: expect.stringContaining("ABC-123") });
      uploads++;
      imported = true;
      return route.fulfill({ status: 201, json: { added: 1, repeated: 0 } });
    }
    if (url.pathname.endsWith("/reconciliation/line")) {
      if (route.request().method() === "POST") {
        expect(route.request().postDataJSON()).toMatchObject({ action: "MATCH", entryIds: ["entry"], confirm: true });
        matched = true;
        return route.fulfill({ json: { status: "MATCHED" } });
      }
      return route.fulfill({ json: { line: { ...line, status: matched ? "MATCHED" : "OPEN",
        matches: matched ? [{ entry }] : [], events: [] }, suggestions: matched ? [] : [{ entries: [entry], reference: "ABC-123", exactReference: true }] } });
    }
    if (url.pathname.endsWith("/reconciliation")) return route.fulfill({ json: {
      lines: imported && !matched ? [{ ...line, status: "OPEN" }] : [], states: [], bookRows: [], bookBalance: 5000,
      unmatchedBookCount: matched ? 0 : 1, unmatchedBookNet: matched ? 0 : 5000, suspenseCount: 0, more: false, booksMore: false,
    } });
    return route.fulfill({ json: { items: [], unreadCount: 0 } });
  });
  await page.goto("/daily-close/books/reconciliation");
  await page.getByRole("combobox", { name: "Account", exact: true }).selectOption("MOBILE");
  await page.getByLabel("Statement file (CSV)").setInputFiles({ name: "mobile.csv", mimeType: "text/csv", buffer: Buffer.from(
    "date,reference,amount\n2026-12-01,ABC-123,5000") });
  await page.getByRole("button", { name: "Import statement" }).click();
  await expect(page.getByText(/Imported 1/)).toBeVisible();
  await page.getByLabel("Closing balance on statement (TZS)", { exact: true }).fill("5000");
  await expect(page.getByText(/Difference before timing adjustments.*TZS 0/)).toBeVisible();
  await page.getByRole("button", { name: "Review TZS 5,000", exact: true }).click();
  await expect(page.getByText("ABC-123 · Exact reference")).toBeVisible();
  page.once("dialog", dialog => dialog.accept());
  await page.getByRole("button", { name: "Confirm match" }).click();
  await expect(page.getByText(/2026-12-01.*TZS 5,000.*Matched/)).toBeVisible();
  expect(uploads).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
