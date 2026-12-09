import fs from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const PASSWORD = "pulse-e2e-password-361";

function watchBrowserErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  return errors;
}

async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(800);
}

async function capture(page: Page, name: string) {
  await settle(page);
  const problems = await page.evaluate(() => {
    const issues: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth + 1)
      issues.push(`horizontal overflow: scrollWidth ${root.scrollWidth} > clientWidth ${root.clientWidth}`);
    const main = document.querySelector("main");
    if (main && main.scrollWidth > main.clientWidth + 1)
      issues.push(`content clipped by <main>: scrollWidth ${main.scrollWidth} > clientWidth ${main.clientWidth}`);

    const visible = (element: Element) => {
      const rect = element.getBoundingClientRect();
      if (!rect.width || !rect.height) return false;
      const style = getComputedStyle(element);
      return style.visibility !== "hidden" && !element.closest("[aria-hidden=true][inert], [hidden]");
    };
    const describe = (element: Element) => {
      const label = element.getAttribute("aria-label") ?? (element.textContent ?? "").trim().replace(/\s+/g, " ");
      return `<${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ""}> "${label.slice(0, 60)}"`;
    };
    for (const element of document.body.querySelectorAll("*")) {
      if (!visible(element)) continue;
      const style = getComputedStyle(element);
      const clamped = style.webkitLineClamp !== "none" && style.webkitLineClamp !== "" && element.scrollHeight > element.clientHeight + 1;
      const ellipsed = style.textOverflow === "ellipsis" && element.scrollWidth > element.clientWidth + 1;
      if (clamped || ellipsed) issues.push(`text truncated: ${describe(element)}`);
    }
    return issues;
  });
  expect(problems, `${name} layout`).toEqual([]);

  const width = page.viewportSize()?.width;
  if (width !== 361 && width !== 1440) throw new Error(`unexpected OIDC screenshot viewport: ${width}`);
  const directory = `e2e/__screens__/oidc/${width}`;
  fs.mkdirSync(directory, { recursive: true });
  await page.screenshot({ path: `${directory}/${name}.png`, fullPage: true });
}

async function continueAs(page: Page, identityLabel: string) {
  await expect(page.getByRole("heading", { name: "Synthetic OIDC provider" })).toBeVisible();
  await page.getByRole("button", { name: `Continue as ${identityLabel}` }).click();
}

async function completeOnboarding(page: Page) {
  await expect(page).toHaveURL((url) => url.pathname === "/onboarding");
  await expect(page.getByRole("heading", { name: "Two things Google doesn’t share" })).toBeVisible();
  const birthDate = page.getByRole("button", { name: "Birth date" });
  await birthDate.click();
  await page.getByRole("listbox", { name: "Year" }).getByRole("option", { name: "1990", exact: true }).click();
  await page.getByRole("listbox", { name: "Month" }).getByRole("option", { name: "June", exact: true }).click();
  await page.getByRole("listbox", { name: "Day" }).getByRole("option", { name: "15", exact: true }).click();
  await page.getByText("Female", { exact: true }).click();
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await settle(page);
}

async function signOut(page: Page) {
  if (new URL(page.url()).pathname !== "/settings") await page.goto("/settings?s=account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/login");
  await settle(page);
}

test("@oidc-password login, registration and account linking", async ({ page }, info) => {
  test.setTimeout(180_000);
  const errors = watchBrowserErrors(page);
  const width = info.project.use.viewport?.width;
  if (width !== 361 && width !== 1440) throw new Error(`unexpected OIDC project viewport: ${width}`);
  const suffix = String(width);

  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with Pulse Identity" })).toBeVisible();
  await expect(page.getByLabel("Email or username")).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  await capture(page, "login-oidc-and-password");

  await page.getByRole("link", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with Pulse Identity" })).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Username", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Email", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toBeVisible();
  await capture(page, "registration-oidc-and-password");

  await page.getByRole("button", { name: "Continue with Pulse Identity" }).click();
  await continueAs(page, `E2E OIDC registration ${suffix}`);
  await completeOnboarding(page);
  await page.goto("/settings?s=account");
  await expect(page.getByText("Pulse Identity linked")).toBeVisible();
  await expect(page.getByText("Set up another usable sign-in method before unlinking this identity.")).toBeVisible();
  await settle(page);
  await signOut(page);

  const passwordAccount = {
    name: `E2E Password ${suffix}`,
    username: `e2e${suffix}`,
    email: `e2e${suffix}@pulse.test`,
  };
  await page.goto("/signup");
  await page.getByLabel("Name", { exact: true }).fill(passwordAccount.name);
  await page.getByLabel("Username", { exact: true }).fill(passwordAccount.username);
  await page.getByLabel("Email", { exact: true }).fill(passwordAccount.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await completeOnboarding(page);

  await signOut(page);
  await page.getByLabel("Email or username").fill(passwordAccount.email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/");

  await page.goto("/settings?s=account");
  await expect(page.getByText("Sign in with your identity provider")).toBeVisible();
  await expect(page.getByRole("button", { name: "Link Pulse Identity" })).toBeVisible();
  await capture(page, "settings-before-link");

  await page.getByRole("button", { name: "Link Pulse Identity" }).click();
  await continueAs(page, `E2E linked identity ${suffix}`);
  await expect(page).toHaveURL((url) => url.pathname === "/settings" && url.searchParams.get("oidc") === "linked");
  await expect(page.getByRole("button", { name: "Unlink Pulse Identity" })).toBeVisible();
  await expect(page.getByText("Pulse Identity linked")).toBeVisible();
  await capture(page, "settings-after-link");

  await signOut(page);
  await page.getByRole("button", { name: "Continue with Pulse Identity" }).click();
  await continueAs(page, `E2E linked identity ${suffix}`);
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await page.goto("/settings?s=account");
  await expect(page.getByText(passwordAccount.email)).toBeVisible();
  await settle(page);
  await expect(errors).toEqual([]);
});

test("@oidc-only login and OIDC registration", async ({ page }, info) => {
  test.setTimeout(180_000);
  const errors = watchBrowserErrors(page);
  const width = info.project.use.viewport?.width;
  if (width !== 361 && width !== 1440) throw new Error(`unexpected OIDC project viewport: ${width}`);

  await page.goto("/login");
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with Pulse Identity" })).toBeVisible();
  await expect(page.getByLabel("Email or username")).toHaveCount(0);
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
  await capture(page, "login-oidc-only");

  await page.getByRole("link", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue with Pulse Identity" })).toBeVisible();
  await expect(page.getByLabel("Name", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Email", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
  await capture(page, "registration-oidc-only");

  await page.getByRole("button", { name: "Continue with Pulse Identity" }).click();
  const identityLabel = width === 361 ? "E2E first server owner" : "E2E OIDC member 1440";
  await continueAs(page, identityLabel);
  await completeOnboarding(page);
  await page.goto("/settings?s=account");
  await expect(page.getByText("Pulse Identity linked")).toBeVisible();
  await expect(page.getByText("Set up another usable sign-in method before unlinking this identity.")).toBeVisible();
  await settle(page);

  await signOut(page);
  await page.getByRole("button", { name: "Continue with Pulse Identity" }).click();
  await continueAs(page, identityLabel);
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await settle(page);
  await expect(errors).toEqual([]);
});
