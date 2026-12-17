import { AppError, assert } from "./errors";
import * as auth from "./auth";
import * as service from "./service";
import { fiberHealth } from "./fiber";
import type { User } from "./types";
import { emailConfigured, sendVerificationEmail } from "./mail";
import { db } from "./db";
import { createHash } from "node:crypto";

const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};
export function json(
  value: unknown,
  status = 200,
  extra: Record<string, string> = {},
) {
  return Response.json(value, { status, headers: { ...headers, ...extra } });
}
export function cookieToken(request: Request): string | undefined {
  return request.headers
    .get("cookie")
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${auth.COOKIE}=`))
    ?.slice(auth.COOKIE.length + 1);
}
async function userFor(request: Request): Promise<User> {
  const user = await auth.userForSession(cookieToken(request));
  assert(user, 401, "Sign in to continue.");
  return user;
}
export function assertOrigin(request: Request) {
  let expected: string;
  try {
    expected = new URL(process.env.APP_URL || "http://127.0.0.1:3001").origin;
  } catch {
    throw new AppError(503, "The application URL is not configured correctly.");
  }
  const supplied = request.headers.get("origin");
  // Browser mutations must originate from the configured app; no reflected Host allowlist.
  assert(
    supplied === expected,
    403,
    "This request did not originate from this application.",
  );
  const fetchSite = request.headers.get("sec-fetch-site");
  assert(
    !fetchSite || ["same-origin", "none"].includes(fetchSite),
    403,
    "Cross-site requests are not allowed.",
  );
}
async function boundedBody(
  request: Request,
  limit: number,
): Promise<Uint8Array> {
  const declared = request.headers.get("content-length");
  if (declared)
    assert(
      /^\d+$/.test(declared) && Number(declared) <= limit,
      413,
      "This request is too large.",
    );
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader(),
    chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        throw new AppError(413, "This request is too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}
async function jsonBody(request: Request): Promise<unknown> {
  assert(
    request.headers.get("content-type")?.split(";")[0].trim() ===
      "application/json",
    415,
    "Send this request as JSON.",
  );
  const bytes = await boundedBody(request, 64 * 1024);
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new AppError(400, "The JSON body is invalid.");
  }
}
async function reportBody(request: Request) {
  const contentType = request.headers.get("content-type") || "";
  assert(
    contentType.startsWith("multipart/form-data;"),
    415,
    "Submit reports using multipart form data.",
  );
  const bytes = await boundedBody(request, 4 * 1024 * 1024 + 64 * 1024);
  let form: FormData;
  try {
    form = await new Response(Buffer.from(bytes), {
      headers: { "Content-Type": contentType },
    }).formData();
  } catch {
    throw new AppError(400, "The report upload could not be read.");
  }
  const fields = ["title", "steps", "expected", "actual", "environment"];
  const body = Object.fromEntries(
    fields.map((field) => [field, form.get(field)]),
  );
  for (const field of fields)
    assert(form.getAll(field).length === 1, 400, `Provide one ${field} field.`);
  assert(
    form.getAll("screenshot").length <= 1,
    400,
    "Upload one screenshot per report.",
  );
  const screenshot = form.get("screenshot");
  assert(
    !screenshot || screenshot instanceof File,
    400,
    "Screenshot must be an uploaded file.",
  );
  const evidence =
    screenshot instanceof File && screenshot.size > 0
      ? new Uint8Array(await screenshot.arrayBuffer())
      : undefined;
  return { body, evidence };
}
function authRateKey(request: Request): string {
  // Set TRUST_PROXY=1 only behind a proxy that replaces X-Forwarded-For.
  const peer =
    process.env.TRUST_PROXY === "1"
      ? (
          request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
          "unknown"
        ).slice(0, 80)
      : "shared";
  return `auth:${peer}`;
}
export async function handle(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url),
      segments = url.pathname
        .replace(/^\/api\/?/, "")
        .split("/")
        .filter(Boolean),
      method = request.method;
    if (["POST", "PATCH", "DELETE", "PUT"].includes(method))
      assertOrigin(request);
    if (method === "GET" && segments.join("/") === "session")
      return json({ user: await auth.userForSession(cookieToken(request)) });
    if (method === "GET" && segments.join("/") === "notifications")
      return json(await service.notifications(await userFor(request)));
    if (method === "POST" && segments.join("/") === "notifications/read") {
      await service.markNotificationsRead(await userFor(request));
      return json({ ok: true });
    }
    if (segments[0] === "profiles" && segments.length === 2 && method === "GET") {
      const profile = await db().prepare(`SELECT u.id, u.name, u.role, u.created_at AS createdAt,
        w.address AS walletAddress FROM users u LEFT JOIN public_wallets w ON w.user_id=u.id
        WHERE u.id=? AND u.role='TEAM'`).get(segments[1]);
      assert(profile, 404, "Profile not found.");
      return json({ profile });
    }
    if (segments.join("/") === "wallet" && method === "GET") {
      const user = await userFor(request);
      const wallet = await db().prepare("SELECT address FROM public_wallets WHERE user_id=?").get(user.id) as unknown as { address: string } | undefined;
      return json({ address: wallet?.address ?? null });
    }
    if (segments.join("/") === "wallet" && method === "POST") {
      const user = await userFor(request);
      assert(user.role === "TEAM", 403, "Only team profiles can publish a wallet.");
      const body = await jsonBody(request) as { address?: unknown };
      assert(body && (body.address === null || (typeof body.address === "string" && /^ckt1[023456789acdefghjklmnpqrstuvwxyz]{20,200}$/.test(body.address))), 400, "Provide a valid-looking CKB testnet address.");
      if (body.address === null) await db().prepare("DELETE FROM public_wallets WHERE user_id=?").run(user.id);
      else await db().prepare("INSERT INTO public_wallets(user_id,address) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET address=excluded.address").run(user.id, body.address as string);
      return json({ ok: true });
    }
    if (segments[0] === "auth" && segments.length === 2 && method === "POST") {
      if (segments[1] === "logout") {
        await auth.destroySession(cookieToken(request));
        return json({ ok: true }, 200, {
          "Set-Cookie": auth.sessionCookie("", true),
        });
      }
      assert(
        ["register", "login", "verify-email", "resend-verification"].includes(segments[1]),
        404,
        "Endpoint not found.",
      );
      await auth.rateLimit(authRateKey(request), 60, 60000);
      if (segments[1] === "verify-email") {
        await auth.rateLimit(`verify:${authRateKey(request)}`, 20, 15 * 60000);
        await auth.verifyEmail(await jsonBody(request));
        return json({ ok: true });
      }
      if (segments[1] === "resend-verification") {
        const body = await jsonBody(request) as { email?: unknown };
        const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
        await auth.rateLimit(`resend:${authRateKey(request)}:${createHash("sha256").update(email).digest("hex")}`, 3, 60 * 60000);
        assert(emailConfigured(), 503, "Email verification is temporarily unavailable. Please try again later.");
        const verification = await auth.issueEmailVerification(email);
        if (verification) {
          try { await sendVerificationEmail(verification); }
          catch { console.error("FiberBounty verification email could not be sent."); throw new AppError(503, "Email could not be sent. Please try again later."); }
        }
        return json({ ok: true });
      }
      if (segments[1] === "register")
        await auth.rateLimit(`register:${authRateKey(request)}`, 10, 3600000);
      if (segments[1] === "register")
        assert(emailConfigured(), 503, "Email verification is temporarily unavailable. Please try again later.");
      const body = await jsonBody(request),
        user = await (segments[1] === "register"
          ? auth.register(body)
          : auth.login(body));
      if (segments[1] === "register") {
        const verification = await auth.issueEmailVerification(user.email);
        assert(verification, 500, "Could not create verification code.");
        try {
          await sendVerificationEmail(verification);
        } catch {
          console.error("FiberBounty verification email could not be sent.");
          throw new AppError(503, "Account created, but the verification email could not be sent. Please request a new code.");
        }
        return json({ verificationRequired: true }, 201);
      }
      await auth.destroySession(cookieToken(request));
      return json({ user }, 200, {
        "Set-Cookie": auth.sessionCookie(await auth.createSession(user.id)),
      });
    }
    if (segments[0] === "tasks") {
      if (segments.length === 1 && method === "GET")
        return json({
          tasks: await service.listTasks(
            url.searchParams.get("search") || "",
            url.searchParams.get("platform") || "",
          ),
        });
      if (segments.length === 2 && method === "GET")
        return json({ task: await service.getTask(segments[1]) });
      const user = await userFor(request);
      if (segments.length === 1 && method === "POST") {
        await auth.rateLimit(`tasks:${user.id}`, 30, 3600000);
        return json(
          { task: await service.createTask(user, await jsonBody(request)) },
          201,
        );
      }
      if (segments.length === 2 && method === "PATCH")
        return json({
          task: await service.updateTask(user, segments[1], await jsonBody(request)),
        });
      if (
        segments.length === 3 &&
        segments[2] === "reports" &&
        method === "POST"
      ) {
        await auth.rateLimit(`report:${user.id}`, 30, 3600000);
        const { body, evidence } = await reportBody(request);
        return json(
          { report: await service.submitReport(user, segments[1], body, evidence) },
          201,
        );
      }
    }
    if (
      segments[0] === "dashboard" &&
      segments.length === 1 &&
      method === "GET"
    )
      return json(await service.dashboard(await userFor(request)));
    if (segments.join("/") === "moderation/appeals" && method === "GET")
      return json({ reports: await service.pendingAppeals(await userFor(request)) });
    if (segments[0] === "reports" && segments.length >= 2) {
      const user = await userFor(request),
        id = segments[1];
      if (segments.length === 2 && method === "GET") {
        const report = await service.getReport(user, id);
        return json({ report, task: await service.getTask(report.taskId) });
      }
      if (segments.length === 3 && method === "POST") {
        const action = segments[2];
        if (action === "review")
          return json({
            report: await service.reviewReport(user, id, await jsonBody(request)),
          });
        if (action === "appeal") {
          await auth.rateLimit(`appeal:${user.id}`, 20, 3600000);
          return json({ report: await service.appealReport(user, id, await jsonBody(request)) });
        }
        if (action === "resolve-appeal")
          return json({ report: await service.resolveAppeal(user, id, await jsonBody(request)) });
        if (action === "invoice") {
          await auth.rateLimit(`invoice:${user.id}`, 30, 60000);
          return json({
            report: await service.attachInvoice(
              user,
              id,
              await jsonBody(request),
            ),
          });
        }
        if (action === "generate-invoice") {
          await auth.rateLimit(`invoice:${user.id}`, 30, 60000);
          return json({
            report: await service.generateOperatorInvoice(user, id, await jsonBody(request)),
          });
        }
        if (action === "pay") {
          await auth.rateLimit(`pay:${user.id}`, 30, 60000);
          return json({ report: await service.payReport(user, id) });
        }
        if (action === "payment-status") {
          await auth.rateLimit(`status:${user.id}`, 60, 60000);
          return json({ report: await service.reconcilePayment(user, id) });
        }
      }
    }
    if (segments.join("/") === "fiber/status" && method === "GET") {
      const user = await userFor(request);
      await auth.rateLimit(`health:${user.id}`, 30, 60000);
      return json({
        ...(await fiberHealth()),
        payerAuthorized: await auth.payerAuthorized(user.id),
      });
    }
    if (
      segments[0] === "evidence" &&
      segments.length === 2 &&
      method === "GET"
    ) {
      const { bytes, type } = await service.getEvidence(
        await userFor(request),
        segments[1],
      );
      const content = Buffer.from(bytes);
      return new Response(content, {
        headers: {
          ...headers,
          "Content-Type": type,
          "Content-Length": String(content.length),
          "Content-Disposition": 'inline; filename="screenshot"',
          "Content-Security-Policy": "default-src 'none'; sandbox",
        },
      });
    }
    throw new AppError(404, "Endpoint not found.");
  } catch (error) {
    if (error instanceof AppError)
      return json({ error: error.message }, error.status);
    // Do not expose SQL, credentials, payment-node responses, or raw exception text.
    console.error(
      "FiberBounty request failed:",
      error instanceof Error ? error.name : "UnknownError",
    );
    return json(
      { error: "The request could not be completed. Please try again." },
      500,
    );
  }
}
