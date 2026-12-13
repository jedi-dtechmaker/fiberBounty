import test, { beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import nodemailer from "nodemailer";
import { db, closeDb } from "../src/lib/db";
import * as auth from "../src/lib/auth";
import * as service from "../src/lib/service";
import { handle } from "../src/lib/http";
import { AppError } from "../src/lib/errors";
import { imageType } from "../src/lib/validation";
import { FiberError } from "../src/lib/fiber";
import type { User } from "../src/lib/types";

process.env.DATABASE_PATH = ":memory:";
process.env.APP_URL = "http://localhost:3001";
beforeEach(() => closeDb());
after(() => closeDb());
const taskInput = {
  title: "Test the signup form on mobile",
  productName: "Tiny CRM",
  productUrl: "https://example.com",
  description: "Check the signup flow using the supplied testing account.",
  instructions:
    "Open the form, enter your details, and complete signup on a mobile browser.",
  scope: "Only test the staging signup form. Use supplied test data.",
  platform: "WEB",
  reward: "1.25",
  maxAccepted: 2,
  reviewDays: 3,
};
const reportInput = {
  title: "Submit button hidden behind keyboard",
  steps:
    "Open signup on a mobile device, focus the email input, then try to submit.",
  expected: "The submit button remains visible.",
  actual: "The keyboard covers the submit button.",
  environment: "Android 14, Chrome 130",
};
test("public team profiles expose only explicitly shared wallet addresses", async () => {
  const { team, tester } = await users();
  const address = "ckt1qrfrwcdnvssswdwpn3s9v8fp87emat306ctjwsm3nmlkjg8qyza2cqgqqx0r8ye9e2hqd7sc9wpxxvlul6ynzltyvqftele3";
  const profile = async () => (await handle(new Request(`http://localhost:3001/api/profiles/${team.id}`))).json();
  const update = (user: User, value: unknown) => handle(new Request("http://localhost:3001/api/wallet", {
    method: "POST",
    headers: { Origin: "http://localhost:3001", "Content-Type": "application/json", Cookie: `${auth.COOKIE}=${auth.createSession(user.id)}` },
    body: JSON.stringify({ address: value }),
  }));
  assert.equal((await profile()).profile.walletAddress, null);
  assert.equal((await update(tester, address)).status, 403);
  assert.equal((await update(team, "ckb1invalid")).status, 400);
  assert.equal((await update(team, address)).status, 200);
  const shared = (await profile()).profile;
  assert.equal(shared.walletAddress, address);
  assert.equal(shared.email, undefined);
  assert.equal(shared.password_hash, undefined);
  assert.equal((await update(team, null)).status, 200);
  assert.equal((await profile()).profile.walletAddress, null);
});
async function users() {
  const team = await auth.register({
    name: "Product Team",
    email: "team@example.com",
    password: "a secure password",
    role: "TEAM",
  });
  const tester = await auth.register({
    name: "Alex Tester",
    email: "tester@example.com",
    password: "another secure password",
    role: "TESTER",
  });
  const outsider = await auth.register({
    name: "Other Team",
    email: "other@example.com",
    password: "yet another password",
    role: "TEAM",
  });
  db().prepare("UPDATE users SET email_verified_at=? WHERE id IN (?,?,?)").run(new Date().toISOString(), team.id, tester.id, outsider.id);
  return { team, tester, outsider };
}
function gateway(
  options: {
    hash?: string;
    amount?: string;
    expiresAt?: number;
    preflight?: () => Promise<void>;
    send?: () => Promise<{
      paymentHash: string;
      status: "PENDING" | "PAID" | "FAILED";
      feeAtomic: string;
    }>;
    get?: () => Promise<{
      paymentHash: string;
      status: "PENDING" | "PAID" | "FAILED";
      feeAtomic: string;
    }>;
  } = {},
) {
  const hash = options.hash || "0x" + "ab".repeat(32);
  return {
    async parseInvoice(invoice: string) {
      return {
        invoice,
        paymentHash: hash,
        amountAtomic: options.amount || "125000000",
        expiresAt: options.expiresAt || Date.now() + 300000,
      };
    },
    async sendPayment(
      _invoice: string,
      expectedHash: string,
      expectedAmountAtomic: string,
      beforeSubmit?: () => void,
    ) {
      assert.equal(expectedHash, hash);
      assert.equal(expectedAmountAtomic, "125000000");
      if (options.preflight) await options.preflight();
      beforeSubmit?.();
      return options.send
        ? options.send()
        : { paymentHash: hash, status: "PAID" as const, feeAtomic: "10" };
    },
    async getPayment(_hash: string) {
      return options.get
        ? options.get()
        : { paymentHash: hash, status: "PAID" as const, feeAtomic: "10" };
    },
  };
}
function accepted(team: User, tester: User, maxAccepted = 2) {
  const task = service.createTask(team, { ...taskInput, maxAccepted });
  const report = service.submitReport(tester, task.id, reportInput);
  service.reviewReport(team, report.id, {
    decision: "ACCEPTED",
    feedback: "Confirmed on the supplied device. Thank you.",
  });
  return { task, report };
}
function isStatus(status: number) {
  return (error: unknown) =>
    error instanceof AppError && error.status === status;
}

test("verification links expire, replace older links, and require the signup password", async () => {
  const user = await auth.register({ name: "New Tester", email: "new@example.com", password: "a secure password", role: "TESTER" });
  const session = auth.createSession(user.id);
  assert.equal(auth.userForSession(session), null);
  const first = auth.issueEmailVerification(user.email)!;
  const second = auth.issueEmailVerification(user.email)!;
  const stored = db().prepare("SELECT token_hash FROM email_verification_tokens WHERE user_id=?").get(user.id) as { token_hash: string };
  assert.notEqual(stored.token_hash, second.token);
  await assert.rejects(auth.verifyEmail({ token: first.token, password: "a secure password" }), isStatus(400));
  db().prepare("UPDATE email_verification_tokens SET expires_at=? WHERE user_id=?").run(Date.now() - 1, user.id);
  await assert.rejects(auth.verifyEmail({ token: second.token, password: "a secure password" }), isStatus(400));
  const third = auth.issueEmailVerification(user.email)!;
  await assert.rejects(auth.verifyEmail({ token: third.token, password: "wrong password" }), isStatus(400));
  await auth.verifyEmail({ token: third.token, password: "a secure password" });
  assert.equal(auth.userForSession(session), null);
  assert.equal((await auth.login({ email: user.email, password: "a secure password" })).id, user.id);
  assert.equal(auth.issueEmailVerification(user.email), null);
  await assert.rejects(auth.verifyEmail({ token: third.token, password: "a secure password" }), isStatus(400));
});

test("independent appeal review respects privacy and never exceeds reward slots", async () => {
  const { team, tester, outsider } = await users();
  const otherTester = await auth.register({ name: "Second Tester", email: "second@example.com", password: "another secure password", role: "TESTER" });
  const task = service.createTask(team, { ...taskInput, maxAccepted: 1 });
  const disputed = service.submitReport(tester, task.id, reportInput);
  const other = service.submitReport(otherTester, task.id, reportInput);
  service.reviewReport(team, disputed.id, { decision: "REJECTED", feedback: "Outside the task scope." });
  assert.throws(() => service.appealReport(otherTester, disputed.id, { reason: "This should not be allowed." }), isStatus(404));
  service.appealReport(tester, disputed.id, { reason: "The issue is within the stated task scope." });
  assert.throws(() => service.pendingAppeals(outsider), isStatus(403));
  auth.authorizeModerator(outsider.email);
  assert.equal(service.pendingAppeals(outsider).length, 1);
  assert.equal(service.getReport(outsider, disputed.id).appeal?.status, "PENDING");
  service.reviewReport(team, other.id, { decision: "ACCEPTED", feedback: "Confirmed issue in scope." });
  const result = service.resolveAppeal(outsider, disputed.id, { decision: "VALID", resolution: "The finding is valid, but the slot is already used." });
  assert.equal(result.appeal?.status, "VALID_NO_SLOT");
  assert.equal(result.status, "REJECTED");
  assert.equal(result.paymentStatus, "NONE");
  assert.equal(service.getTask(task.id).acceptedCount, 1);
  assert.throws(() => service.resolveAppeal(outsider, disputed.id, { decision: "VALID", resolution: "Attempt a second decision." }), isStatus(409));

  const secondTask = service.createTask(team, { ...taskInput, maxAccepted: 1 });
  const secondReport = service.submitReport(tester, secondTask.id, reportInput);
  service.reviewReport(team, secondReport.id, { decision: "REJECTED", feedback: "Not reproduced here." });
  service.appealReport(tester, secondReport.id, { reason: "The supplied steps reproduce the issue." });
  auth.authorizeModerator(team.email);
  assert.equal(service.pendingAppeals(team).length, 0);
  assert.throws(() => service.resolveAppeal(team, secondReport.id, { decision: "VALID", resolution: "Should not be able to moderate own bounty." }), isStatus(403));
  auth.authorizeModerator(outsider.email);
  const accepted = service.resolveAppeal(outsider, secondReport.id, { decision: "VALID", resolution: "Reproduced against the listed scope." });
  assert.equal(accepted.appeal?.status, "ACCEPTED");
  assert.equal(accepted.status, "ACCEPTED");
  assert.equal(accepted.paymentStatus, "NONE");
});

test("password hashes, sessions, and explicit payer authorization are isolated", async () => {
  const { team, outsider } = await users();
  const stored = db()
    .prepare("SELECT password_hash FROM users WHERE id=?")
    .get(team.id) as { password_hash: string };
  assert.ok(!stored.password_hash.includes("secure password"));
  assert.equal(team.payerAuthorized, false);
  assert.equal(
    (
      await auth.login({
        email: "TEAM@example.com",
        password: "a secure password",
      })
    ).id,
    team.id,
  );
  await assert.rejects(
    auth.login({ email: team.email, password: "wrong password" }),
    isStatus(401),
  );
  const token = auth.createSession(team.id);
  assert.equal(auth.userForSession(token)?.id, team.id);
  assert.equal(auth.userForSession("fabricated"), null);
  auth.authorizePayer(team.email);
  assert.equal(auth.userForSession(token)?.payerAuthorized, true);
  auth.authorizePayer(outsider.email);
  assert.equal(auth.userForSession(token)?.payerAuthorized, false);
  assert.equal(auth.payerAuthorized(outsider.id), true);
  auth.destroySession(token);
  assert.equal(auth.userForSession(token), null);
});

test("reports and evidence are private to author and task owner", async () => {
  const { team, tester, outsider } = await users();
  const task = service.createTask(team, taskInput);
  // Minimal PNG header is sufficient for storage magic validation; images are never executed.
  const png = Buffer.alloc(24);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png);
  png.write("IHDR", 12);
  png.writeUInt32BE(1, 16);
  png.writeUInt32BE(1, 20);
  const report = service.submitReport(tester, task.id, reportInput, png);
  assert.equal(service.getReport(team, report.id).authorId, tester.id);
  assert.equal(service.getEvidence(tester, report.id).type, "image/png");
  assert.throws(() => service.getReport(outsider, report.id), isStatus(404));
  assert.throws(() => service.getEvidence(outsider, report.id), isStatus(404));
  assert.throws(
    () =>
      service.reviewReport(tester, report.id, {
        decision: "ACCEPTED",
        feedback: "Approved",
      }),
    isStatus(403),
  );
  assert.throws(() => service.createTask(tester, taskInput), isStatus(403));
  assert.throws(
    () => service.submitReport(team, task.id, reportInput),
    isStatus(403),
  );
});

