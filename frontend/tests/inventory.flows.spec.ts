import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/*api/products/low-stock*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ products: [], total: 0 }),
    });
  });
});

for (const routePath of ["/inventory", "/orders"]) {
test(`signed-out ${routePath} visits redirect to sign-in without an unhandled API error`, async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.addInitScript(() => localStorage.setItem("dukapilot_language", "en"));

  await page.route("**/*api/**", async (route) => {
    await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "Unauthorized" }) });
  });

  // Login consumes the one-time notice and immediately cleans the URL.
  const redirected = page.waitForURL(/\/\?notice=login-required$/, { waitUntil: "commit" });
  await page.goto(routePath);
  await redirected;
  await expect(page.getByText("Please sign in to continue using DukaPilot.")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
  expect(pageErrors).toEqual([]);
});
}

test("supplier orders still reports a real server failure after authentication", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("dukapilot_language", "en"));
  await page.route("**/*api/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/auth/me")) {
      return route.fulfill({ json: { user: { name: "Owner", role: "MERCHANT", language: "en", shop: { name: "Test Shop" } } } });
    }
    if (url.includes("/orders")) {
      return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Database unavailable" }) });
    }
    if (url.includes("/suppliers")) return route.fulfill({ json: { suppliers: [] } });
    if (url.includes("/products")) return route.fulfill({ json: { products: [] } });
    if (url.includes("/notifications")) return route.fulfill({ json: { items: [], unreadCount: 0 } });
    if (url.includes("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    return route.fulfill({ json: {} });
  });

  await page.goto("/orders");

  await expect(page.getByRole("heading", { name: "Supplier Orders" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("DukaPilot has a temporary server problem. Please try again shortly.");
});

test("inventory supports add, edit, and stock adjustment flows", async ({ page }) => {
  const suppliers = [{ id: "sup-1", name: "Jumla Traders", phone: "+255700000001" }];
  let productDeleteAttempts = 0;
  const productCreateRequestKeys: string[] = [];
  const apiRequestIds: string[] = [];
  const productCreateAttempts = new Map<string, number>();
  let adjustmentRequestKey: string | null = null;
  let adjustmentAttempts = 0;
  let adjustmentApplied = false;
  const products = [
    {
      id: "prod-1",
      name: "Mchele Super",
      sku: "MCH001",
      unit: "kg",
      buyingPrice: 2800,
      sellingPrice: 3200,
      currentStock: 12,
      minimumStock: 5,
      isActive: true,
      isCatalogVisible: true,
      expiryDate: null,
      doesNotExpire: true,
      supplier: suppliers[0],
    },
  ];
  const createdProductsByRequestId = new Map<string, (typeof products)[number]>();

  await page.addInitScript(() => {
    window.localStorage.setItem("dukapilot_token", "playwright-merchant-token");
  });

  await page.route("**/*api/auth/me", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        user: {
          id: "user-merchant-1",
          name: "Test Merchant",
          role: "MERCHANT",
          language: "en",
          shop: { id: "shop-1", name: "Test Shop" },
        },
      }),
    });
  });

  await page.route("**/*api/products/summary", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ summary: { total: products.length, lowStock: 0, outOfStock: 0, inStock: products.length, expiringSoon: 0, expired: 0 } }),
    });
  });

  await page.route("**/*api/subscription/status", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "active", daysLeft: 30 }) });
  });

  await page.route("**/*api/notifications", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [], unreadCount: 0 }) });
  });

  await page.route("**/*api/suppliers", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ suppliers }),
    });
  });

  await page.route("**/*api/products?*", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ products }),
    });
  });

  await page.route("**/*api/products", async (route) => {
    if (route.request().method() !== "POST") {
      await route.fallback();
      return;
    }

    const body = JSON.parse(route.request().postData() || "{}");
    expect(body.isCatalogVisible).toBe(true);
    expect(body.createRequestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    const apiRequestId = route.request().headers()["x-request-id"];
    expect(apiRequestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    apiRequestIds.push(apiRequestId);
    productCreateRequestKeys.push(body.createRequestId);
    const attempts = (productCreateAttempts.get(body.createRequestId) || 0) + 1;
    productCreateAttempts.set(body.createRequestId, attempts);
    let product = createdProductsByRequestId.get(body.createRequestId);
    if (!product) {
      const createdProduct = {
        id: `prod-${products.length + 1}`,
        isActive: true,
        supplier: suppliers.find((item) => item.id === body.supplierId) || suppliers[0]!,
        ...body,
      } as NonNullable<(typeof products)[number]>;
      createdProductsByRequestId.set(body.createRequestId, createdProduct);
      products.unshift(createdProduct);
      product = createdProduct;
    }
    const lostResponses = body.name === "Sukari White" ? 1 : body.name === "Maharage" ? 3 : 0;
    if (attempts <= lostResponses) {
      if (body.name === "Sukari White") {
        await route.fulfill({ status: 502, contentType: "text/plain", body: "ROUTER_EXTERNAL_TARGET_ERROR\n" });
        return;
      }
      if (body.name === "Maharage" && attempts === 1) {
        await route.fulfill({ status: 502, contentType: "text/plain", body: "An error occurred with this application. ROUTER_EXTERNAL_TARGET_ERROR\n" });
        return;
      }
      if (body.name === "Maharage" && attempts === 2) {
        await route.fulfill({ status: 201, contentType: "application/json", body: '{"product":' });
        return;
      }
      if (body.name === "Maharage" && attempts === 3) {
        await route.fulfill({ status: 201, json: {} });
        return;
      }
      await route.abort("failed");
      return;
    }

    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ product }),
    });
  });

  await page.route("**/*api/products/*", async (route) => {
    if (route.request().method() === "DELETE") {
      productDeleteAttempts += 1;
      if (productDeleteAttempts === 1) {
        await route.abort("failed");
        return;
      }
      const productId = route.request().url().split("/").pop();
      const product = products.find((item) => item.id === productId);
      if (product) product.isActive = false;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ message: "Product deactivated" }) });
      return;
    }
    if (route.request().method() === "GET") {
      const productId = route.request().url().split("/").pop();
      const product = products.find((item) => item.id === productId);
      if (!product) {
        await route.fallback();
        return;
      }
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ product }) });
      return;
    }
    if (route.request().method() !== "PATCH") {
      await route.fallback();
      return;
    }

    const body = JSON.parse(route.request().postData() || "{}");
    expect(body).not.toHaveProperty("currentStock");
    if (body.name === "Failure Product") {
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Could not save product" }) });
      return;
    }
    const productId = route.request().url().split("/").pop();
    const product = products.find((item) => item.id === productId);
    if (product) {
      Object.assign(product, body, {
        supplier: suppliers.find((item) => item.id === body.supplierId) || product.supplier,
      });
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ product }),
    });
  });

  await page.route("**/*api/stock/adjust", async (route) => {
    adjustmentAttempts += 1;
    const body = JSON.parse(route.request().postData() || "{}");
    expect(body.requestKey).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    if (adjustmentRequestKey) expect(body.requestKey).toBe(adjustmentRequestKey);
    else adjustmentRequestKey = body.requestKey;
    const product = products.find((item) => item.id === body.productId);
    if (product && !adjustmentApplied) {
      if (body.type === "IN") product.currentStock += Number(body.quantity);
      if (body.type === "OUT") product.currentStock -= Number(body.quantity);
      if (body.type === "ADJUSTMENT") product.currentStock = Number(body.quantity);
      adjustmentApplied = true;
      await route.abort("failed");
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ product, movement: { id: "move-1" } }),
    });
  });

  await page.route("**/*api/products/import-csv", async (route) => {
    expect(route.request().method()).toBe("POST");
    const body = JSON.parse(route.request().postData() || "{}");
    if (body.csv.includes("Broken price")) {
      await route.fulfill({
        status: 400,
        contentType: "application/json",
        body: JSON.stringify({
          error: "The CSV has errors. Fix them and import again.",
          code: "PRODUCT_CSV_INVALID",
          details: [{ row: 2, field: "buyingPrice", message: "buyingPrice is required" }],
        }),
      });
      return;
    }
    expect(body.csv).toContain("Soda 300ml");
    await route.fulfill({
      status: 201,
      contentType: "application/json",
      body: JSON.stringify({ count: 1, products: [] }),
    });
  });

  await page.goto("/inventory");

  await expect(page.getByRole("heading", { name: /inventory|hifadhi ya bidhaa/i })).toBeVisible();
  await expect(page.getByText("Mchele Super")).toBeVisible();
  await expect(page.getByRole("link", { name: "Share catalog" })).toHaveAttribute("href", "/settings#catalog-sharing");
  await page.getByLabel(/actions for mchele super/i).click();
  await page.getByRole("button", { name: "Hide from catalog" }).click();
  await expect(page.getByText("Hidden from catalog")).toBeVisible();
  await page.getByLabel(/actions for mchele super/i).click();
  await page.getByRole("button", { name: "Show in catalog" }).click();
  await expect(page.getByText("Hidden from catalog")).toHaveCount(0);

  await page.getByRole("button", { name: /add product|ongeza bidhaa/i }).click();
  await expect(page.getByText(/add new product|ongeza bidhaa mpya/i)).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /show this product in the public catalog/i })).toBeChecked();
  await page.getByLabel(/product name|jina la bidhaa/i).fill("Sukari White");
  await page.getByLabel(/sku/i).fill("SKR001");
  await page.getByLabel(/buying price|bei ya kununua/i).fill("3000");
  await page.getByLabel(/selling price|bei ya kuuza/i).fill("3500");
  await page.getByLabel(/current stock|idadi iliyopo/i).fill("8");
  await page.getByLabel(/minimum stock|kiwango cha chini/i).fill("2");
  await page.getByLabel(/^supplier$|^msambazaji$/i).selectOption("sup-1");
  await page.getByLabel(/does not expire|haiishi muda/i).check();
  await page.context().setOffline(true);
  await page.getByLabel(/^save$|^hifadhi$/i).click();
  await expect(page.getByText(/you are offline\. the product was not saved/i)).toBeVisible();
  await expect(page.getByLabel(/product name|jina la bidhaa/i)).toBeEnabled();
  expect(productCreateRequestKeys).toHaveLength(0);
  await page.context().setOffline(false);
  await page.getByLabel(/^save$|^hifadhi$/i).click();

  await expect(page.getByText("Sukari White")).toBeVisible();
  await expect(page.getByText(/tzs 3,500/i)).toBeVisible();
  expect(productCreateRequestKeys).toHaveLength(2);
  expect(productCreateRequestKeys[1]).toBe(productCreateRequestKeys[0]);
  expect(apiRequestIds).toHaveLength(2);
  expect(apiRequestIds[1]).not.toBe(apiRequestIds[0]);
  expect(products.filter((product) => product.name === "Sukari White")).toHaveLength(1);

  await page.getByRole("button", { name: /add product|ongeza bidhaa/i }).click();
  await page.getByLabel(/product name|jina la bidhaa/i).fill("Maharage");
  await page.getByLabel(/buying price|bei ya kununua/i).fill("1000");
  await page.getByLabel(/selling price|bei ya kuuza/i).fill("1500");
  await page.getByLabel(/^save$|^hifadhi$/i).click();
  await expect(page.getByText(/couldn't confirm whether the product was saved/i)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: /inventory/i })).toBeVisible();
  await expect(page.getByLabel(/product name|jina la bidhaa/i)).toHaveValue("Maharage");
  await expect(page.getByLabel(/product name|jina la bidhaa/i)).toBeDisabled();
  await page.context().setOffline(true);
  await page.getByLabel(/^save$|^hifadhi$/i).click();
  await expect(page.getByText(/cannot confirm the previous save yet/i)).toBeVisible();
  expect(productCreateRequestKeys).toHaveLength(4);
  await page.context().setOffline(false);
  await page.getByLabel(/^save$|^hifadhi$/i).click();
  await expect(page.getByText(/couldn't confirm whether the product was saved/i)).toBeVisible();
  await page.getByLabel(/^save$|^hifadhi$/i).click();
  await expect(page.getByText("Maharage")).toBeVisible();
  await expect(page.getByText(/tzs 1,500/i)).toBeVisible();
  expect(productCreateRequestKeys).toHaveLength(6);
  expect(productCreateRequestKeys.slice(2).every((key) => key === productCreateRequestKeys[2])).toBe(true);
  expect(apiRequestIds).toHaveLength(6);
  expect(new Set(apiRequestIds).size).toBe(6);
  expect(products.filter((product) => product.name === "Maharage")).toHaveLength(1);

  await page.getByLabel(/actions for sukari white|vitendo vya sukari white/i).click();
  await page.getByRole("button", { name: /^edit$|^hariri$/i }).click();
  await expect(page.getByText(/edit product|hariri bidhaa/i)).toBeVisible();
  await page.getByLabel(/product name|jina la bidhaa/i).fill("");
  await page.getByLabel(/product name|jina la bidhaa/i).fill("Sukari Brown");
  await page.getByLabel(/selling price|bei ya kuuza/i).fill("");
  await page.getByLabel(/selling price|bei ya kuuza/i).fill("3600");
  await page.getByLabel(/^save$|^hifadhi$/i).click();

  await expect(page.getByText("Sukari Brown")).toBeVisible();
  await expect(page.getByText(/tzs 3,600/i)).toBeVisible();

  await page.getByLabel(/adjust stock sukari brown|rekebisha hifadhi sukari brown/i).click();
  await expect(page.getByText(/adjust stock|rekebisha hifadhi/i)).toBeVisible();
  await page.getByLabel(/set amount|rekebisha/i).click();
  await page.getByLabel(/new quantity|idadi mpya/i).fill("25");
  await page.getByLabel(/note|maelezo/i).fill("Stock take correction");
  await page.getByLabel(/^save$|^hifadhi$/i).click();
  await expect(page.getByText(/25 pcs/)).toBeVisible();
  expect(adjustmentAttempts).toBe(2);
  await expect(page.getByText(/response was lost; the stock change may already be saved/i)).toHaveCount(0);

  await page.getByLabel(/actions for sukari brown|vitendo vya sukari brown/i).click();
  await page.getByRole("button", { name: /^edit$|^hariri$/i }).click();
  await page.getByRole("checkbox", { name: /internal use - not for sale/i }).check();
  await expect(page.getByRole("checkbox", { name: /show this product in the public catalog/i })).toBeDisabled();
  await expect(page.getByLabel(/selling price|bei ya kuuza/i)).toHaveCount(0);
  await page.getByLabel(/^save$|^hifadhi$/i).click();
  await expect(page.getByText("Internal use - not for sale")).toBeVisible();
  await page.getByLabel(/actions for sukari brown|vitendo vya sukari brown/i).click();
  await expect(page.getByRole("button", { name: "Show in catalog" })).toHaveCount(0);
  await page.getByLabel(/actions for sukari brown|vitendo vya sukari brown/i).click();

  await page.getByRole("button", { name: /import csv|ingiza csv/i }).click();
  await expect(page.getByText(/import products from csv|ingiza bidhaa kwa csv/i)).toBeVisible();
  await page.locator('input[type="file"]').setInputFiles({
    name: "products.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("name,buyingPrice,sellingPrice\nSoda 300ml,500,800\n"),
  });
  await page.getByRole("button", { name: /import products|ingiza bidhaa$/i }).click();
  await expect(page.getByText(/1 products imported|bidhaa 1 zimeongezwa/i)).toBeVisible();

  await page.getByRole("button", { name: /import csv|ingiza csv/i }).click();
  await page.locator('input[type="file"]').setInputFiles({
    name: "broken-products.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("name,buyingPrice,sellingPrice\nBroken price,,800\n"),
  });
  await page.getByRole("button", { name: /import products|ingiza bidhaa$/i }).click();
  await expect(page.getByText(/row 2 - buyingPrice/i)).toBeVisible();
  await expect(page.getByText("buyingPrice is required")).toBeVisible();
  await page.getByRole("button", { name: /^cancel$|^ghairi$/i }).click();

  await page.getByLabel(/actions for sukari brown|vitendo vya sukari brown/i).click();
  await page.getByRole("button", { name: /^edit$|^hariri$/i }).click();
  await page.getByLabel(/product name|jina la bidhaa/i).fill("Failure Product");
  await page.getByLabel(/^save$|^hifadhi$/i).click();
  await expect(page.getByText(/could not confirm whether the edit was saved/i)).toBeVisible();
  await expect(page.getByText(/edit product|hariri bidhaa/i)).toBeVisible();
  await page.getByRole("button", { name: /^cancel$|^ghairi$/i }).click();
  await page.getByLabel(/actions for sukari brown|vitendo vya sukari brown/i).click();
  await page.getByRole("button", { name: /delete product|futa bidhaa/i }).click();
  await page.getByRole("button", { name: /delete product|futa bidhaa/i }).last().click();
  await expect(page.locator('p[role="alert"]')).toContainText(/product is still in inventory/i);
  await page.getByRole("button", { name: /delete product|futa bidhaa/i }).last().click();
  await expect(page.getByText("Product hidden from inventory.")).toBeVisible();
  expect(productDeleteAttempts).toBe(2);

  await page.setViewportSize({ width: 390, height: 844 });
  const hasHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(hasHorizontalOverflow).toBe(false);
});

test("inventory search debounces product requests and loads summary independently", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("dukapilot_language", "en"));
  const productQueries: string[] = [];
  let summaryRequests = 0;

  await page.route("**/*api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/auth/me")) {
      return route.fulfill({ json: { user: { name: "Owner", role: "MERCHANT", language: "en", shop: { name: "Test Shop" } } } });
    }
    if (url.pathname.endsWith("/products/summary")) {
      summaryRequests += 1;
      return route.fulfill({ json: { summary: { total: 1, lowStock: 0, outOfStock: 0, inStock: 1, expiringSoon: 0, expired: 0 } } });
    }
    if (url.pathname.endsWith("/products")) {
      const search = url.searchParams.get("search") || "";
      productQueries.push(search);
      const products = search.toLowerCase().includes("rice")
        ? [{ id: "rice-1", name: "Rice Flour", unit: "kg", currentStock: 4, minimumStock: 1, sellingPrice: 2000, isActive: true }]
        : [];
      return route.fulfill({ json: { products, pagination: { page: 1, limit: 50, total: products.length, totalPages: products.length ? 1 : 0 } } });
    }
    if (url.pathname.endsWith("/suppliers")) return route.fulfill({ json: { suppliers: [] } });
    if (url.pathname.endsWith("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    if (url.pathname.endsWith("/notifications")) return route.fulfill({ json: { items: [], unreadCount: 0 } });
    return route.fulfill({ json: {} });
  });

  await page.goto("/inventory");
  await expect(page.getByRole("heading", { name: "Inventory" })).toBeVisible();
  await page.waitForTimeout(400);
  const initialSummaryRequests = summaryRequests;
  const search = page.getByRole("textbox", { name: "Search products" });
  await search.fill("rice");
  await expect(page.getByText("Rice Flour")).toBeVisible();
  expect(productQueries.filter((value) => value === "rice")).toHaveLength(1);
  expect(initialSummaryRequests).toBeGreaterThan(0);
  expect(summaryRequests).toBe(initialSummaryRequests);
});

