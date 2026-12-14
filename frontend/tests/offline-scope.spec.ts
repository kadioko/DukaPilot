import { expect, test, type Page } from "@playwright/test";

type Stored = { id: string; payload?: { clientReference?: string } };
function stored(page: Page, scope: string): Promise<Stored[]> {
  return page.evaluate(scope => new Promise<Stored[]>((resolve, reject) => {
    const open = indexedDB.open("dukapilot-offline-sales");
    open.onsuccess = () => {
      const db = open.result;
      const read = db.transaction("pending").objectStore("pending").get(scope);
      read.onsuccess = () => resolve(read.result || []);
      read.onerror = () => reject(read.error);
      db.close();
    };
    open.onerror = () => reject(open.error);
  }), scope);
}

test("offline sales stay isolated to the authenticated shop and staff identity", async ({ page }) => {
  let identity = { id: "owner-a", businessShopId: "shop-a", shop: { id: "shop-a", name: "Shop A" } };
  const product = { id: "prod-1", name: "Sukari", unit: "pcs", sellingPrice: 3000, buyingPrice: 2500, currentStock: 5, doesNotExpire: true };

  await page.route("**/*api/**", async (route) => {
    const url = route.request().url();
    if (url.endsWith("/auth/me")) return route.fulfill({ json: { user: { ...identity, role: "MERCHANT", language: "en", features: { staff: true, assistant: true, exports: true } } } });
    if (url.includes("/products?")) return route.fulfill({ json: { products: [product], pagination: { total: 1 } } });
    if (url.endsWith("/debts/customers")) return route.fulfill({ json: { customers: [] } });
    if (url.endsWith("/settings")) return route.fulfill({ json: { settings: { shop: { name: identity.shop.name } } } });
    if (url.endsWith("/sales") && route.request().method() === "POST") return route.abort("failed");
    if (url.endsWith("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    if (url.includes("/products/low-stock")) return route.fulfill({ json: { products: [], total: 0 } });
    if (url.endsWith("/notifications")) return route.fulfill({ json: { items: [], unreadCount: 0 } });
    return route.fulfill({ json: { items: [], sales: [], unreadCount: 0 } });
  });

  await page.goto("/sales");
  await page.locator("button").filter({ hasText: "Sukari" }).click();
  await page.getByRole("button", { name: /complete sale/i }).click();
  await expect(page.getByText(/1 pending sync/i)).toBeVisible();
  expect(await stored(page, "shop-a_shop-a_owner-a")).toHaveLength(1);

  identity = { id: "owner-b", businessShopId: "shop-b", shop: { id: "shop-b", name: "Shop B" } };
  await page.reload();
  await expect(page.getByText(/1 pending sync/i)).toHaveCount(0);
  expect(await stored(page, "shop-b_shop-b_owner-b")).toHaveLength(0);
  expect(await stored(page, "shop-a_shop-a_owner-a")).toHaveLength(1);
});

test("malformed offline sale stays recoverable and does not crash Sales", async ({ page }) => {
  let salePosts = 0;
  await page.addInitScript(() => {
    localStorage.setItem("dukapilot_token", "playwright-owner-token");
    localStorage.setItem("dukapilot_pending_sales:shop-c_shop-c_owner-c", JSON.stringify([{
      id: "offline-needs-review",
      branchId: "",
      createdAt: "2026-10-03T08:00:00.000Z",
      total: 5000,
      payload: {},
    }, null]));
  });
  await page.route("**/*api/**", async (route) => {
    const url = route.request().url();
    if (url.endsWith("/auth/me")) return route.fulfill({ json: { user: { id: "owner-c", businessShopId: "shop-c", role: "MERCHANT", language: "en", shop: { id: "shop-c", name: "Shop C" } } } });
    if (url.includes("/products?")) return route.fulfill({ json: { products: [], pagination: { total: 0 } } });
    if (url.endsWith("/debts/customers")) return route.fulfill({ json: { customers: [] } });
    if (url.endsWith("/settings")) return route.fulfill({ json: { settings: { shop: { name: "Shop C" } } } });
    if (url.endsWith("/sales") && route.request().method() === "POST") {
      salePosts += 1;
      return route.fulfill({ status: 200, json: { sale: {} } });
    }
    return route.fulfill({ json: { items: [], products: [], unreadCount: 0, sales: [] } });
  });

  await page.goto("/sales");

  await expect(page.getByText("Needs review")).toHaveCount(2);
  await expect(page.getByText("This saved sale is incomplete. Review or remove it before syncing.").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Remove" })).toHaveCount(2);
  expect(salePosts).toBe(0);
  expect(await page.evaluate(() => localStorage.getItem("dukapilot_pending_sales:shop-c_shop-c_owner-c"))).toBeNull();
  const saved = await stored(page, "shop-c_shop-c_owner-c");
  expect(saved).toHaveLength(2);
  expect(saved[0].payload).toEqual({});
  expect(saved[1].payload).toBeUndefined();
});

test("a sale queued during sync survives the earlier sale being acknowledged", async ({ page }) => {
  const key = "dukapilot_pending_sales:shop-a_shop-a_owner-a";
  const product = { id: "prod-1", name: "Sukari", unit: "pcs", sellingPrice: 3000, buyingPrice: 2500, currentStock: 10, doesNotExpire: true };
  await page.addInitScript((key) => {
    localStorage.setItem("dukapilot_session_active", "1");
    localStorage.setItem(key, JSON.stringify([{
      id: "original", branchId: "", createdAt: new Date().toISOString(), total: 3000,
      payload: { clientReference: "original", paymentMethod: "CASH", saleMode: "RETAIL",
        items: [{ productId: "prod-1", quantity: 1, unitPrice: 3000 }] },
    }]));
  }, key);

  let release!: () => void;
  const hold = new Promise<void>((resolve) => { release = resolve; });
  let syncing = false;
  await page.route("**/*api/**", async (route) => {
    const request = route.request();
    const url = request.url();
    if (url.endsWith("/auth/me")) return route.fulfill({ json: { user: {
      id: "owner-a", businessShopId: "shop-a", shop: { id: "shop-a", name: "Shop A" }, role: "MERCHANT", language: "en",
    } } });
    if (url.includes("/products?")) return route.fulfill({ json: { products: [product], pagination: { total: 1 } } });
    if (url.endsWith("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    if (url.endsWith("/sales") && request.method() === "POST") {
      if (request.postDataJSON().clientReference !== "original") return route.abort("failed");
      syncing = true;
      await hold;
      return route.fulfill({ json: { sale: { id: "original" } } });
    }
    return route.fulfill({ json: { items: [], customers: [], settings: {}, products: [], sales: [], unreadCount: 0 } });
  });
  const queue = () => stored(page, "shop-a_shop-a_owner-a");
  await page.goto("/sales");
  try {
    await expect.poll(() => syncing).toBe(true);
    await page.locator("button").filter({ hasText: "Sukari" }).click();
    await page.getByRole("button", { name: /complete sale/i }).click();
    await expect.poll(queue).toHaveLength(2);
  } finally {
    release();
  }
  await expect(page.getByText(/1 pending sync/i)).toBeVisible();
  const saved = await queue();
  expect(saved).toHaveLength(1);
  expect(saved[0].id).not.toBe("original");
  expect(saved[0].payload?.clientReference).toBe(saved[0].id);
});

test("two tabs keep both offline sales and only one tab resends each reference", async ({ page, context }) => {
  const tab = await context.newPage();
  const pages = [page, tab];
  const scope = "shop-a_shop-a_owner-a";
  const calls: string[] = [];
  let offline = true;
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  await context.route("**/*api/**", async route => {
    const url = route.request().url();
    if (url.endsWith("/auth/me")) return route.fulfill({ json: { user: {
      id: "owner-a", businessShopId: "shop-a", shop: { id: "shop-a", name: "Shop A" }, role: "MERCHANT", language: "en",
    } } });
    if (url.includes("/products?")) return route.fulfill({ json: { products: [
      { id: "p", name: "Sukari", unit: "pcs", sellingPrice: 3000, buyingPrice: 2000, currentStock: 10, doesNotExpire: true },
    ], pagination: { total: 1 } } });
    if (url.endsWith("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    if (url.endsWith("/sales") && route.request().method() === "POST") {
      if (offline) return route.abort("failed");
      calls.push(route.request().postDataJSON().clientReference);
      await hold;
      return route.fulfill({ json: { sale: { id: "sale" } } });
    }
    return route.fulfill({ json: { items: [], customers: [], settings: {}, products: [], sales: [], unreadCount: 0 } });
  });
  await Promise.all(pages.map(async p => {
    await p.goto("/sales");
    await p.locator("button").filter({ hasText: "Sukari" }).click();
  }));
  await Promise.all(pages.map(p => p.getByRole("button", { name: /complete sale/i }).click()));
  for (const p of pages) await expect(p.getByText(/2 pending sync/i)).toBeVisible();
  const ids = (await stored(page, scope)).map(row => row.id);
  expect(new Set(ids).size).toBe(2);
  offline = false;
  try {
    await Promise.all(pages.map(p => p.evaluate(() => window.dispatchEvent(new Event("online")))));
    await expect.poll(() => calls.length).toBe(1);
  } finally { release(); }
  await expect.poll(() => stored(page, scope)).toHaveLength(0);
  for (const p of pages) await expect(p.getByText(/pending sync/i)).toHaveCount(0);
  expect(calls.sort()).toEqual(ids.sort());
});