test("reward slots cannot be overbooked and reviews are final", async () => {
  const { team, tester } = await users();
  const task = service.createTask(team, { ...taskInput, maxAccepted: 1 });
  const first = service.submitReport(tester, task.id, reportInput),
    second = service.submitReport(tester, task.id, {
      ...reportInput,
      title: "Second reproducible issue",
    });
  service.reviewReport(team, first.id, {
    decision: "ACCEPTED",
    feedback: "Reproduced, thank you.",
  });
  assert.throws(
    () =>
      service.reviewReport(team, second.id, {
        decision: "ACCEPTED",
        feedback: "Reproduced too.",
      }),
    isStatus(409),
  );
  assert.throws(
    () =>
      service.reviewReport(team, first.id, {
        decision: "REJECTED",
        feedback: "Changed my mind.",
      }),
    isStatus(409),
  );
  assert.equal(service.getTask(task.id).acceptedCount, 1);
  assert.equal(service.getReport(tester, second.id).status, "SUBMITTED");
  assert.throws(
    () => service.submitReport(tester, task.id, reportInput),
    isStatus(409),
  );
});

test("the payer must own the task and be explicitly authorized", async () => {
  const { team, tester, outsider } = await users();
  const { report } = accepted(team, tester);
  await service.attachInvoice(
    tester,
    report.id,
    { invoice: "testnet-invoice-one" },
    gateway(),
  );
  await assert.rejects(
    service.payReport(team, report.id, gateway()),
    isStatus(403),
  );
  auth.authorizePayer(outsider.email);
  await assert.rejects(
    service.payReport(outsider, report.id, gateway()),
    isStatus(404),
  );
  auth.authorizePayer(team.email);
  const paid = await service.payReport(team, report.id, gateway());
  assert.equal(paid.paymentStatus, "PAID");
  assert.equal(paid.fee, "0.0000001");
  assert.ok(paid.paidAt);
  assert.equal(service.dashboard(tester).stats.totalPaid, "1.25");
});