test("inventory cancels a superseded search and retries a temporary gateway failure", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("dukapilot_language", "en"));
  let releaseOldSearch: (() => void) | undefined;
  const oldSearchHeld = new Promise<void>((resolve) => { releaseOldSearch = resolve; });
  let oldSearchStarted = false;
  let latestAttempts = 0;
  const failedRequests: string[] = [];
  page.on("requestfailed", (request) => failedRequests.push(request.url()));
  await page.route("**/*api/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/auth/me")) return route.fulfill({ json: { user: { name: "Owner", role: "MERCHANT", shop: { name: "Test Shop" } } } });
    if (url.pathname.endsWith("/products/summary")) return route.fulfill({ json: { summary: { total: 1 } } });
    if (url.pathname.endsWith("/products")) {
      const search = url.searchParams.get("search");
      if (search === "old") {
        oldSearchStarted = true;
        await oldSearchHeld;
        return route.fulfill({ json: { products: [] } }).catch(() => {});
      }
      if (search === "rice") {
        latestAttempts++;
        if (latestAttempts === 1) return route.fulfill({ status: 502, contentType: "text/plain", body: "ROUTER_EXTERNAL_TARGET_ERROR\n" });
        return route.fulfill({ json: { products: [{ id: "rice-1", name: "Rice Flour", unit: "kg", currentStock: 4, minimumStock: 1, sellingPrice: 2000, isActive: true }] } });
      }
      if (search === "broken") return route.fulfill({ status: 502, contentType: "text/plain", body: "ROUTER_EXTERNAL_TARGET_ERROR\n" });
      return route.fulfill({ json: { products: [] } });
    }
    if (url.pathname.endsWith("/suppliers")) return route.fulfill({ json: { suppliers: [] } });
    if (url.pathname.endsWith("/notifications")) return route.fulfill({ json: { items: [], unreadCount: 0 } });
    if (url.pathname.endsWith("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    return route.fulfill({ json: {} });
  });
  try {
    await page.goto("/inventory");
    const search = page.getByRole("textbox", { name: "Search products" });
    await search.fill("old");
    await expect.poll(() => oldSearchStarted).toBe(true);
    await search.fill("rice");
    await expect(page.getByText("Rice Flour")).toBeVisible();
    expect(latestAttempts).toBe(2);
    await expect.poll(() => failedRequests.some((url) => url.includes("search=old"))).toBe(true);
    await search.fill("broken");
    await expect(page.getByRole("main").getByRole("alert")).toContainText("DukaPilot has a temporary server problem");
    await expect(page.getByText("ROUTER_EXTERNAL_TARGET_ERROR")).toHaveCount(0);
  } finally {
    releaseOldSearch?.();
  }
});

