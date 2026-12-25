import { expect, test } from "@playwright/test";

test("batch checkout requires a physical pick and accepts an eligible override on mobile", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => localStorage.setItem("dukapilot_session_active", "1"));
  const batches = [
    { id: "expired", code: "EXPIRED-LOT", expiryDate: "2000-01-01", remainingQuantity: 5 },
    { id: "first", code: "FIRST-LOT", expiryDate: "2097-01-01", remainingQuantity: 3 },
    { id: "later", code: "LATER-LOT", expiryDate: "2098-01-01", remainingQuantity: 2 },
  ];
  const product = { id: "batch-product", name: "Bottled juice", unit: "pcs", sellingPrice: 1000, buyingPrice: 400, batchTracked: true, currentStock: 10, batches };
  const posted: Array<{ items: Array<{ batchPicks?: unknown }> }> = [];
  await page.route("**/*api/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/auth/me")) return route.fulfill({ json: { user: { id: "owner-1", name: "Amina", role: "MERCHANT", language: "en", shop: { id: "shop-1", name: "Amina Shop" }, features: {} } } });
    if (url.includes("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    if (url.includes("/notifications")) return route.fulfill({ json: { items: [], unreadCount: 0 } });
    if (url.includes("/debts/customers")) return route.fulfill({ json: { customers: [] } });
    if (url.includes("/products?")) return route.fulfill({ json: { products: [product], pagination: { total: 1 } } });
    if (url.endsWith("/sales") && route.request().method() === "POST") {
      posted.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, json: { sale: { id: "sale-batch", receiptNumber: 7, totalAmount: 2000, createdAt: new Date().toISOString(), paymentMethod: "CASH", items: [] } } });
    }
    return route.fulfill({ json: {} });
  });

  await page.goto("/sales");
  await expect(page.getByRole("button", { name: /Bottled juice.*5 pcs sellable/ })).toBeVisible();
  await page.getByRole("button", { name: /Bottled juice.*5 pcs sellable/ }).click();
  await expect(page.getByText("FIRST-LOT · 2097-01-01", { exact: true })).toBeVisible();
  await expect(page.getByText(/EXPIRED-LOT/)).toHaveCount(0);
  const finish = page.getByRole("button", { name: /Complete sale/i });
  await finish.click();
  await expect(page.getByText(/Confirm the batches you physically picked/)).toBeVisible();
  expect(posted).toHaveLength(0);

  const confirm = page.getByRole("checkbox", { name: "I picked these batches" });
  await confirm.check();
  await page.getByRole("button", { name: "Increase quantity of Bottled juice" }).click();
  await expect(confirm).not.toBeChecked();
  await page.getByRole("button", { name: "Choose other batches" }).click();
  await page.getByRole("spinbutton", { name: /FIRST-LOT/ }).fill("0");
  await page.getByRole("spinbutton", { name: /LATER-LOT/ }).fill("2");
  await confirm.check();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: testInfo.outputPath("batch-cart-mobile.png") });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(confirm).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280);
  await finish.click();
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0].items[0].batchPicks).toEqual([{ id: "later", quantity: 2 }]);
});