test("invoice amount, expiration, author and historical payment hash uniqueness are enforced", async () => {
  const { team, tester } = await users();
  const { task, report } = accepted(team, tester);
  await assert.rejects(
    service.attachInvoice(
      team,
      report.id,
      { invoice: "testnet-invoice-one" },
      gateway(),
    ),
    isStatus(403),
  );
  await assert.rejects(
    service.attachInvoice(
      tester,
      report.id,
      { invoice: "testnet-invoice-one" },
      gateway({ amount: "100" }),
    ),
    isStatus(400),
  );
  await assert.rejects(
    service.attachInvoice(
      tester,
      report.id,
      { invoice: "testnet-invoice-one" },
      gateway({ expiresAt: Date.now() - 1000 }),
    ),
    isStatus(400),
  );
  await service.attachInvoice(
    tester,
    report.id,
    { invoice: "testnet-invoice-one" },
    gateway(),
  );
  await service.attachInvoice(
    tester,
    report.id,
    { invoice: "testnet-invoice-two" },
    gateway({ hash: "0x" + "cd".repeat(32) }),
  );
  const second = service.submitReport(tester, task.id, reportInput);
  service.reviewReport(team, second.id, {
    decision: "ACCEPTED",
    feedback: "Confirmed separately.",
  });
  await assert.rejects(
    service.attachInvoice(
      tester,
      second.id,
      { invoice: "testnet-invoice-one" },
      gateway(),
    ),
    isStatus(409),
  );
  assert.equal(service.getReport(tester, second.id).paymentStatus, "NONE");
});