for (const committed of [true, false]) {
  test(`uncertain product edit checks server before retry (server committed: ${committed})`, async ({ page }) => {
    await page.setViewportSize({ width: committed ? 320 : 1440, height: 844 });
    await page.addInitScript(() => localStorage.setItem("dukapilot_language", "en"));
    const product = { id: "p1", name: "Rice", unit: "kg", buyingPrice: 1000, sellingPrice: 1500, currentStock: 4, minimumStock: 1, isActive: true, doesNotExpire: true, isCatalogVisible: true, supplier: null };
    let edits = 0;
    await page.route("**/*api/**", async (route) => {
      const url = new URL(route.request().url());
      const path = url.pathname.replace(/^\/_?api/, "");
      if (path === "/auth/me") return route.fulfill({ json: { user: { id: "owner", role: "MERCHANT", shop: { id: "shop", name: "Shop" } } } });
      if (path === "/products/summary") return route.fulfill({ json: { summary: { total: 1 } } });
      if (path === "/products/p1" && route.request().method() === "PATCH") {
        edits++;
        if (committed) product.name = "Rice New";
        return route.abort("failed");
      }
      if (path === "/products/p1") return route.fulfill({ json: { product } });
      if (path === "/products") return route.fulfill({ json: { products: [product] } });
      if (path === "/suppliers") return route.fulfill({ json: { suppliers: [] } });
      if (path === "/notifications") return route.fulfill({ json: { items: [], unreadCount: 0 } });
      if (path === "/subscription/status") return route.fulfill({ json: { status: "active", daysLeft: 30 } });
      return route.fulfill({ json: {} });
    });
    await page.goto("/inventory");
    await page.getByLabel(/actions for rice/i).click();
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByLabel(/product name/i).fill("Rice New");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText(/could not confirm whether the edit was saved/i)).toBeVisible();
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "Check current server version" }).click();
    await expect(page.locator("p").filter({ hasText: "Current server version:" })).toContainText(committed ? "Rice New" : "Rice");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(edits).toBe(1);
    if (committed) {
      await page.getByRole("button", { name: "Discard draft and load server version" }).click();
      await expect(page.getByLabel(/product name/i)).toHaveValue("Rice New");
    } else {
      await page.getByRole("button", { name: "Continue with my draft" }).click();
      await expect(page.getByLabel(/product name/i)).toHaveValue("Rice New");
      await expect(page.getByRole("button", { name: "Save", exact: true })).toBeEnabled();
    }
    expect(edits).toBe(1);
  });
}

