import test, { beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import nodemailer from "nodemailer";
import { createClient } from "@libsql/client";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { db, closeDb, transaction } from "../src/lib/db";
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
  const update = async (user: User, value: unknown) => handle(new Request("http://localhost:3001/api/wallet", {
    method: "POST",
    headers: { Origin: "http://localhost:3001", "Content-Type": "application/json", Cookie: `${auth.COOKIE}=${(await auth.createSession(user.id))}` },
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
  (await db().prepare("UPDATE users SET email_verified_at=? WHERE id IN (?,?,?)").run(new Date().toISOString(), team.id, tester.id, outsider.id));
  return { team, tester, outsider };
}
test("notifications follow report events and remain private to their recipient", async () => {
  const { team, tester, outsider } = await users();
  const task = await service.createTask(team, taskInput);
  const report = await service.submitReport(tester, task.id, reportInput);
  const teamCookie = `${auth.COOKIE}=${await auth.createSession(team.id)}`;
  const testerCookie = `${auth.COOKIE}=${await auth.createSession(tester.id)}`;
  const outsiderCookie = `${auth.COOKIE}=${await auth.createSession(outsider.id)}`;
  const get = (cookie?: string) => handle(new Request("http://localhost:3001/api/notifications", { headers: cookie ? { Cookie: cookie } : {} }));
  const markRead = (cookie: string, origin = "http://localhost:3001") => handle(new Request("http://localhost:3001/api/notifications/read", { method: "POST", headers: { Cookie: cookie, Origin: origin } }));
  assert.equal((await get()).status, 401);
  const teamInbox = await (await get(teamCookie)).json();
  assert.equal(teamInbox.unreadCount, 1);
  assert.match(teamInbox.notifications[0].message, /submitted a report/);
  assert.equal(teamInbox.notifications[0].href, `/reports/${report.id}`);
  assert.equal((await (await get(outsiderCookie)).json()).unreadCount, 0);
  assert.equal((await markRead(teamCookie, "https://attacker.example")).status, 403);
  await service.reviewReport(team, report.id, { decision: "ACCEPTED", feedback: "Reproduced, thank you." });
  const testerInbox = await (await get(testerCookie)).json();
  assert.equal(testerInbox.unreadCount, 1);
  assert.match(testerInbox.notifications[0].message, /approved/);
  await assert.rejects(() => service.reviewReport(team, report.id, { decision: "REJECTED", feedback: "Already reviewed." }), isStatus(409));
  assert.equal((await (await get(testerCookie)).json()).unreadCount, 1);
  assert.equal((await markRead(teamCookie)).status, 200);
  assert.equal((await (await get(teamCookie)).json()).unreadCount, 0);
  assert.equal((await (await get(testerCookie)).json()).unreadCount, 1);
  assert.ok((await (await get(teamCookie)).json()).notifications[0].readAt);
});

test("notification failures roll back report submissions", async () => {
  const { team, tester } = await users();
  const task = await service.createTask(team, taskInput);
  await db().prepare("CREATE TRIGGER reject_notification BEFORE INSERT ON notifications BEGIN SELECT RAISE(ABORT, 'notification failed'); END").run();
  await assert.rejects(() => service.submitReport(tester, task.id, reportInput));
  assert.equal((await service.getTask(task.id)).reportCount, 0);
});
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
      beforeSubmit?: () => void | Promise<void>,
    ) {
      assert.equal(expectedHash, hash);
      assert.equal(expectedAmountAtomic, "125000000");
      if (options.preflight) await options.preflight();
      await beforeSubmit?.();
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
async function accepted(team: User, tester: User, maxAccepted = 2) {
  const task = (await service.createTask(team, { ...taskInput, maxAccepted }));
  const report = (await service.submitReport(tester, task.id, reportInput));
  (await service.reviewReport(team, report.id, {
    decision: "ACCEPTED",
    feedback: "Confirmed on the supplied device. Thank you.",
  }));
  return { task, report };
}
function isStatus(status: number) {
  return (error: unknown) =>
    error instanceof AppError && error.status === status;
}

test("bounty priority defaults to medium and persists valid choices", async () => {
  const { team } = await users();
  const defaultTask = await service.createTask(team, taskInput);
  assert.equal(defaultTask.priority, "MEDIUM");
  for (const priority of ["LOW", "MEDIUM", "HIGH"] as const) {
    const task = await service.createTask(team, { ...taskInput, priority });
    assert.equal(task.priority, priority);
    assert.equal((await service.getTask(task.id)).priority, priority);
    assert.equal((await service.listTasks()).find((item) => item.id === task.id)?.priority, priority);
  }
  await assert.rejects(() => service.createTask(team, { ...taskInput, priority: "URGENT" }), isStatus(400));
});

test("older bounties receive medium priority during database migration", async () => {
  const directory = mkdtempSync(join(tmpdir(), "fiberbounty-priority-"));
  const path = join(directory, "legacy.sqlite");
  const legacy = createClient({ url: `file:${path}` });
  try {
    await legacy.executeMultiple(`
      CREATE TABLE users (id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, role TEXT NOT NULL, created_at TEXT NOT NULL);
      CREATE TABLE tasks (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, title TEXT NOT NULL, product_name TEXT NOT NULL, product_url TEXT NOT NULL, description TEXT NOT NULL, instructions TEXT NOT NULL, scope TEXT NOT NULL, platform TEXT NOT NULL, reward_atomic TEXT NOT NULL, max_accepted INTEGER NOT NULL, review_days INTEGER NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL);
      INSERT INTO users VALUES ('team', 'Team', 'team@example.com', 'hash', 'TEAM', '2026-01-01');
      INSERT INTO tasks VALUES ('task', 'team', 'Legacy task', 'Product', 'https://example.com', 'Description', 'Instructions', 'Scope', 'WEB', '100000000', 1, 3, 'OPEN', '2026-01-01');
    `);
    legacy.close();
    closeDb();
    process.env.DATABASE_PATH = path;
    assert.equal((await service.getTask("task")).priority, "MEDIUM");
  } finally {
    legacy.close();
    closeDb();
    process.env.DATABASE_PATH = ":memory:";
    rmSync(directory, { recursive: true, force: true });
  }
});

test("verification codes expire, replace older codes, and require the signup password", async () => {
  const user = await auth.register({ name: "New Tester", email: "new@example.com", password: "a secure password", role: "TESTER" });
  const session = (await auth.createSession(user.id));
  assert.equal((await auth.userForSession(session)), null);
  const first = (await auth.issueEmailVerification(user.email))!;
  let second = (await auth.issueEmailVerification(user.email))!;
  while (second.code === first.code) second = (await auth.issueEmailVerification(user.email))!;
  const stored = (await db().prepare("SELECT token_hash FROM email_verification_tokens WHERE user_id=?").get(user.id)) as unknown as { token_hash: string };
  assert.notEqual(stored.token_hash, second.code);
  assert.match(second.code, /^\d{6}$/);
  await assert.rejects(auth.verifyEmail({ email: user.email, code: first.code, password: "a secure password" }), isStatus(400));
  (await db().prepare("UPDATE email_verification_tokens SET expires_at=? WHERE user_id=?").run(Date.now() - 1, user.id));
  await assert.rejects(auth.verifyEmail({ email: user.email, code: second.code, password: "a secure password" }), isStatus(400));
  const third = (await auth.issueEmailVerification(user.email))!;
  await assert.rejects(auth.verifyEmail({ email: user.email, code: third.code, password: "wrong password" }), isStatus(400));
  await auth.verifyEmail({ email: user.email, code: third.code, password: "a secure password" });
  assert.equal((await auth.userForSession(session)), null);
  assert.equal((await auth.login({ email: user.email, password: "a secure password" })).id, user.id);
  assert.equal((await auth.issueEmailVerification(user.email)), null);
  await assert.rejects(auth.verifyEmail({ email: user.email, code: third.code, password: "a secure password" }), isStatus(400));
});

test("verification attempt limit is per normalized email and survives code replacement", async () => {
  const user = await auth.register({ name: "Limited Tester", email: "limited@example.com", password: "a secure password", role: "TESTER" });
  const first = (await auth.issueEmailVerification(user.email))!;
  const wrongCode = first.code === "000000" ? "000001" : "000000";
  for (let attempt = 0; attempt < 5; attempt++) {
    await assert.rejects(auth.verifyEmail({ email: user.email.toUpperCase(), code: wrongCode, password: "a secure password" }), isStatus(400));
  }
  const replacement = (await auth.issueEmailVerification(user.email))!;
  await assert.rejects(auth.verifyEmail({ email: user.email, code: replacement.code, password: "a secure password" }), isStatus(429));
});

test("independent appeal review respects privacy and never exceeds reward slots", async () => {
  const { team, tester, outsider } = await users();
  const otherTester = await auth.register({ name: "Second Tester", email: "second@example.com", password: "another secure password", role: "TESTER" });
  const task = (await service.createTask(team, { ...taskInput, maxAccepted: 1 }));
  const disputed = (await service.submitReport(tester, task.id, reportInput));
  const other = (await service.submitReport(otherTester, task.id, reportInput));
  (await service.reviewReport(team, disputed.id, { decision: "REJECTED", feedback: "Outside the task scope." }));
  await assert.rejects(() => service.appealReport(otherTester, disputed.id, { reason: "This should not be allowed." }), isStatus(404));
  (await service.appealReport(tester, disputed.id, { reason: "The issue is within the stated task scope." }));
  await assert.rejects(() => service.pendingAppeals(outsider), isStatus(403));
  (await auth.authorizeModerator(outsider.email));
  assert.equal((await service.pendingAppeals(outsider)).length, 1);
  assert.equal((await service.getReport(outsider, disputed.id)).appeal?.status, "PENDING");
  (await service.reviewReport(team, other.id, { decision: "ACCEPTED", feedback: "Confirmed issue in scope." }));
  const result = (await service.resolveAppeal(outsider, disputed.id, { decision: "VALID", resolution: "The finding is valid, but the slot is already used." }));
  assert.equal(result.appeal?.status, "VALID_NO_SLOT");
  assert.equal(result.status, "REJECTED");
  assert.equal(result.paymentStatus, "NONE");
  assert.equal((await service.getTask(task.id)).acceptedCount, 1);
  await assert.rejects(() => service.resolveAppeal(outsider, disputed.id, { decision: "VALID", resolution: "Attempt a second decision." }), isStatus(409));

  const secondTask = (await service.createTask(team, { ...taskInput, maxAccepted: 1 }));
  const secondReport = (await service.submitReport(tester, secondTask.id, reportInput));
  (await service.reviewReport(team, secondReport.id, { decision: "REJECTED", feedback: "Not reproduced here." }));
  (await service.appealReport(tester, secondReport.id, { reason: "The supplied steps reproduce the issue." }));
  (await auth.authorizeModerator(team.email));
  assert.equal((await service.pendingAppeals(team)).length, 0);
  await assert.rejects(() => service.resolveAppeal(team, secondReport.id, { decision: "VALID", resolution: "Should not be able to moderate own bounty." }), isStatus(403));
  (await auth.authorizeModerator(outsider.email));
  const accepted = (await service.resolveAppeal(outsider, secondReport.id, { decision: "VALID", resolution: "Reproduced against the listed scope." }));
  assert.equal(accepted.appeal?.status, "ACCEPTED");
  assert.equal(accepted.status, "ACCEPTED");
  assert.equal(accepted.paymentStatus, "NONE");
});

test("password hashes, sessions, and explicit payer authorization are isolated", async () => {
  const { team, outsider } = await users();
  const stored = (await db()
    .prepare("SELECT password_hash FROM users WHERE id=?")
    .get(team.id)) as unknown as { password_hash: string };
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
  const token = (await auth.createSession(team.id));
  assert.equal((await auth.userForSession(token))?.id, team.id);
  assert.equal((await auth.userForSession("fabricated")), null);
  (await auth.authorizePayer(team.email));
  assert.equal((await auth.userForSession(token))?.payerAuthorized, true);
  (await auth.authorizePayer(outsider.email));
  assert.equal((await auth.userForSession(token))?.payerAuthorized, false);
  assert.equal((await auth.payerAuthorized(outsider.id)), true);
  (await auth.destroySession(token));
  assert.equal((await auth.userForSession(token)), null);
});

test("reports and evidence are private to author and task owner", async () => {
  const { team, tester, outsider } = await users();
  const task = (await service.createTask(team, taskInput));
  // Minimal PNG header is sufficient for storage magic validation; images are never executed.
  const png = Buffer.alloc(24);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png);
  png.write("IHDR", 12);
  png.writeUInt32BE(1, 16);
  png.writeUInt32BE(1, 20);
  const report = (await service.submitReport(tester, task.id, reportInput, png));
  assert.equal((await service.getReport(team, report.id)).authorId, tester.id);
  assert.equal((await service.getEvidence(tester, report.id)).type, "image/png");
  await assert.rejects(() => service.getReport(outsider, report.id), isStatus(404));
  await assert.rejects(() => service.getEvidence(outsider, report.id), isStatus(404));
  await assert.rejects(
    () =>
      service.reviewReport(tester, report.id, {
        decision: "ACCEPTED",
        feedback: "Approved",
      }),
    isStatus(403),
  );
  await assert.rejects(() => service.createTask(tester, taskInput), isStatus(403));
  await assert.rejects(
    () => service.submitReport(team, task.id, reportInput),
    isStatus(403),
  );
});

test("reward slots cannot be overbooked and reviews are final", async () => {
  const { team, tester } = await users();
  const task = (await service.createTask(team, { ...taskInput, maxAccepted: 1 }));
  const first = (await service.submitReport(tester, task.id, reportInput)),
    second = (await service.submitReport(tester, task.id, {
      ...reportInput,
      title: "Second reproducible issue",
    }));
  (await service.reviewReport(team, first.id, {
    decision: "ACCEPTED",
    feedback: "Reproduced, thank you.",
  }));
  await assert.rejects(
    () =>
      service.reviewReport(team, second.id, {
        decision: "ACCEPTED",
        feedback: "Reproduced too.",
      }),
    isStatus(409),
  );
  await assert.rejects(
    () =>
      service.reviewReport(team, first.id, {
        decision: "REJECTED",
        feedback: "Changed my mind.",
      }),
    isStatus(409),
  );
  assert.equal((await service.getTask(task.id)).acceptedCount, 1);
  assert.equal((await service.getReport(tester, second.id)).status, "SUBMITTED");
  await assert.rejects(
    () => service.submitReport(tester, task.id, reportInput),
    isStatus(409),
  );
});

test("the payer must own the task and be explicitly authorized", async () => {
  const { team, tester, outsider } = await users();
  const { report } = (await accepted(team, tester));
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
  (await auth.authorizePayer(outsider.email));
  await assert.rejects(
    service.payReport(outsider, report.id, gateway()),
    isStatus(404),
  );
  (await auth.authorizePayer(team.email));
  const paid = await service.payReport(team, report.id, gateway());
  assert.equal(paid.paymentStatus, "PAID");
  assert.equal(paid.fee, "0.0000001");
  assert.ok(paid.paidAt);
  assert.equal((await service.dashboard(tester)).stats.totalPaid, "1.25");
});

test("invoice amount, expiration, author and historical payment hash uniqueness are enforced", async () => {
  const { team, tester } = await users();
  const { task, report } = (await accepted(team, tester));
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
  const second = (await service.submitReport(tester, task.id, reportInput));
  (await service.reviewReport(team, second.id, {
    decision: "ACCEPTED",
    feedback: "Confirmed separately.",
  }));
  await assert.rejects(
    service.attachInvoice(
      tester,
      second.id,
      { invoice: "testnet-invoice-one" },
      gateway(),
    ),
    isStatus(409),
  );
  assert.equal((await service.getReport(tester, second.id)).paymentStatus, "NONE");
});

test("testers without a Fiber wallet can use the operator receiving node", async () => {
  const { team, tester } = await users();
  const { report } = (await accepted(team, tester));
  const calls: Array<{ amount: string; description: string }> = [];
  const createInvoice = async (amount: string, description: string) => {
    calls.push({ amount, description });
    return { invoice: "fibtoperatorreceiverinvoice" };
  };
  const address = "ckt1qrfrwcdnvssswdwpn3s9v8fp87emat306ctjwsm3nmlkjg8qyza2cqgqqx0r8ye9e2hqd7sc9wpxxvlul6ynzltyvqftele3";
  await assert.rejects(
    service.generateOperatorInvoice(team, report.id, {}, gateway(), createInvoice),
    isStatus(403),
  );
  const ready = await service.generateOperatorInvoice(
    tester,
    report.id,
    { payoutAddress: address },
    gateway(),
    createInvoice,
  );
  assert.equal(ready.paymentStatus, "READY");
  assert.equal(ready.invoice, "fibtoperatorreceiverinvoice");
  assert.equal(ready.payoutAddress, address);
  assert.deepEqual(calls, [
    { amount: "1.25", description: "FiberBounty accepted report reward" },
  ]);
  const offline = await accepted(team, tester, 1);
  await assert.rejects(
    service.generateOperatorInvoice(
      tester,
      offline.report.id,
      {},
      gateway(),
      async () => {
        throw new Error("node offline");
      },
    ),
    isStatus(503),
  );
  assert.equal(
    (await service.getReport(tester, offline.report.id)).paymentStatus,
    "NONE",
  );
});

test("concurrent pay requests reserve one attempt before sending", async () => {
  const { team, tester } = await users();
  (await auth.authorizePayer(team.email));
  const { report } = (await accepted(team, tester));
  let resolveSend!: (value: {
      paymentHash: string;
      status: "PAID";
      feeAtomic: string;
    }) => void,
    sends = 0;
  let signalSend!: () => void;
  const sendStarted = new Promise<void>((resolve) => { signalSend = resolve; });
  const gw = gateway({
    send: () => {
      sends++;
      signalSend();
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
  await sendStarted;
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
  (await auth.authorizePayer(team.email));
  const { report } = (await accepted(team, tester));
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
  (await auth.authorizePayer(team.email));
  const { report } = (await accepted(team, tester));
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
  (await auth.authorizePayer(team.email));
  const { report } = (await accepted(team, tester));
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
  assert.equal((await service.dashboard(team)).stats.totalPaid, "0");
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
  const code = emailText.match(/Your verification code: (\d{6})/)?.[1];
  assert.ok(code);
  assert.match(emailHtml, /Hi QA &amp; User,/);
  assert.ok(emailHtml.includes(code));
  assert.equal((await handle(request("auth/login", { email: registration.email, password: registration.password }, { Origin: "http://localhost:3001" }))).status, 403);
  assert.equal((await handle(request("auth/verify-email", { email: registration.email, code, password: "wrong password" }, { Origin: "http://localhost:3001" }))).status, 400);
  assert.equal((await handle(request("auth/verify-email", { email: registration.email, code, password: registration.password }, { Origin: "http://localhost:3001" }))).status, 200);
  assert.equal((await handle(request("auth/verify-email", { email: registration.email, code, password: registration.password }, { Origin: "http://localhost:3001" }))).status, 400);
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
  (await auth.rateLimit("test-limit", 2, 60000));
  (await auth.rateLimit("test-limit", 2, 60000));
  await assert.rejects(() => auth.rateLimit("test-limit", 2, 60000), isStatus(429));
  const token = (await auth.createSession(team.id));
  (await db()
    .prepare("UPDATE sessions SET expires_at=?")
    .run(Date.now() - 1));
  assert.equal((await auth.userForSession(token)), null);
});

test("concurrent refresh cannot adopt historical payment success during preflight", async () => {
  const { team, tester } = await users();
  (await auth.authorizePayer(team.email));
  const { report } = (await accepted(team, tester));
  let release!: () => void,
    queries = 0;
  let signalPreflight!: () => void;
  const preflightStarted = new Promise<void>((resolve) => { signalPreflight = resolve; });
  const gw = gateway({
    preflight: () =>
      new Promise((resolve) => {
        release = resolve;
        signalPreflight();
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
  await preflightStarted;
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
  (await db().prepare("UPDATE users SET email_verified_at=? WHERE email=?").run(new Date().toISOString(), "spaces@example.com"));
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
  (await auth.authorizePayer(team.email));
  const { report } = (await accepted(team, tester));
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
  assert.equal((await service.dashboard(team)).stats.totalPaid, "0");
});


test("failed database transactions roll back all writes", async () => {
  await assert.rejects(transaction(async () => {
    await db().prepare("INSERT INTO settings(key,value) VALUES(?,?)").run("rollback-test", "first");
    await db().prepare("INSERT INTO settings(key,value) VALUES(?,?)").run("rollback-test", "duplicate");
  }));
  assert.equal(await db().prepare("SELECT value FROM settings WHERE key=?").get("rollback-test"), undefined);
});