test("concurrent pay requests reserve one attempt before sending", async () => {
  const { team, tester } = await users();
  auth.authorizePayer(team.email);
  const { report } = accepted(team, tester);
  let resolveSend!: (value: {
      paymentHash: string;
      status: "PAID";
      feeAtomic: string;
    }) => void,
    sends = 0;
  const gw = gateway({
    send: () => {
      sends++;
      return new Promise((resolve) => {
        resolveSend = resolve;
      });
    },
  });
  await service.attachInvoice(
    tester,
    report.id,
    { invoice: "testnet-invoice-one" },
    gw,
  );
  const first = service.payReport(team, report.id, gw);
  const second = await service.payReport(team, report.id, gw);
  assert.equal(second.paymentStatus, "PENDING");
  assert.equal(sends, 1);
  await assert.rejects(
    service.attachInvoice(
      tester,
      report.id,
      { invoice: "testnet-invoice-two" },
      gw,
    ),
    isStatus(409),
  );
  resolveSend({
    paymentHash: "0x" + "ab".repeat(32),
    status: "PAID",
    feeAtomic: "10",
  });
  assert.equal((await first).paymentStatus, "PAID");
  await service.payReport(team, report.id, gw);
  assert.equal(sends, 1);
});

test("a lost send response stays pending and reconciles without a second send", async () => {
  const { team, tester } = await users();
  auth.authorizePayer(team.email);
  const { report } = accepted(team, tester);
  let sends = 0;
  const gw = gateway({
    send: async () => {
      sends++;
      throw new Error("connection lost after send");
    },
  });
  await service.attachInvoice(
    tester,
    report.id,
    { invoice: "testnet-invoice-one" },
    gw,
  );
  const pending = await service.payReport(team, report.id, gw);
  assert.equal(pending.paymentStatus, "PENDING");
  assert.ok(pending.paymentError);
  await service.payReport(team, report.id, gw);
  assert.equal(sends, 1);
  const unknown = gateway({
    get: async () => {
      throw new Error("payment temporarily missing");
    },
  });
  assert.equal(
    (await service.reconcilePayment(tester, report.id, unknown)).paymentStatus,
    "PENDING",
  );
  const paid = await service.reconcilePayment(tester, report.id, gw);
  assert.equal(paid.paymentStatus, "PAID");
  assert.equal(paid.paymentError, null);
  assert.equal(sends, 1);
});