test("inventory shows the real total and lets merchants reach later product pages", async ({ page }) => {
  const products = Array.from({ length: 101 }, (_, index) => ({
    id: `prod-${index + 1}`,
    name: `Product ${String(index + 1).padStart(3, "0")}`,
    sku: `SKU${index + 1}`,
    unit: "pcs",
    buyingPrice: 1000,
    sellingPrice: 1500,
    currentStock: 10,
    minimumStock: 5,
    isActive: true,
    expiryDate: null,
    doesNotExpire: true,
  }));

  await page.addInitScript(() => {
    window.localStorage.setItem("dukapilot_token", "playwright-merchant-token");
  });

  await page.route("**/*api/auth/me", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ user: { name: "Test Merchant", role: "MERCHANT", language: "en", shop: { name: "Test Shop" } } }),
    });
  });
  await page.route("**/*api/products/summary", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ summary: { total: products.length, lowStock: 0, outOfStock: 0, inStock: products.length, expiringSoon: 0, expired: 0 } }) });
  });
  await page.route("**/*api/suppliers", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ suppliers: [] }) });
  });
  await page.route("**/*api/subscription/status", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "active", daysLeft: 30 }) });
  });
  await page.route("**/*api/notifications", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [], unreadCount: 0 }) });
  });
  await page.route("**/*api/products?*", async (route) => {
    const url = new URL(route.request().url());
    const currentPage = Number(url.searchParams.get("page") || "1");
    const limit = Number(url.searchParams.get("limit") || "50");
    const start = (currentPage - 1) * limit;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        products: products.slice(start, start + limit),
        pagination: { page: currentPage, limit, total: products.length, totalPages: Math.ceil(products.length / limit) },
      }),
    });
  });

  await page.goto("/inventory");

  await expect(page.getByText("101", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Product 001")).toBeVisible();
  await expect(page.getByText("Product 101")).not.toBeVisible();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("Product 051")).toBeVisible();
  await expect(page.getByText("51-100 of 101 products")).toBeVisible();
  await page.getByRole("button", { name: "Next page" }).click();
  await expect(page.getByText("Product 101")).toBeVisible();
  await expect(page.getByText("101-101 of 101 products")).toBeVisible();
});

