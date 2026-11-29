import { expect, test } from "@playwright/test";

test("local and international mobile numbers reach login in the same format", async ({ page }) => {
  const phones: string[] = [];
  await page.addInitScript(() => localStorage.setItem("dukapilot_language", "en"));
  await page.route("**/*api/auth/login", async (route) => {
    phones.push(route.request().postDataJSON().phone);
    return route.fulfill({ status: 401, json: { error: "Invalid phone or PIN" } });
  });
  await page.goto("/");
  for (const phone of ["0754 321 098", "255754321098", "+255754321098", "0654321098"]) {
    await page.locator("#auth-phone").fill(phone);
    await page.locator("#auth-pin").fill("1234");
    await page.locator('form button[type="submit"]').click();
    await expect.poll(() => phones.length).toBe(["0754 321 098", "255754321098", "+255754321098", "0654321098"].indexOf(phone) + 1);
  }
  expect(phones).toEqual(["+255754321098", "+255754321098", "+255754321098", "+255654321098"]);
});

test("PIN recovery accepts a local mobile number", async ({ page }) => {
  let requestedPhone = "";
  await page.addInitScript(() => localStorage.setItem("dukapilot_language", "en"));
  await page.route("**/*api/auth/otp/channels", (route) => route.fulfill({ json: { sms: true, whatsapp: false } }));
  await page.route("**/*api/auth/otp/request", (route) => {
    requestedPhone = route.request().postDataJSON().phone;
    return route.fulfill({ json: { message: "If registered, an OTP has been sent." } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: /forgot.*pin/i }).click();
  await page.locator('input[type="tel"]').fill("0654 321 098");
  await page.locator('form button[type="submit"]').click();
  await expect.poll(() => requestedPhone).toBe("+255654321098");
});

test("registration submits a local number and the chosen language", async ({ page }) => {
  let registration: Record<string, unknown> | null = null;
  await page.addInitScript(() => localStorage.setItem("dukapilot_language", "en"));
  await page.route("**/*api/auth/register", (route) => {
    registration = route.request().postDataJSON();
    return route.fulfill({ status: 400, json: { error: "Test registration" } });
  });
  await page.goto("/register");
  await page.locator("#register-name").fill("Test merchant");
  await page.locator("#auth-phone").fill("0754321098");
  await page.locator("#auth-pin").fill("1234");
  await page.locator('input[autocomplete="new-password"]').last().fill("1234");
  await page.locator('input[type="checkbox"]').check();
  await page.locator('form button[type="submit"]').click();
  await expect.poll(() => registration).toMatchObject({ phone: "+255754321098", language: "en" });
});

test("a public language choice is sent at sign-in and survives navigation", async ({ page }) => {
  let login: Record<string, unknown> | null = null;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(/.*\/_?api\/.*/, async (route) => {
    const path = new URL(route.request().url()).pathname.replace(/^.*\/_?api/, "");
    if (path === "/auth/login") {
      login = route.request().postDataJSON();
      return route.fulfill({ json: { user: { id: "owner-1", role: "MERCHANT", language: "en", shop: { id: "shop-1", name: "Test" } } } });
    }
    if (path === "/auth/me") return route.fulfill({ json: { user: { id: "owner-1", role: "MERCHANT", language: "en", name: "Test", shop: { id: "shop-1", name: "Test" } } } });
    if (path === "/products/low-stock") return route.fulfill({ json: { products: [], total: 0 } });
    if (path === "/products") return route.fulfill({ json: { products: [], pagination: { total: 0, page: 1, limit: 25, totalPages: 0 } } });
    if (path === "/suppliers") return route.fulfill({ json: { suppliers: [] } });
    if (path === "/notifications") return route.fulfill({ json: { items: [], unreadCount: 0 } });
    if (path === "/subscription/status") return route.fulfill({ json: { status: "active", isActive: true } });
    return route.fulfill({ json: {} });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Switch to English" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "Badilisha lugha kuwa Kiswahili" })).toBeVisible();
  await page.locator("#auth-phone").fill("0754321098");
  await page.locator("#auth-pin").fill("1234");
  await page.locator('form button[type="submit"]').click();
  await expect.poll(() => login).toMatchObject({ phone: "+255754321098", language: "en" });
  await expect(page).toHaveURL(/\/dashboard/);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("dukapilot_language"))).toBe("en");
  expect(await page.evaluate(() => sessionStorage.getItem("dukapilot_public_language_choice"))).toBeNull();
});

test("sign-in without an explicit new language does not overwrite the account preference", async ({ page }) => {
  let login: Record<string, unknown> | null = null;
  await page.addInitScript(() => localStorage.setItem("dukapilot_language", "en"));
  await page.route("**/*api/auth/login", (route) => {
    login = route.request().postDataJSON();
    return route.fulfill({ status: 401, json: { error: "Invalid phone or PIN" } });
  });
  await page.goto("/");
  await page.locator("#auth-phone").fill("0754321098");
  await page.locator("#auth-pin").fill("1234");
  await page.locator('form button[type="submit"]').click();
  await expect.poll(() => login).not.toBeNull();
  expect(login).not.toHaveProperty("language");
});

test("pricing retains a language selected after opening a language-specific link", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pricing?lang=en");
  await expect(page.getByRole("button", { name: "Badilisha lugha kuwa Kiswahili" })).toBeVisible();
  await page.getByRole("button", { name: "Badilisha lugha kuwa Kiswahili" }).click();
  await expect(page).toHaveURL(/lang=sw/);
  await page.reload();
  await expect(page.getByRole("button", { name: "Switch to English" })).toBeVisible();
});

test("settings saves language across navigation and reports an unsuccessful save", async ({ page }) => {
  let language = "sw";
  let rejectChange = false;
  let sessionReads = 0;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(/.*\/_?api\/.*/, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^.*\/_?api/, "");
    if (path === "/auth/me") { sessionReads++; return route.fulfill({ json: { user: { id: "owner-1", name: "Amina", role: "MERCHANT", language, shop: { id: "shop-1", name: "Shop" } } } }); }
    if (path === "/settings/language") {
      if (rejectChange) return route.fulfill({ status: 503, json: { error: "Unavailable" } });
      language = req.postDataJSON().language;
      return route.fulfill({ json: { language } });
    }
    if (path === "/settings") return route.fulfill({ json: { settings: { name: "Amina", role: "MERCHANT", language, shop: { id: "shop-1", name: "Shop", location: "Dar", category: "general" } } } });
    if (path === "/products/low-stock") return route.fulfill({ json: { products: [], total: 0 } });
    if (path === "/notifications") return route.fulfill({ json: { items: [], unreadCount: 0 } });
    if (path === "/subscription/status") return route.fulfill({ json: { status: "active", isActive: true } });
    if (path === "/suppliers") return route.fulfill({ json: { suppliers: [] } });
    if (path === "/products") return route.fulfill({ json: { products: [], pagination: { total: 0, page: 1, limit: 25, totalPages: 0 } } });
    return route.fulfill({ json: {} });
  });
  await page.goto("/settings");
  const section = page.getByRole("heading", { name: "Lugha", exact: true }).locator("../..");
  await section.getByRole("button", { name: "English", exact: true }).click();
  await expect.poll(() => language).toBe("en");
  await expect(page.getByRole("heading", { name: "Language", exact: true }).locator("../..").getByRole("button", { name: "English", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await page.getByRole("link", { name: "Inventory", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Inventory", exact: true })).toBeVisible();
  expect(sessionReads).toBeGreaterThan(1);
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await page.getByRole("link", { name: "Settings", exact: true }).click();
  rejectChange = true;
  const englishSection = page.getByRole("heading", { name: "Language", exact: true }).locator("../..");
  await englishSection.getByRole("button", { name: "Kiswahili", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Could not confirm the language change" })).toBeVisible();
  await expect(englishSection.getByRole("button", { name: "English", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("the navigation menu saves the language for the next in-app page", async ({ page }) => {
  let language = "sw";
  let sessionReads = 0;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(/.*\/_?api\/.*/, async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname.replace(/^.*\/_?api/, "");
    if (path === "/auth/me") { sessionReads++; return route.fulfill({ json: { user: { id: "owner-1", name: "Amina", role: "MERCHANT", language, shop: { id: "shop-1", name: "Shop" } } } }); }
    if (path === "/auth/language") { language = req.postDataJSON().language; return route.fulfill({ json: { language } }); }
    if (path === "/settings") return route.fulfill({ json: { settings: { name: "Amina", role: "MERCHANT", language, shop: { id: "shop-1", name: "Shop", location: "Dar", category: "general" } } } });
    if (path === "/products/low-stock") return route.fulfill({ json: { products: [], total: 0 } });
    if (path === "/products") return route.fulfill({ json: { products: [], pagination: { total: 0, page: 1, limit: 25, totalPages: 0 } } });
    if (path === "/suppliers") return route.fulfill({ json: { suppliers: [] } });
    if (path === "/notifications") return route.fulfill({ json: { items: [], unreadCount: 0 } });
    if (path === "/subscription/status") return route.fulfill({ json: { status: "active", isActive: true } });
    return route.fulfill({ json: {} });
  });
  await page.goto("/settings");
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  await page.getByRole("button", { name: "Kiingereza", exact: true }).click();
  await expect.poll(() => language).toBe("en");
  await expect(page.getByRole("button", { name: "English", exact: true }).first()).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("link", { name: "Inventory", exact: true }).click();
  await expect(page).toHaveURL(/\/inventory/);
  await expect(page.getByRole("heading", { name: "Inventory", exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("dukapilot_language"))).toBe("en");
  expect(sessionReads).toBeGreaterThan(0);
});