test("definitive failed payment requires a fresh unique invoice", async () => {
  const { team, tester } = await users();
  auth.authorizePayer(team.email);
  const { report } = accepted(team, tester);
  const gw = gateway({
    send: async () => ({
      paymentHash: "0x" + "ab".repeat(32),
      status: "FAILED",
      feeAtomic: "0",
    }),
  });
  await service.attachInvoice(
    tester,
    report.id,
    { invoice: "testnet-invoice-one" },
    gw,
  );
  assert.equal(
    (await service.payReport(team, report.id, gw)).paymentStatus,
    "FAILED",
  );
  await assert.rejects(service.payReport(team, report.id, gw), isStatus(409));
  await assert.rejects(
    service.attachInvoice(
      tester,
      report.id,
      { invoice: "testnet-invoice-one" },
      gw,
    ),
    isStatus(409),
  );
  const fresh = gateway({ hash: "0x" + "cd".repeat(32) });
  assert.equal(
    (
      await service.attachInvoice(
        tester,
        report.id,
        { invoice: "testnet-invoice-two" },
        fresh,
      )
    ).paymentStatus,
    "READY",
  );
  assert.equal(
    (await service.payReport(team, report.id, fresh)).paymentStatus,
    "PAID",
  );
});

test("wrong response hash is ambiguous and must never mark a report paid", async () => {
  const { team, tester } = await users();
  auth.authorizePayer(team.email);
  const { report } = accepted(team, tester);
  const gw = gateway({
    send: async () => ({
      paymentHash: "different-hash",
      status: "PAID",
      feeAtomic: "0",
    }),
  });
  await service.attachInvoice(
    tester,
    report.id,
    { invoice: "testnet-invoice-one" },
    gw,
  );
  assert.equal(
    (await service.payReport(team, report.id, gw)).paymentStatus,
    "PENDING",
  );
  assert.equal(service.dashboard(team).stats.totalPaid, "0");
});