test("stock staff can load inventory without an admin-access warning", async ({ page }) => {
  const products = [{
    id: "staff-product-1",
    name: "Brake Pads",
    unit: "pcs",
    buyingPrice: 12000,
    sellingPrice: 18000,
    currentStock: 7,
    minimumStock: 2,
    isActive: true,
    expiryDate: null,
    doesNotExpire: true,
  }];

  await page.addInitScript(() => {
    window.localStorage.setItem("dukapilot_token", "playwright-stock-staff-token");
  });
  await page.route("**/*api/auth/me", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        user: {
          name: "KD Team",
          role: "MERCHANT",
          language: "en",
          shop: { name: "KD Spare Parts" },
          staff: { role: "CASHIER", permissions: { canSell: true, canManageStock: true, canManageFarm: false, canManageStaff: false, canViewReports: false, canRecordExpenses: false, canManageCashSessions: false, canViewQuotations: false } },
        },
      }),
    });
  });
  await page.route("**/*api/products/summary", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ summary: { total: products.length, lowStock: 0, outOfStock: 0, inStock: products.length, expiringSoon: 0, expired: 0 } }) });
  });
  await page.route("**/*api/products?*", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ products }) });
  });
  await page.route("**/*api/suppliers", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ suppliers: [] }) });
  });
  await page.route("**/*api/subscription/status", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "active", daysLeft: 30 }) });
  });
  await page.route("**/*api/notifications", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [], unreadCount: 0 }) });
  });

  await page.goto("/inventory");

  await expect(page.getByText("Brake Pads")).toBeVisible();
  await expect(page.getByText("Platform admin access is not available to staff sessions")).not.toBeVisible();
});

