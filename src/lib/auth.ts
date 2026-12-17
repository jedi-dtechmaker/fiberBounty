import {
  randomBytes,
  randomInt,
  randomUUID,
  createHash,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { db, transaction } from "./db";
import { AppError, assert } from "./errors";
import * as v from "./validation";
import type { User, Role } from "./types";
const scrypt = promisify(scryptCallback);
async function execute({ sql, args }: { sql: string; args: (string | number)[] }): Promise<{ rows: Record<string, unknown>[]; rowsAffected: number }> {
  const statement = db().prepare(sql);
  if (/^\s*SELECT\b/i.test(sql) || /\bRETURNING\b/i.test(sql)) {
    const rows = await statement.all(...args) as Record<string, unknown>[];
    return { rows, rowsAffected: 0 };
  }
  const result = await statement.run(...args);
  return { rows: [], rowsAffected: Number(result.changes) };
}
export const COOKIE = "fiberbounty_session";
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
function passwordValue(value: unknown, min: number): string {
  assert(typeof value === "string" && value.length >= min && value.length <= 128, 400, `Password must be ${min}–128 characters.`);
  return value;
}
type UserRow = {
  id: string;
  name: string;
  email: string;
  role: Role;
  password_hash: string;
  email_verified_at?: string | null;
};
export async function payerAuthorized(id: string): Promise<boolean> {
  const result = await execute({sql: "SELECT value FROM settings WHERE key='payer_user_id'", args: []});
  return result.rows[0]?.value === id;
}
export async function moderatorAuthorized(id: string): Promise<boolean> {
  const result = await execute({sql: "SELECT value FROM settings WHERE key='moderator_user_id'", args: []});
  return result.rows[0]?.value === id;
}
async function publicUser(row: UserRow): Promise<User> {
  const [payer, moderator] = await Promise.all([payerAuthorized(row.id), moderatorAuthorized(row.id)]);
  return { id: row.id, name: row.name, email: row.email, role: row.role, payerAuthorized: payer, moderatorAuthorized: moderator };
}
export async function rateLimit(key: string, limit: number, windowMs: number): Promise<void> {
  const now = Date.now();
  // The increment and limit check happen in one statement, even across serverless instances.
  const result = await execute({
    sql: `INSERT INTO rate_limits(key,count,reset_at) VALUES(?,1,?)
      ON CONFLICT(key) DO UPDATE SET
        count=CASE WHEN reset_at<=? THEN 1 ELSE count+1 END,
        reset_at=CASE WHEN reset_at<=? THEN excluded.reset_at ELSE reset_at END
      WHERE reset_at<=? OR count<? RETURNING count`,
    args: [key, now + windowMs, now, now, now, limit],
  });
  assert(result.rows.length > 0, 429, "Too many attempts. Please try again later.");
  await execute({sql: "DELETE FROM rate_limits WHERE reset_at < ?", args: [now - 86400000]});
}
export async function register(input: unknown): Promise<User> {
  const body = v.object(input), name = v.text(body.name, "Name", 2, 80), email = v.email(body.email);
  const password = passwordValue(body.password, 10), role = v.choice(body.role, ["TEAM", "TESTER"] as const, "account type");
  assert(!(await execute({sql: "SELECT id FROM users WHERE email=?", args: [email]})).rows.length, 409, "An account with this email already exists.");
  const salt = randomBytes(16).toString("hex");
  const hash = ((await scrypt(password, salt, 64)) as Buffer).toString("hex");
  const row: UserRow = { id: randomUUID(), name, email, role, password_hash: `${salt}:${hash}` };
  try {
    await execute({sql: "INSERT INTO users(id,name,email,password_hash,role,created_at) VALUES(?,?,?,?,?,?)", args: [row.id, name, email, row.password_hash, role, new Date().toISOString()]});
  } catch (error) {
    if ((await execute({sql: "SELECT id FROM users WHERE email=?", args: [email]})).rows.length)
      throw new AppError(409, "An account with this email already exists.");
    throw error;
  }
  return publicUser(row);
}
export async function login(input: unknown): Promise<User> {
  const body = v.object(input), email = v.email(body.email), password = passwordValue(body.password, 1);
  await rateLimit(`login:${createHash("sha256").update(email).digest("hex")}`, 10, 15 * 60000);
  const result = await execute({sql: "SELECT * FROM users WHERE email=?", args: [email]});
  const row = result.rows[0] as unknown as UserRow | undefined;
  const [salt, expected] = row?.password_hash.split(":") || ["00000000000000000000000000000000", "00".repeat(64)];
  const actual = (await scrypt(password, salt, 64)) as Buffer;
  assert(row && timingSafeEqual(Buffer.from(expected, "hex"), actual), 401, "Email or password is incorrect.");
  assert(row.email_verified_at, 403, "Verify your email before signing in. You can request a new code below.");
  return publicUser(row);
}
function tokenHash(token: string) { return createHash("sha256").update(token).digest("hex"); }
export async function issueEmailVerification(emailInput: unknown): Promise<{ email: string; name: string; code: string } | null> {
  const email = v.email(emailInput);
  const result = await execute({sql: "SELECT id, name, email, email_verified_at FROM users WHERE email=?", args: [email]});
  const row = result.rows[0] as unknown as UserRow | undefined;
  if (!row || row.email_verified_at) return null;
  const code = randomInt(1000000).toString().padStart(6, "0");
  const salt = randomBytes(16).toString("hex");
  const hash = ((await scrypt(code, salt, 64)) as Buffer).toString("hex");
  await execute({sql: "INSERT INTO email_verification_tokens(token_hash,user_id,expires_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at", args: [`${salt}:${hash}`, row.id, Date.now() + 10 * 60 * 1000]});
  return { email: row.email, name: row.name, code };
}
export async function verifyEmail(input: unknown): Promise<void> {
  const body = v.object(input), email = v.email(body.email), code = v.text(body.code, "Verification code", 6, 6);
  assert(/^\d{6}$/.test(code), 400, "Enter the six-digit verification code.");
  const password = passwordValue(body.password, 1);
  await rateLimit(`verify-email-account:${createHash("sha256").update(email).digest("hex")}`, 5, 10 * 60 * 1000);
  const result = await execute({sql: "SELECT u.*, t.token_hash AS code_hash FROM users u JOIN email_verification_tokens t ON t.user_id=u.id WHERE u.email=? AND t.expires_at>?", args: [email, Date.now()]});
  const row = result.rows[0] as unknown as (UserRow & { code_hash: string }) | undefined;
  const [passwordSalt, expectedPassword] = row?.password_hash.split(":") || ["00000000000000000000000000000000", "00".repeat(64)];
  const [codeSalt, expectedCode] = row?.code_hash.split(":") || ["00000000000000000000000000000000", "00".repeat(64)];
  const [actualPassword, actualCode] = await Promise.all([scrypt(password, passwordSalt, 64), scrypt(code, codeSalt, 64)]) as [Buffer, Buffer];
  assert(row && expectedCode && timingSafeEqual(Buffer.from(expectedPassword, "hex"), actualPassword) && timingSafeEqual(Buffer.from(expectedCode, "hex"), actualCode), 400, "Invalid or expired verification code or incorrect password.");
  await transaction(async () => {
    const valid = await execute({sql: "DELETE FROM email_verification_tokens WHERE token_hash=? AND user_id=? AND expires_at>?", args: [row.code_hash, row.id, Date.now()]});
    assert(valid.rowsAffected === 1, 400, "Invalid or expired verification code.");
    await execute({sql: "UPDATE users SET email_verified_at=? WHERE id=?", args: [new Date().toISOString(), row.id]});
    await execute({sql: "DELETE FROM sessions WHERE user_id=?", args: [row.id]});
  });
}
export async function createSession(userId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url"), now = Date.now();
  await execute({sql: "DELETE FROM sessions WHERE expires_at<=?", args: [now]});
  await execute({sql: "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)", args: [tokenHash(token), userId, now + SESSION_MS]});
  return token;
}
export async function userForSession(token: string | undefined): Promise<User | null> {
  if (!token || token.length > 100) return null;
  const result = await execute({sql: "SELECT u.* FROM users u JOIN sessions s ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.email_verified_at IS NOT NULL", args: [tokenHash(token), Date.now()]});
  const row = result.rows[0] as unknown as UserRow | undefined;
  return row ? publicUser(row) : null;
}
export async function destroySession(token: string | undefined): Promise<void> {
  if (token) await execute({sql: "DELETE FROM sessions WHERE token_hash=?", args: [tokenHash(token)]});
}
export async function authorizePayer(emailInput: string): Promise<User> {
  const email = v.email(emailInput);
  const result = await execute({sql: "SELECT * FROM users WHERE email=?", args: [email]});
  const row = result.rows[0] as unknown as UserRow | undefined;
  assert(row && row.role === "TEAM", 404, "Create a team account with this email before authorizing it.");
  await execute({sql: "INSERT INTO settings(key,value) VALUES('payer_user_id',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", args: [row.id]});
  return publicUser(row);
}
export async function authorizeModerator(emailInput: string): Promise<User> {
  const result = await execute({sql: "SELECT * FROM users WHERE email=? AND email_verified_at IS NOT NULL", args: [v.email(emailInput)]});
  const row = result.rows[0] as unknown as UserRow | undefined;
  assert(row, 404, "Create and verify the moderator account first.");
  await execute({sql: "INSERT INTO settings(key,value) VALUES('moderator_user_id',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", args: [row.id]});
  return publicUser(row);
}
export function sessionCookie(token: string, clear = false): string {
  const secure = process.env.APP_URL ? new URL(process.env.APP_URL).protocol === "https:" : process.env.NODE_ENV === "production";
  return `${COOKIE}=${clear ? "" : token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${clear ? 0 : SESSION_MS / 1000}${secure ? "; Secure" : ""}`;
}
