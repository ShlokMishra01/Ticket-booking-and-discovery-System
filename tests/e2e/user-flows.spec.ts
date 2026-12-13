import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/auth/me", (route) => route.fulfill({ json: { data: null } }));
});

test("registration validates required details and password length", async ({ page }) => {
  await page.goto("/register");
  await page.getByRole("button", { name: /create account/i }).click();
  await expect(page.getByText("Enter your name.")).toBeVisible();
  await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  await expect(page.getByText("Use at least 12 characters.")).toBeVisible();
});

test("discovery renders a useful empty state when no events are published", async ({ page }) => {
  await page.route("**/api/events?**", (route) => route.fulfill({
    json: { data: [], pagination: { page: 1, limit: 60, total: 0 } },
  }));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Find your next story." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No events here yet" })).toBeVisible();
  await expect(page.getByText("0 upcoming events")).toBeVisible();
});

test("discovery filters are editable and clearable", async ({ page }) => {
  await page.route("**/api/events?**", (route) => route.fulfill({ json: { data: [], pagination: { page: 1, limit: 60, total: 0 } } }));
  await page.goto("/");
  await page.getByPlaceholder("City").fill("Mumbai");
  await page.getByPlaceholder("Max ₹").fill("500");
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page.getByPlaceholder("City")).toHaveValue("");
  await expect(page.getByPlaceholder("Max ₹")).toHaveValue("");
});