test("stock staff without Reports cannot open purchase receiving or supplier orders", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.addInitScript(() => {
    window.localStorage.setItem("dukapilot_token", "playwright-stock-staff-token");
  });
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (!/^\/_?api\//.test(url.pathname)) return route.continue();
    const path = url.pathname.replace(/^\/_?api/, "");
    if (path === "/auth/me") {
      return route.fulfill({ json: {
        user: {
          name: "Stock Clerk",
          role: "MERCHANT",
          language: "en",
          shop: { name: "Test Shop" },
          staff: { role: "STOCK_CLERK", permissions: { canSell: false, canManageStock: true, canManageFarm: false, canManageStaff: false, canViewReports: false, canRecordExpenses: false, canManageCashSessions: false, canViewQuotations: false } },
        },
      } });
    }
    if (path === "/products/low-stock") return route.fulfill({ json: { products: [], total: 0 } });
    if (path === "/subscription/status") return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    if (path === "/notifications") return route.fulfill({ json: { items: [], unreadCount: 0 } });
    if (path === "/products") return route.fulfill({ json: { products: [] } });
    if (path === "/suppliers") return route.fulfill({ json: { suppliers: [] } });
    if (path === "/stock-receipts" || path === "/orders") return route.fulfill({ status: 403, json: { error: "Permission denied" } });
    return route.fulfill({ json: {} });
  });

  await page.goto("/receiving");

  await expect(page).toHaveURL(/\/inventory$/);
  await expect(page.getByRole("link", { name: "Receive stock" })).toHaveCount(0);

  await page.goto("/orders");
  await expect(page).toHaveURL(/\/inventory$/);
  await expect(page.locator('a[href="/orders"]')).toHaveCount(0);
  expect(pageErrors).toEqual([]);
});

test("inventory filters stock status, supplier, and expiry without hiding other products", async ({ page }) => {
  const suppliers = [
    { id: "supplier-1", name: "Jumla Traders", phone: "+255700000001" },
    { id: "supplier-2", name: "Mtaa Parts", phone: "+255700000002" },
  ];
  const products = [
    { id: "available", name: "Brake Pads", unit: "pcs", buyingPrice: 12000, sellingPrice: 18000, currentStock: 12, minimumStock: 5, isActive: true, doesNotExpire: true, supplier: suppliers[0] },
    { id: "low", name: "Engine Oil", unit: "litre", buyingPrice: 8000, sellingPrice: 12000, currentStock: 2, minimumStock: 5, isActive: true, doesNotExpire: false, expiryDate: "2026-10-01T00:00:00.000Z", supplier: suppliers[0] },
    { id: "out", name: "Spark Plug", unit: "pcs", buyingPrice: 3000, sellingPrice: 5000, currentStock: 0, minimumStock: 3, isActive: true, doesNotExpire: true, supplier: suppliers[1] },
    { id: "expired", name: "Expired Coolant", unit: "litre", buyingPrice: 5000, sellingPrice: 8000, currentStock: 8, minimumStock: 2, isActive: true, doesNotExpire: false, expiryDate: "2026-01-01T00:00:00.000Z", supplier: suppliers[1] },
  ];

  await page.addInitScript(() => {
    window.localStorage.setItem("dukapilot_token", "playwright-merchant-token");
  });
  await page.route("**/*api/auth/me", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ user: { name: "Test Merchant", role: "MERCHANT", language: "en", shop: { name: "Test Shop" } } }),
    });
  });
  await page.route("**/*api/products/summary", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ summary: { total: 4, lowStock: 1, outOfStock: 1, inStock: 3, expiringSoon: 1, expired: 1 } }),
    });
  });
  await page.route("**/*api/suppliers", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ suppliers }) });
  });
  await page.route("**/*api/subscription/status", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "active", daysLeft: 30 }) });
  });
  await page.route("**/*api/notifications", async (route) => {
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [], unreadCount: 0 }) });
  });
  await page.route("**/*api/products?*", async (route) => {
    const url = new URL(route.request().url());
    const stockStatus = url.searchParams.get("stockStatus") || "ALL";
    const expiryStatus = url.searchParams.get("expiryStatus") || "ALL";
    const supplierId = url.searchParams.get("supplierId") || "";
    const filtered = products.filter((product) => {
      if (stockStatus === "LOW" && !(product.currentStock > 0 && product.currentStock <= product.minimumStock)) return false;
      if (stockStatus === "OUT" && product.currentStock !== 0) return false;
      if (stockStatus === "IN_STOCK" && product.currentStock <= 0) return false;
      if (expiryStatus === "EXPIRING_SOON" && product.id !== "low") return false;
      if (expiryStatus === "EXPIRED" && product.id !== "expired") return false;
      return !supplierId || product.supplier?.id === supplierId;
    });
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ products: filtered, pagination: { page: 1, limit: 50, total: filtered.length, totalPages: 1 } }),
    });
  });

  await page.goto("/inventory");
  await expect(page.getByText("Brake Pads")).toBeVisible();

  await page.getByRole("button", { name: /low stock/i }).click();
  await expect(page.getByText("Engine Oil")).toBeVisible();
  await expect(page.getByText("Spark Plug")).not.toBeVisible();

  await page.getByRole("button", { name: /out of stock/i }).click();
  await expect(page.getByText("Spark Plug")).toBeVisible();
  await expect(page.getByText("Engine Oil")).not.toBeVisible();

  await page.getByRole("button", { name: /all products/i }).click();
  await page.getByLabel("Expiry").selectOption("EXPIRED");
  await expect(page.getByText("Expired Coolant")).toBeVisible();
  await expect(page.getByText("Brake Pads")).not.toBeVisible();

  await page.getByRole("button", { name: /clear filters/i }).click();
  await page.getByLabel("Supplier filter").selectOption("supplier-1");
  await expect(page.getByText("Brake Pads")).toBeVisible();
  await expect(page.getByText("Engine Oil")).toBeVisible();
  await expect(page.getByText("Spark Plug")).not.toBeVisible();
});

