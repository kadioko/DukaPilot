import { expect, test } from "@playwright/test";

test("merchant balance shows the full withdrawal deduction before one safe confirmation", async ({ page }) => {
  let withdrawalPayload: Record<string, unknown> | null = null;
  let previews = 0;

  await page.route("**/*api/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/wallet/withdrawals/quote") && route.request().method() === "POST") {
      const payload = route.request().postDataJSON();
      expect(payload.amountTzs).toBe(10_000);
      expect(payload.phone).toBe("0713712057");
      previews += 1;
      return route.fulfill({ json: {
        quote: {
          amountTzs: 10_000,
          phone: "+255713712057",
          availableBalanceTzs: 20_000,
          canWithdraw: previews !== 2,
          providerUnavailable: previews === 2,
          platformFeeTzs: 200,
          providerFeeTzs: 100,
          totalDebitTzs: 10_300,
          recipientName: "Amina",
          payoutRail: "mobile_money",
        },
      } });
    }
    if (url.includes("/wallet/withdrawals") && route.request().method() === "POST") {
      const payload = route.request().postDataJSON() as Record<string, unknown>;
      withdrawalPayload = payload;
      expect(payload.confirmedQuote).toEqual({
        amountTzs: 10_000,
        phone: "+255713712057",
        providerFeeTzs: 100,
        totalDebitTzs: 10_300,
        recipientName: "Amina",
        payoutRail: "mobile_money",
      });
      return route.fulfill({ json: {
        transaction: {
          id: "wallet-withdrawal-1",
          kind: "WITHDRAWAL",
          status: "PENDING",
          amountTzs: 10_000,
          platformFeeTzs: 200,
          providerFeeTzs: 100,
          totalDebitTzs: 10_300,
          recipientPhone: "+255•••••2057",
          createdAt: "2026-09-19T10:00:00.000Z",
        },
      } });
    }
    if (url.includes("/auth/me")) return route.fulfill({ json: { user: { name: "Mama Amina", phone: "0713712057", role: "MERCHANT", language: "en", shop: { name: "Duka la Amina" }, features: {} } } });
    if (url.includes("/wallet?")) return route.fulfill({ json: {
      config: { enabled: true, subscriptionSettlementEnabled: true, feeBps: 200, minimumWithdrawalTzs: 5000 },
      wallet: { balanceTzs: 20_000, pendingDepositTzs: 0, pendingWithdrawalTzs: 0 },
      transactions: [],
      pagination: { page: 1, limit: 12, total: 0, totalPages: 1 },
    } });
    if (url.includes("/products/low-stock")) return route.fulfill({ json: { products: [], total: 0 } });
    if (url.includes("/subscription/status")) return route.fulfill({ json: { status: "active", isActive: true, daysLeft: 30 } });
    if (url.includes("/notifications")) return route.fulfill({ json: { items: [], unreadCount: 0 } });
    return route.fulfill({ json: {} });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/wallet");

  await expect(page.getByRole("heading", { name: "Merchant Balance", exact: true })).toBeVisible();
  await expect(page.getByText("Available balance", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(page.getByLabel("Receiving phone")).toHaveValue("0713712057");
  await page.getByLabel("Amount to receive (TZS)").fill("10000");
  await page.getByLabel("Receiving phone").fill("0713712057");
  await page.getByRole("button", { name: "Preview fees", exact: true }).click();
  await expect(page.getByText("DukaPilot fee", { exact: true })).toBeVisible();
  await expect(page.getByText("Provider fee", { exact: true })).toBeVisible();
  await expect(page.getByText("Total deducted", { exact: true })).toBeVisible();
  await expect(page.getByText("TZS 10,300", { exact: true })).toBeVisible();
  await expect(page.getByText(/Recipient: Amina \+255713712057/)).toBeVisible();
  const confirm = page.getByRole("button", { name: "Confirm withdrawal", exact: true });
  const consent = page.getByRole("checkbox", { name: /I have checked/ });
  await consent.check();
  await page.getByRole("button", { name: "Preview fees", exact: true }).click();
  await expect(page.getByText(/Withdrawals are temporarily unavailable/)).toBeVisible();
  await expect(consent).toHaveCount(0);
  await expect(confirm).toBeDisabled();
  expect(withdrawalPayload).toBeNull();
  await page.getByRole("button", { name: "Preview fees", exact: true }).click();
  await expect(consent).not.toBeChecked();
  await expect(confirm).toBeDisabled();
  await page.getByRole("checkbox", { name: "I have checked the amount, phone number, and total deduction." }).check();
  await page.getByRole("button", { name: "Confirm withdrawal", exact: true }).click();

  await expect(page.getByText("The withdrawal is awaiting provider confirmation.", { exact: false })).toBeVisible();
  const submittedWithdrawal = withdrawalPayload as Record<string, unknown> | null;
  expect(submittedWithdrawal?.amountTzs).toBe(10_000);
  expect(submittedWithdrawal?.phone).toBe("0713712057");
  expect(String(submittedWithdrawal?.requestKey)).toMatch(/^[a-f0-9-]{16,100}$/i);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("admin can identify and reconcile subscription revenue awaiting treasury", async ({ page }) => {
  let reconcileCalls = 0;
  let settled = false;
  await page.route("**/*api/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/wallet/admin/transactions/wallet-sub-1/reconcile") && route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toEqual({ confirmFunds: true });
      reconcileCalls += 1;
      settled = true;
      return route.fulfill({ json: { transaction: { id: "wallet-sub-1", providerStatus: "completed" } } });
    }
    if (url.includes("/wallet/admin/overview")) return route.fulfill({ json: {
      config: { enabled: true, subscriptionSettlementEnabled: true, feeBps: 200, minimumWithdrawalTzs: 5000 },
      wallets: { count: 1, customerLiabilityTzs: 0 },
      sweeps: { stale: true, lastCompletedAt: null, recent: [] },
      pending: { depositTzs: 0, withdrawalTzs: 0, treasurySettlementCount: settled ? 0 : 1, count: settled ? 0 : 1 },
      retainedPlatformFeeTzs: 0,
      retainedSubscriptionRevenueTzs: settled ? 0 : 15000,
      provider: { balanceTzs: settled ? 0 : 15000, settledExpectedBalanceTzs: settled ? 0 : 15000, expectedRangeMaxTzs: settled ? 0 : 15000, differenceTzs: 0, withinPendingSettlementRange: true },
    } });
    if (url.includes("/wallet/admin/transactions")) return route.fulfill({ json: {
      transactions: [{
        id: "wallet-sub-1",
        kind: "SUBSCRIPTION",
        status: "COMPLETED",
        amountTzs: 15000,
        platformFeeTzs: 0,
        providerFeeTzs: 0,
        totalDebitTzs: 15000,
        providerStatus: settled ? "completed" : null,
        providerId: settled ? "transfer-1" : null,
        needsTreasurySettlement: !settled,
        failureCode: settled ? null : "insufficient_balance",
        failureReason: settled ? null : "The subscription is active, but its treasury transfer still needs reconciliation.",
        createdAt: "2026-09-27T14:07:32.771Z",
        shop: { id: "shop-1", name: "Kadioko Store", ownerName: "Kadioko", ownerPhone: "+255•••••9090" },
      }],
      pagination: { page: 1, totalPages: 1, total: 1 },
    } });
    if (url.includes("/auth/me")) return route.fulfill({ json: { user: { name: "Admin", role: "ADMIN", language: "en", shop: null, features: {} } } });
    if (url.includes("/notifications")) return route.fulfill({ json: { items: [], unreadCount: 0 } });
    return route.fulfill({ json: {} });
  });

  await page.goto("/admin/wallet");
  await expect(page.getByText("TREASURY REVIEW", { exact: true })).toBeVisible();
  await expect(page.getByText("1 awaiting treasury", { exact: true })).toBeVisible();
  await expect(page.getByText(/No completed check in the past 15 minutes/)).toBeVisible();
  await expect(page.getByText(/Automatic transfer retries paused/)).toBeVisible();
  const retry = page.getByRole("button", { name: "Retry transfer" });
  page.once("dialog", dialog => dialog.dismiss());
  await retry.click();
  expect(reconcileCalls).toBe(0);
  page.once("dialog", dialog => dialog.accept());
  await retry.click();
  await expect(page.getByText("Reconciled Kadioko Store.", { exact: true })).toBeVisible();
  await expect(page.getByText("TREASURY REVIEW", { exact: true })).toHaveCount(0);
  expect(reconcileCalls).toBe(1);
});

test("demo merchants cannot start live wallet operations", async ({ page }) => {
  await page.route("**/*api/**", async route => {
    const url = route.request().url();
    if (url.includes("/auth/me")) return route.fulfill({ json: { user: {
      id: "user-demo", role: "MERCHANT", language: "en", name: "Test Owner",
      shop: { id: "shop-demo", name: "Demo Shop", isDemo: true }, features: {},
    } } });
    if (url.includes("/wallet?")) return route.fulfill({ json: {
      config: { demo: true, enabled: false }, wallet: { balanceTzs: 0 }, transactions: [],
    } });
    if (url.includes("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    return route.fulfill({ json: { items: [], products: [], unreadCount: 0 } });
  });
  await page.goto("/wallet");
  await expect(page.getByText(/Live wallet transactions and balances are hidden/)).toBeVisible();
  await expect(page.getByRole("button", { name: /^(Withdraw|Deposit)$/ })).toHaveCount(0);
});
