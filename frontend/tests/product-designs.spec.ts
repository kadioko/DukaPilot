import { expect, test } from "@playwright/test";

test("POS selects the exact stocked size from a shoe design on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.addInitScript(() => localStorage.setItem("dukapilot_session_active", "1"));
  const base = { unit: "pair", sellingPrice: 10000, buyingPrice: 6000, doesNotExpire: true, variantGroupId: "design", variantGroup: { name: "Test sneakers" } };
  const products = [
    { ...base, id: "size-26", name: "Test sneakers - 26", variantSize: "26", currentStock: 0 },
    { ...base, id: "size-27", name: "Test sneakers - 27", variantSize: "27", currentStock: 4 },
  ];
  let picked: string | undefined;
  await page.route("**/*api/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/auth/me")) return route.fulfill({ json: { user: { id: "owner", name: "Owner", role: "MERCHANT", language: "en", shop: { id: "shop", name: "Test shop" }, features: {} } } });
    if (url.includes("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    if (url.includes("/notifications")) return route.fulfill({ json: { items: [], unreadCount: 0 } });
    if (url.includes("/debts/customers")) return route.fulfill({ json: { customers: [] } });
    if (url.includes("/products/designs/design/options")) return route.fulfill({ json: { products } });
    if (url.includes("/products?")) return route.fulfill({ json: { products, pagination: { total: 2 } } });
    if (url.endsWith("/sales") && route.request().method() === "POST") {
      picked = route.request().postDataJSON().items[0].productId;
      return route.fulfill({ status: 201, json: { sale: { id: "test-sale", receiptNumber: 1, totalAmount: 10000, createdAt: new Date().toISOString(), paymentMethod: "CASH", items: [] } } });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto("/sales");
  const design = page.getByRole("button", { name: /Test sneakers.*Choose size/ });
  await expect(design).toHaveCount(1);
  await design.click();
  await expect(page.getByRole("button", { name: "26 · 0" })).toBeDisabled();
  await page.getByRole("button", { name: "27 · 4" }).click();
  await expect(page.getByText("Test sneakers - 27", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.getByRole("button", { name: /Complete sale/i }).click();
  await expect.poll(() => picked).toBe("size-27");
});