for (const recovery of ["manual", "reconnect"]) test(`inventory makes unavailable counts explicit and supports ${recovery} recovery`, async ({ page }) => {
  let summaryAttempts = 0;
  let allowSummarySuccess = false;
  await page.addInitScript(() => localStorage.setItem("dukapilot_token", "playwright-merchant-token"));
  await page.route("**/*api/**", async (route) => {
    const url = route.request().url();
    if (url.includes("/auth/me")) return route.fulfill({ json: { user: { id: "owner-1", name: "Amina", role: "MERCHANT", language: "en", shop: { id: "shop-1", name: "Amina Shop" } } } });
    if (url.includes("/products/summary")) {
      summaryAttempts += 1;
      if (!allowSummarySuccess) return route.abort("failed");
      return route.fulfill({ json: { summary: { total: 3, lowStock: 1, outOfStock: 0, inStock: 3, expiringSoon: 0, expired: 0 } } });
    }
    if (url.includes("/products?")) return route.fulfill({ json: { products: [], pagination: { page: 1, limit: 50, total: 0, totalPages: 0 } } });
    if (url.includes("/suppliers")) return route.fulfill({ json: { suppliers: [] } });
    if (url.includes("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    if (url.includes("/notifications")) return route.fulfill({ json: { items: [], unreadCount: 0 } });
    return route.fulfill({ json: {} });
  });

  await page.goto("/inventory");
  await expect(page.getByText("Stock counts are unavailable right now; unavailable does not mean zero.")).toBeVisible();
  await expect(page.getByRole("button", { name: /All Products.*-/ })).toBeVisible();
  const failedAttempts = summaryAttempts;
  allowSummarySuccess = true;
  if (recovery === "manual") await page.getByRole("button", { name: "Retry" }).first().click();
  else await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect.poll(() => summaryAttempts).toBe(failedAttempts + 1);
  await expect(page.getByRole("button", { name: /All Products.*3/ })).toBeVisible();
});

test("compare supplier quotes before placing an order and invalidate changed quantities", async ({ page }) => {
  const posted: unknown[] = [];
  const suppliers = [{ id: "a", name: "Alpha", phone: "0712345678", acceptsPortalQuotes: true }, { id: "b", name: "Beta" }];
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/*api/**", async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.endsWith("/auth/me")) return route.fulfill({ json: { user: { name: "Owner", role: "MERCHANT", language: "en", shop: { id: "shop", name: "Test Shop" } } } });
    if (path.endsWith("/orders")) {
      if (route.request().method() === "POST") {
        posted.push(route.request().postDataJSON());
        return route.fulfill({ json: { order: { id: "one" }, whatsappMessage: null } });
      }
      return route.fulfill({ json: { orders: [] } });
    }
    if (path.endsWith("/orders/quote-requests") && route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toMatchObject({ supplierId: "a", items: [{ productId: "rice", quantity: 1 }] });
      return route.fulfill({ json: { request: { id: "quote", response: null } } });
    }
    if (path.endsWith("/orders/quote-requests/quote")) return route.fulfill({ json: { request: {
      id: "quote", response: { prices: [2000], delivery: 0, note: "Delivery tomorrow" },
    } } });
    if (path.endsWith("/suppliers")) return route.fulfill({ json: { suppliers } });
    if (path.includes("/suppliers/")) return route.fulfill({ json: { supplier: { catalogProducts: [] } } });
    if (path.endsWith("/products")) return route.fulfill({ json: { products: url.searchParams.has("search") ? [] : [
      { id: "rice", name: "Rice", unit: "kg", buyingPrice: 1888, currentStock: 2, minimumStock: 4 },
    ] } });
    if (path.endsWith("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    return route.fulfill({ json: { items: [], products: [], unreadCount: 0 } });
  });
  await page.goto("/orders");
  await page.getByRole("button", { name: "New Order" }).first().click();
  await page.getByRole("button", { name: /^Rice\b/ }).click();
  await page.getByLabel("Search inventory products").fill("other");
  await expect(page.getByRole("button", { name: /^Rice\b/ })).toHaveCount(0);
  const open = page.getByText("Request and compare quotes");
  await open.click();
  await expect(page.getByLabel("Quote request")).toHaveValue(/Rice × 1 kg/);
  const bid = async (id: string, price: string, delivery: string) => {
    await page.getByRole("combobox", { name: /Quote from/ }).selectOption(id);
    await page.getByLabel("Price per kg").fill(price);
    await page.getByLabel("Delivery (TZS)").fill(delivery);
  };
  await page.getByRole("combobox", { name: /Quote from/ }).selectOption("a");
  await page.getByRole("button", { name: "Send quote request to portal" }).click();
  await expect(page.getByText("Awaiting a reply in the supplier portal.")).toBeVisible();
  await page.getByRole("button", { name: "Check for supplier reply" }).click();
  await expect(page.getByText(/Delivery tomorrow/)).toBeVisible();
  await expect(page.getByLabel("Price per kg")).toHaveValue("2,000");
  await expect(page.getByRole("link", { name: "Open quote request in WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/255712345678\?text=/);
  await page.getByLabel("Valid through (optional)").fill("2025-01-01");
  await expect(page.getByRole("button", { name: "Use quote from Alpha" })).toBeDisabled();
  await page.getByLabel("Valid through (optional)").fill("");
  await page.getByRole("button", { name: "Use quote from Alpha" }).click();
  await page.getByLabel("Rice quantity").fill("2");
  await expect(page.getByRole("button", { name: "Place Order" })).toBeDisabled();
  await open.click();
  await expect(page.getByLabel("Quote request")).toHaveValue(/Rice × 2 kg/);
  await bid("a", "2000", "1500");
  await bid("b", "2250", "500");
  const options = page.getByRole("button", { name: /Use quote from/ });
  await expect(options).toHaveCount(2);
  await expect(options.first()).toHaveAccessibleName("Use quote from Beta");
  await options.first().click();
  await expect(page.getByText(/Goods · TZS 4,500/)).toBeVisible();
  await expect(page.getByText(/delivery cost when receiving stock · TZS 500/)).toBeVisible();
  expect(posted).toHaveLength(0);
  await page.getByRole("button", { name: "Place Order" }).click();
  await expect.poll(() => posted.length).toBe(1);
  expect(posted[0]).toEqual({ supplierId: "b", items: [{ productId: "rice", quantity: 2, unitPrice: 2250 }] });
});

test("staff request approval with quotes, owner reviews and converts once on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let staff = true;
  let approved = false;
  let decisions = 0;
  const posted: { requestKey: string; offers: { total: number }[] }[] = [];
  await page.route("**/*api/**", async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.endsWith("/auth/me")) return route.fulfill({ json: { user: {
      id: "owner", name: "Owner", role: "MERCHANT", language: "en", shop: { id: "shop", name: "Test" },
    } } });
    if (path.endsWith("/orders")) {
      expect(route.request().method()).toBe("GET");
      return route.fulfill({ json: { orders: [], isStaff: staff, approvalRequired: true } });
    }
    if (path.endsWith("/orders/requests")) {
      if (route.request().method() === "POST") {
        posted.push(route.request().postDataJSON());
        return route.fulfill({ status: posted.length === 1 ? 409 : 201, json: posted.length === 1 ? { error: "Retry this" } : { id: "req" } });
      }
      return route.fulfill({ json: { requests: approved ? [] : [{
        id: "req", submittedAt: "2026-12-12T08:00:00Z", status: "PENDING", staffName: "Buyer",
        snapshot: { supplierId: "a", supplierName: "Alpha", totalAmount: 1300,
          lines: [{ name: "Rice", unit: "kg", quantity: 1, productId: "rice", unitPrice: 1300 }],
          quotes: [{ supplierId: "a", name: "Alpha", delivery: 300, total: 1600, unitPrices: [1300] }] },
      }] } });
    }
    if (path.endsWith("/requests/req/decision")) {
      expect(route.request().postDataJSON().status).toBe("APPROVED");
      decisions++;
      approved = true;
      return route.fulfill({ json: { request: {} } });
    }
    if (path.endsWith("/suppliers")) return route.fulfill({ json: { suppliers: [{ id: "a", name: "Alpha" }] } });
    if (path.endsWith("/suppliers/a")) return route.fulfill({ json: { supplier: { catalogProducts: [] } } });
    if (path.endsWith("/products")) return route.fulfill({ json: { products: [{ id: "rice", name: "Rice", unit: "kg", currentStock: 2 }] } });
    if (path.endsWith("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    return route.fulfill({ json: { items: [], products: [], unreadCount: 0 } });
  });
  await page.goto("/orders");
  await page.getByRole("button", { name: "New Order" }).click();
  await expect(page.getByRole("button", { name: "Request approval" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Place Order" })).toHaveCount(0);
  await page.getByRole("button", { name: /^Rice/ }).click();
  await page.getByText("Request and compare quotes").click();
  await page.getByRole("combobox", { name: /Quote from/ }).selectOption("a");
  await page.getByLabel("Price per kg").fill("1300");
  await page.getByLabel("Delivery (TZS)").fill("300");
  await page.getByRole("button", { name: "Use quote from Alpha" }).click();
  await page.getByRole("button", { name: "Request approval" }).click();
  await expect.poll(() => posted.length).toBe(1);
  await page.getByRole("button", { name: "Request approval" }).click();
  await expect.poll(() => posted.length).toBe(2);
  expect(posted[0].requestKey).toBeTruthy();
  expect(posted[1]).toEqual(posted[0]);
  expect(posted[1].offers[0].total).toBe(1600);
  staff = false;
  await page.reload();
  await page.getByText("Purchase requests", { exact: true }).click();
  await page.getByText(/Offers including delivery/).click();
  await expect(page.getByText(/Alpha · TZS 1,600/)).toBeVisible();
  await page.getByRole("button", { name: "Approve and create order" }).click();
  await expect(page.getByText("No requests here.")).toBeVisible();
  expect(decisions).toBe(1);
});

test("supplier performance shows received value and delivery history in the selected period", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let requested = "";
  await page.route("**/*api/**", async route => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/auth/me")) return route.fulfill({ json: { user: {
      id: "owner", role: "MERCHANT", language: "en", name: "Owner", shop: { id: "branch", name: "Shop" },
    } } });
    if (url.pathname.endsWith("/orders/supplier-performance")) {
      requested = url.searchParams.get("from") || "";
      return route.fulfill({ json: { suppliers: [{ id: "supplier", name: "Kiboko Traders",
        orders: 3, delivered: 2, cancelled: 1, measured: 2, averageFirstReceiptDays: 1.5,
        receipts: 4, receivedValue: "35000" }], more: false } });
    }
    if (url.pathname.endsWith("/orders")) return route.fulfill({ json: { orders: [] } });
    if (url.pathname.endsWith("/suppliers")) return route.fulfill({ json: { suppliers: [] } });
    if (url.pathname.endsWith("/subscription/status")) return route.fulfill({ json: { status: "active", daysLeft: 30 } });
    return route.fulfill({ json: { items: [], products: [], unreadCount: 0 } });
  });
  await page.goto("/orders");
  await page.getByText("Supplier performance", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "Kiboko Traders" })).toBeVisible();
  await expect(page.getByText("TZS 35,000")).toBeVisible();
  await expect(page.getByText("1.5 (2)", { exact: true })).toBeVisible();
  await page.getByLabel("From", { exact: true }).fill("2026-12-01");
  await expect.poll(() => requested).toBe("2026-12-01");
});
