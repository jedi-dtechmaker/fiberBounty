import { test, expect, type Page } from "@playwright/test";
import { createHash, randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

test("landing and bounty browsing work on a phone", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Rewarded curiosity.",
  );
  await expect(
    page.getByRole("link", { name: "I want to find bugs" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("link", { name: "I want to find bugs" }).click();
  await expect(page).toHaveURL(/\/tasks/);
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(
    page.getByRole("navigation", { name: "Workspace navigation" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Close navigation", exact: true })
    .first()
    .click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("team and tester complete a private report review through the UI", async ({
  browser,
}, testInfo) => {
  const base = process.env.E2E_BASE_URL || "http://127.0.0.1:3101";
  const teamContext = await browser.newContext({ baseURL: base });
  const testerContext = await browser.newContext({ baseURL: base });
  const anonymous = await browser.newContext({ baseURL: base });
  const team = await teamContext.newPage(),
    tester = await testerContext.newPage();
  const errors: string[] = [];
  team.on("pageerror", (e) => errors.push(e.message));
  tester.on("pageerror", (e) => errors.push(e.message));
  const suffix = randomBytes(5).toString("hex"),
    password = randomBytes(20).toString("hex");
  async function signup(page: Page, role: "TEAM" | "TESTER") {
    const mailbox = process.env.E2E_MAILBOX_DIR;
    if (!mailbox) throw new Error("Set E2E_MAILBOX_DIR and start the local test SMTP sink.");
    const email = `browser-${role.toLowerCase()}-${suffix}@example.test`;
    await page.goto(`/signup?role=${role}`);
    await page
      .getByLabel(role === "TEAM" ? "Your name or team name" : "Your name", {
        exact: true,
      })
      .fill(role === "TEAM" ? "Release QA team" : "Release QA tester");
    await page
      .getByLabel("Email address")
      .fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page
      .getByRole("button", { name: "Create account", exact: true })
      .click();
    await expect(page).toHaveURL(/\/verify-email$/);
    const filename = join(mailbox, `${createHash("sha256").update(email).digest("hex")}.eml`);
    let code = "";
    await expect.poll(async () => {
      const message = await readFile(filename, "utf8").catch(() => "");
      code = message.replace(/=\r?\n/g, "").match(/Your verification code: (\d{6})/)?.[1] || "";
      return Boolean(code);
    }).toBe(true);
    await page.getByLabel("Verification code").fill(code);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Verify email" }).click();
    await expect(page.getByRole("heading", { name: "Email verified." })).toBeVisible();
    await page.getByRole("link", { name: "Sign in" }).click();
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Welcome back",
    );
  }
  await signup(team, "TEAM");
  await team.goto("/tasks/new");
  await team.getByLabel("Product name", { exact: true }).fill("FiberBounty QA");
  await team.getByLabel("Product or testing environment URL").fill(base);
  const taskTitle = `Check the mobile report experience ${suffix}`;
  await team.getByLabel("Bounty title").fill(taskTitle);
  await team.getByLabel("Priority", { exact: true }).selectOption("HIGH");
  await team
    .getByLabel("What needs a fresh perspective?")
    .fill(
      "Verify the functional reporting experience in our own local FiberBounty application.",
    );
  await team
    .getByLabel("Testing instructions")
    .fill(
      "Open the task, submit a clear functional report, and check that the team can review it.",
    );
  await team
    .getByLabel("Scope & acceptance criteria")
    .fill(
      "Only the local application. Reports need clear reproduction steps and an expected outcome.",
    );
  await team.getByLabel("Reward per report · test CKB").fill("1.00000001");
  await team.getByLabel("Maximum accepted reports").fill("1");
  await team.getByRole("checkbox").check();
  await team.getByRole("button", { name: "Publish bounty" }).click();
  await expect(team).toHaveURL(/\/tasks\/[a-f0-9-]+$/);
  await expect(team.getByRole("heading", { level: 1 })).toHaveText(taskTitle);
  const taskUrl = team.url();
  await team.goto("/");
  const homepageBounty = team.getByRole("link").filter({ hasText: taskTitle });
  await expect(homepageBounty).toBeVisible();
  await expect(homepageBounty.getByText("High priority")).toBeVisible();
  await homepageBounty.click();
  await expect(team).toHaveURL(taskUrl);
  await team.getByRole("link", { name: "Release QA team" }).click();
  await expect(team).toHaveURL(/\/profiles\//);
  await expect(team.getByRole("heading", { name: "Release QA team" })).toBeVisible();
  await expect(team.locator(".avatar-profile img")).toBeVisible();
  await expect.poll(() => team.locator(".avatar-profile img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
  await expect(team.getByText("No public wallet connected.")).toBeVisible();
  await team.goto(taskUrl);

  await signup(tester, "TESTER");
  await tester.goto(taskUrl);
  const reportTitle = `Mobile validation feedback ${suffix}`;
  await tester.getByLabel("Report title").fill(reportTitle);
  await tester
    .getByLabel("Steps to reproduce")
    .fill(
      "1. Open the local test form.\n2. Submit a missing required field.\n3. Check the feedback.",
    );
  await tester
    .getByLabel("What did you expect?")
    .fill("The form should explain which field needs attention.");
  await tester
    .getByLabel("What actually happened?")
    .fill("Release QA report used to verify the review and evidence workflow.");
  await tester
    .getByLabel("Device, browser & environment")
    .fill("Chromium desktop, local release verification");
  await tester
    .getByLabel("Screenshot", { exact: false })
    .setInputFiles({
      name: "local-report.png",
      mimeType: "image/png",
      buffer: await tester.screenshot(),
    });
  await tester
    .getByRole("button", { name: "Submit report", exact: true })
    .click();
  await expect(tester).toHaveURL(/\/reports\/[a-f0-9-]+$/);
  await expect(tester.getByRole("heading", { level: 1 })).toHaveText(
    reportTitle,
  );
  const reportUrl = tester.url(),
    reportId = reportUrl.split("/").at(-1)!;
  const outsider = await anonymous.request.get(`/api/reports/${reportId}`);
  expect(outsider.status()).toBe(401);
  expect(
    (await anonymous.request.get(`/api/evidence/${reportId}`)).status(),
  ).toBe(401);

  await team.goto(reportUrl);
  await team.getByRole("button", { name: /Notifications/ }).click();
  await expect(team.getByRole("link", { name: /submitted a report/ })).toContainText(taskTitle);
  await team.getByRole("button", { name: "Mark all as read" }).click();
  await expect(team.getByRole("button", { name: /Notifications/ })).toHaveAttribute("aria-label", "Notifications");
  await team.getByRole("button", { name: /Notifications/ }).click();
  await expect(
    team.getByRole("img", {
      name: `Screenshot submitted with the report: ${reportTitle}`,
    }),
  ).toBeVisible();
  await team
    .getByLabel("Review note")
    .fill(
      "Accepted for the local workflow verification. The reproduction steps and evidence are clear.",
    );
  await team
    .getByRole("button", { name: "Accept report", exact: true })
    .click();
  await expect(
    team.getByText("Accepted by the team", { exact: true }),
  ).toBeVisible();
  await expect(
    team.getByText(
      "The tester needs to attach a Fiber invoice before you can send the reward.",
    ),
  ).toBeVisible();
  await expect(team.getByText("Reward paid", { exact: true })).toHaveCount(0);
  await tester.reload();
  await tester.getByRole("button", { name: /Notifications/ }).click();
  await expect(tester.getByRole("link", { name: /was approved/ })).toContainText(taskTitle);
  await tester.getByRole("button", { name: /Notifications/ }).click();
  await expect(tester.getByLabel("Your Fiber payment invoice")).toBeVisible();
  await tester.getByRole("button", { name: "Generate with Fiber wallet" }).click();
  await expect(tester.getByRole("alert").filter({ hasText: "No compatible Fiber wallet was found" })).toBeVisible();
  await tester.evaluate(() => {
    Object.assign(window, { ckbfiber: {
      isCkbFiber: true,
      enable: async () => { throw new Error("User rejected"); },
      makeInvoice: async () => ({ invoice: "fibtinvalidinvoice" }),
    } });
  });
  await tester.getByRole("button", { name: "Generate with Fiber wallet" }).click();
  await expect(tester.getByRole("alert").filter({ hasText: "Could not create or attach an invoice" })).toBeVisible();
  await tester
    .getByLabel("Your Fiber payment invoice")
    .fill("not-a-valid-testnet-invoice");
  await tester.getByRole("button", { name: "Add payment invoice" }).click();
  await expect(
    tester.getByRole("alert").filter({ hasText: "could not be validated" }),
  ).toBeVisible();
  await tester.evaluate(() => {
    Object.assign(window, { ckbfiber: {
      isCkbFiber: true,
      enable: async () => ({ enabled: true }),
      makeInvoice: async (args: unknown) => {
        Object.assign(window, { testInvoiceArgs: args });
        return { invoice: "fibtinvalidinvoice" };
      },
    } });
  });
  const generatedRequest = tester.waitForRequest((request) =>
    request.url().endsWith(`/api/reports/${reportId}/invoice`) && request.method() === "POST",
  );
  await tester.getByRole("button", { name: "Generate with Fiber wallet" }).click();
  expect((await generatedRequest).postDataJSON()).toEqual({ invoice: "fibtinvalidinvoice" });
  expect(await tester.evaluate(() => (window as Window & { testInvoiceArgs?: unknown }).testInvoiceArgs)).toEqual({
    amount: "0x5f5e101", currency: "Fibt", description: "FiberBounty report reward", expiry: "0xe10",
  });
  await expect(tester.getByRole("alert").filter({ hasText: "could not be validated" })).toBeVisible();
  const originalReport = await (await tester.request.get(`/api/reports/${reportId}`)).json();
  await tester.route(`**/api/reports/${reportId}/invoice`, async (route) => {
    expect(route.request().postDataJSON()).toEqual({ invoice: "fibtinvalidinvoice" });
    await route.fulfill({ json: { report: { ...originalReport.report, paymentStatus: "READY", invoice: "fibtinvalidinvoice" } } });
  });
  await tester.getByRole("button", { name: "Generate with Fiber wallet" }).click();
  await expect(tester.getByText("Your invoice is attached. The team can now send your reward.")).toBeVisible();
  await tester.unroute(`**/api/reports/${reportId}/invoice`);
  await tester.goto(taskUrl);
  await expect(
    tester.getByRole("button", { name: "Submit report", exact: true }),
  ).toHaveCount(0);
  await team.goto("/dashboard");
  await expect(
    team.getByRole("link").filter({ hasText: reportTitle }),
  ).toBeVisible();
  await team.screenshot({
    path: testInfo.outputPath("team-dashboard.png"),
    fullPage: true,
  });
  expect(errors).toEqual([]);
  await Promise.all([
    teamContext.close(),
    testerContext.close(),
    anonymous.close(),
  ]);
});