test("HTTP mutations enforce same origin and sessions; uploads cannot be SVG/HTML", async () => {
  process.env.SMTP_HOST = "smtp.example.test";
  process.env.SMTP_USER = "test";
  process.env.SMTP_PASSWORD = "test";
  process.env.SMTP_FROM = "test@example.test";
  let emailText = "";
  let emailHtml = "";
  const transport = { sendMail: async (mail: { text: string; html: string }) => { emailText = mail.text; emailHtml = mail.html; }, close: () => {} };
  mock.method(nodemailer, "createTransport", (() => transport) as unknown as typeof nodemailer.createTransport);
  const request = (
    path: string,
    body: unknown,
    extra: Record<string, string> = {},
  ) =>
    new Request(`http://localhost:3001/api/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...extra },
      body: JSON.stringify(body),
    });
  const registration = {
    name: "QA & User",
    email: "qa@example.com",
    password: "strong test password",
    role: "TESTER",
  };
  const denied = await handle(
    request("auth/register", registration, {
      Origin: "https://malicious.example",
    }),
  );
  assert.equal(denied.status, 403);
  assert.equal(
    (await handle(request("auth/register", registration))).status,
    403,
  );
  const response = await handle(
    request("auth/register", registration, { Origin: "http://localhost:3001" }),
  );
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("set-cookie"), null);
  const token = emailText.match(/#([A-Za-z0-9_-]{43})/)?.[1];
  assert.ok(token);
  assert.match(emailHtml, /Hi QA &amp; User,/);
  assert.ok(emailHtml.includes(`href="http://localhost:3001/verify-email#${token}"`));
  assert.equal((await handle(request("auth/login", { email: registration.email, password: registration.password }, { Origin: "http://localhost:3001" }))).status, 403);
  assert.equal((await handle(request("auth/verify-email", { token, password: "wrong password" }, { Origin: "http://localhost:3001" }))).status, 400);
  assert.equal((await handle(request("auth/verify-email", { token, password: registration.password }, { Origin: "http://localhost:3001" }))).status, 200);
  assert.equal((await handle(request("auth/verify-email", { token, password: registration.password }, { Origin: "http://localhost:3001" }))).status, 400);
  const loginResponse = await handle(request("auth/login", { email: registration.email, password: registration.password }, { Origin: "http://localhost:3001" }));
  const cookie = loginResponse.headers.get("set-cookie")!;
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  const session = await handle(
    new Request("http://localhost:3001/api/session", {
      headers: { Cookie: cookie.split(";")[0] },
    }),
  );
  assert.equal((await session.json()).user.email, "qa@example.com");
  assert.equal(
    (await handle(new Request("http://localhost:3001/api/dashboard"))).status,
    401,
  );
  assert.throws(
    () => imageType(Buffer.from('<svg onload="alert(1)"></svg>')),
    isStatus(400),
  );
  assert.throws(
    () => imageType(Buffer.alloc(5 * 1024 * 1024 + 1)),
    isStatus(400),
  );
  const oversized = await handle(
    new Request("http://localhost:3001/api/auth/login", {
      method: "POST",
      headers: {
        Origin: "http://localhost:3001",
        "Content-Type": "application/json",
        "Content-Length": "99999999",
      },
      body: "{}",
    }),
  );
  assert.equal(oversized.status, 413);
  mock.restoreAll();
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASSWORD;
  delete process.env.SMTP_FROM;
});

test("rate limits are persisted and expired sessions are rejected", async () => {
  const { team } = await users();
  auth.rateLimit("test-limit", 2, 60000);
  auth.rateLimit("test-limit", 2, 60000);
  assert.throws(() => auth.rateLimit("test-limit", 2, 60000), isStatus(429));
  const token = auth.createSession(team.id);
  db()
    .prepare("UPDATE sessions SET expires_at=?")
    .run(Date.now() - 1);
  assert.equal(auth.userForSession(token), null);
});

test("concurrent refresh cannot adopt historical payment success during preflight", async () => {
  const { team, tester } = await users();
  auth.authorizePayer(team.email);
  const { report } = accepted(team, tester);
  let release!: () => void,
    queries = 0;
  const gw = gateway({
    preflight: () =>
      new Promise((resolve) => {
        release = resolve;
      }),
    get: async () => {
      queries++;
      return {
        paymentHash: "0x" + "ab".repeat(32),
        status: "PAID",
        feeAtomic: "0",
      };
    },
  });
  await service.attachInvoice(
    tester,
    report.id,
    { invoice: "testnet-invoice-one" },
    gw,
  );
  const pay = service.payReport(team, report.id, gw);
  assert.equal(
    (await service.reconcilePayment(tester, report.id, gw)).paymentStatus,
    "PENDING",
  );
  assert.equal(queries, 0);
  release();
  assert.equal((await pay).paymentStatus, "PAID");
});

test("password leading and trailing whitespace are preserved", async () => {
  await auth.register({
    name: "Whitespace User",
    email: "spaces@example.com",
    password: "  my long password  ",
    role: "TESTER",
  });
  db().prepare("UPDATE users SET email_verified_at=? WHERE email=?").run(new Date().toISOString(), "spaces@example.com");
  await auth.login({
    email: "spaces@example.com",
    password: "  my long password  ",
  });
  await assert.rejects(
    auth.login({ email: "spaces@example.com", password: "my long password" }),
    isStatus(401),
  );
});

test("a proven preflight failure returns to ready without permitting historical reconciliation", async () => {
  const { team, tester } = await users();
  auth.authorizePayer(team.email);
  const { report } = accepted(team, tester);
  let queries = 0;
  const gw = gateway({
    preflight: async () => {
      throw new FiberError("Invoice was already paid.", true);
    },
    get: async () => {
      queries++;
      return {
        paymentHash: "0x" + "ab".repeat(32),
        status: "PAID",
        feeAtomic: "0",
      };
    },
  });
  await service.attachInvoice(
    tester,
    report.id,
    { invoice: "testnet-invoice-one" },
    gw,
  );
  const ready = await service.payReport(team, report.id, gw);
  assert.equal(ready.paymentStatus, "READY");
  assert.match(ready.paymentError || "", /not submitted/);
  assert.equal(
    (await service.reconcilePayment(tester, report.id, gw)).paymentStatus,
    "READY",
  );
  assert.equal(queries, 0);
  assert.equal(service.dashboard(team).stats.totalPaid, "0");
});
