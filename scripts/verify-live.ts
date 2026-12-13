/** Real application test. Run against an isolated app DB, never a shared public deployment. */
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { resolve, sep } from "node:path";
import * as auth from "../src/lib/auth";
import { closeDb, db } from "../src/lib/db";

async function main() {
  if (process.env.FIBER_LIVE_TEST !== "1")
    throw new Error(
      "Set FIBER_LIVE_TEST=1: this creates verification accounts and sends 1 real testCKB. Use an isolated DATABASE_PATH.",
    );
  const base = process.env.VERIFICATION_URL || "http://127.0.0.1:3101";
  if (!["localhost", "127.0.0.1"].includes(new URL(base).hostname))
    throw new Error(
      "Live verification is restricted to your local application.",
    );
  if (process.env.TURSO_DATABASE_URL) throw new Error("Unset TURSO_DATABASE_URL to use the isolated verification database.");
  const databasePath = process.env.DATABASE_PATH;
  if (!databasePath || databasePath === ":memory:") throw new Error("Set DATABASE_PATH to an isolated verification database.");
  const absoluteDatabasePath = resolve(databasePath);
  const verificationDirectory = resolve("data/verification") + sep;
  if (!absoluteDatabasePath.startsWith(verificationDirectory) && !absoluteDatabasePath.startsWith(`/tmp${sep}`))
    throw new Error("DATABASE_PATH must be inside data/verification or /tmp.");
  const suffix = randomBytes(6).toString("hex");
  const password = randomBytes(24).toString("hex");
  const jars = { team: "", tester: "", stranger: "" };
  type Actor = keyof typeof jars;
  async function api(
    actor: Actor,
    path: string,
    body?: unknown,
    method = body === undefined ? "GET" : "POST",
    expected = 200,
  ): Promise<any> {
    const response = await fetch(base + path, {
      method,
      headers: {
        "content-type": "application/json",
        origin: base,
        ...(jars[actor] ? { cookie: jars[actor] } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const cookie = response.headers.get("set-cookie");
    if (cookie) jars[actor] = cookie.split(";")[0];
    const result = await response.json();
    if (response.status !== expected)
      throw new Error(
        `${method} ${path}: expected ${expected}, got ${response.status}: ${JSON.stringify(result)}`,
      );
    return result;
  }
  const teamEmail = `verification-team-${suffix}@example.test`;
  console.log("Creating isolated verified test fixtures; email delivery is tested separately.");
  for (const actor of ["team", "tester", "stranger"] as Actor[]) {
    const email = actor === "team" ? teamEmail : `verification-${actor}-${suffix}@example.test`;
    const user = await auth.register({ name: `Verification ${actor}`, email, password, role: actor === "team" ? "TEAM" : "TESTER" });
    await db().prepare("UPDATE users SET email_verified_at=? WHERE id=?").run(new Date().toISOString(), user.id);
    await api(actor, "/api/auth/login", { email, password });
  }
  closeDb();
  execFileSync(
    process.execPath,
    [
      "--env-file-if-exists=.env.local",
      "--import",
      "tsx",
      "scripts/authorize-payer.ts",
      teamEmail,
    ],
    { stdio: "pipe", env: process.env },
  );
  const { task } = await api(
    "team",
    "/api/tasks",
    {
      title: "Verify the FiberBounty report and payout workflow",
      productName: "FiberBounty verification",
      productUrl: base,
      description:
        "Functional release verification of our own local application.",
      instructions:
        "Check the report submission, review and confirmed testnet payout flow.",
      scope:
        "Only this local application and this release verification session.",
      platform: "WEB",
      reward: "1",
      maxAccepted: 1,
      reviewDays: 3,
    },
    "POST",
    201,
  );
  const form = new FormData();
  for (const [key, value] of Object.entries({
    title: "Review status must remain separate from payout status",
    steps:
      "1. Submit this report.\n2. Accept it from the team account.\n3. Verify it is unpaid before settlement.",
    expected: "Acceptance is visible without falsely marking the reward paid.",
    actual:
      "This verification checks that acceptance and settlement remain distinct.",
    environment: "Local Chromium / CKB testnet",
  }))
    form.set(key, value);
  const submitted = await fetch(`${base}/api/tasks/${task.id}/reports`, {
    method: "POST",
    headers: { cookie: jars.tester, origin: base },
    body: form,
  });
  if (submitted.status !== 201)
    throw new Error(`Report submission failed: ${await submitted.text()}`);
  let { report } = await submitted.json();
  const denied = await fetch(`${base}/api/reports/${report.id}`, {
    headers: { cookie: jars.stranger },
  });
  if (![403, 404].includes(denied.status))
    throw new Error("An unrelated account could access a private report.");
  ({ report } = await api("team", `/api/reports/${report.id}/review`, {
    decision: "ACCEPTED",
    feedback: "Confirmed during the local release workflow verification.",
  }));
  if (report.paymentStatus === "PAID")
    throw new Error("Acceptance incorrectly marked report paid.");
  const receiver = process.env.FIBER_RECEIVER_RPC_URL;
  if (!receiver)
    throw new Error(
      "FIBER_RECEIVER_RPC_URL must identify your real receiving testnet node.",
    );
  async function rpc(method: string, params?: object) {
    const response = await fetch(receiver!, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(process.env.FIBER_RECEIVER_RPC_TOKEN
          ? { authorization: `Bearer ${process.env.FIBER_RECEIVER_RPC_TOKEN}` }
          : {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params: params ? [params] : [],
      }),
      signal: AbortSignal.timeout(15000),
    });
    const json = await response.json();
    if (!response.ok || json.error)
      throw new Error(`Receiver RPC ${method} failed`);
    return json.result;
  }
  const node = await rpc("node_info");
  if (
    node.chain_hash !==
    "0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606"
  )
    throw new Error("Receiver must be on CKB testnet.");
  const invoice = await rpc("new_invoice", {
    amount: "0x5f5e100",
    currency: "Fibt",
    expiry: "0x258",
    description: `FiberBounty verification ${report.id}`,
  });
  ({ report } = await api("tester", `/api/reports/${report.id}/invoice`, {
    invoice: invoice.invoice_address,
  }));
  ({ report } = await api("team", `/api/reports/${report.id}/pay`, {}));
  for (let i = 0; i < 30 && report.paymentStatus !== "PAID"; i++) {
    if (report.paymentStatus === "FAILED")
      throw new Error(`Payment failed: ${report.paymentError}`);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    ({ report } = await api(
      "team",
      `/api/reports/${report.id}/payment-status`,
      {},
    ));
  }
  if (report.paymentStatus !== "PAID")
    throw new Error(
      "Payment did not confirm within the verification window. It may still be pending; do not resend blindly.",
    );
  const received = await rpc("get_invoice", {
    payment_hash: report.paymentHash,
  });
  if (received.status !== "Paid")
    throw new Error(`Payer confirmed but receiver state is ${received.status}`);
  const evidence = {
    verifiedAt: new Date().toISOString(),
    network: "CKB testnet",
    reward: "1 testCKB",
    taskId: task.id,
    reportId: report.id,
    paymentHash: report.paymentHash,
    payerStatus: report.paymentStatus,
    receiverStatus: received.status,
    privacyCheck: "unrelated user denied",
    approvalCheck: "approval did not imply payment",
  };
  const evidencePath = process.env.VERIFICATION_EVIDENCE_PATH || "data/verification/live-payment.json";
  mkdirSync(dirname(evidencePath), { recursive: true });
  writeFileSync(
    evidencePath,
    JSON.stringify(evidence, null, 2) + "\n",
  );
  console.log(JSON.stringify(evidence, null, 2));
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
