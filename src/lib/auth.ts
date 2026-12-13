import {
  randomBytes,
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
export const COOKIE = "fiberbounty_session";
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
function passwordValue(value: unknown, min: number): string {
  assert(
    typeof value === "string" && value.length >= min && value.length <= 128,
    400,
    `Password must be ${min}–128 characters.`,
  );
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
export function payerAuthorized(id: string): boolean {
  const setting = db()
    .prepare("SELECT value FROM settings WHERE key='payer_user_id'")
    .get() as { value: string } | undefined;
  return setting?.value === id;
}
export function moderatorAuthorized(id: string): boolean {
  const setting = db().prepare("SELECT value FROM settings WHERE key='moderator_user_id'").get() as { value: string } | undefined;
  return setting?.value === id;
}
function publicUser(row: UserRow): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    payerAuthorized: payerAuthorized(row.id),
    moderatorAuthorized: moderatorAuthorized(row.id),
  };
}
export function rateLimit(key: string, limit: number, windowMs: number) {
  transaction(() => {
    const now = Date.now();
    const row = db()
      .prepare("SELECT count, reset_at FROM rate_limits WHERE key=?")
      .get(key) as { count: number; reset_at: number } | undefined;
    if (!row || row.reset_at <= now)
      db()
        .prepare(
          "INSERT INTO rate_limits(key,count,reset_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET count=1,reset_at=excluded.reset_at",
        )
        .run(key, now + windowMs);
    else {
      assert(
        row.count < limit,
        429,
        "Too many attempts. Please try again later.",
      );
      db().prepare("UPDATE rate_limits SET count=count+1 WHERE key=?").run(key);
    }
    db()
      .prepare("DELETE FROM rate_limits WHERE reset_at < ?")
      .run(now - 86400000);
  });
}
export async function register(input: unknown): Promise<User> {
  const body = v.object(input),
    name = v.text(body.name, "Name", 2, 80),
    email = v.email(body.email);
  const password = passwordValue(body.password, 10),
    role = v.choice(body.role, ["TEAM", "TESTER"] as const, "account type");
  assert(
    !db().prepare("SELECT id FROM users WHERE email=?").get(email),
    409,
    "An account with this email already exists.",
  );
  const salt = randomBytes(16).toString("hex");
  const hash = ((await scrypt(password, salt, 64)) as Buffer).toString("hex");
  const row: UserRow = {
    id: randomUUID(),
    name,
    email,
    role,
    password_hash: `${salt}:${hash}`,
  };
  try {
    db()
      .prepare(
        "INSERT INTO users(id,name,email,password_hash,role,created_at) VALUES(?,?,?,?,?,?)",
      )
      .run(
        row.id,
        name,
        email,
        row.password_hash,
        role,
        new Date().toISOString(),
      );
  } catch (error) {
    if (db().prepare("SELECT id FROM users WHERE email=?").get(email))
      throw new AppError(409, "An account with this email already exists.");
    throw error;
  }
  return publicUser(row);
}
export async function login(input: unknown): Promise<User> {
  const body = v.object(input),
    email = v.email(body.email),
    password = passwordValue(body.password, 1);
  rateLimit(
    `login:${createHash("sha256").update(email).digest("hex")}`,
    10,
    15 * 60000,
  );
  const row = db().prepare("SELECT * FROM users WHERE email=?").get(email) as
    UserRow | undefined;
  const [salt, expected] = row?.password_hash.split(":") || [
    "00000000000000000000000000000000",
    "00".repeat(64),
  ];
  const actual = (await scrypt(password, salt, 64)) as Buffer;
  assert(
    row && timingSafeEqual(Buffer.from(expected, "hex"), actual),
    401,
    "Email or password is incorrect.",
  );
  assert(row.email_verified_at, 403, "Verify your email before signing in. You can request a new link below.");
  return publicUser(row);
}
function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
export function issueEmailVerification(emailInput: unknown): { email: string; name: string; token: string } | null {
  const email = v.email(emailInput);
  const row = db().prepare("SELECT id, name, email, email_verified_at FROM users WHERE email=?").get(email) as UserRow | undefined;
  if (!row || row.email_verified_at) return null;
  const token = randomBytes(32).toString("base64url");
  db().prepare("INSERT INTO email_verification_tokens(token_hash,user_id,expires_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at").run(tokenHash(token), row.id, Date.now() + 24 * 60 * 60 * 1000);
  return { email: row.email, name: row.name, token };
}
export async function verifyEmail(input: unknown): Promise<void> {
  const body = v.object(input);
  const token = v.text(body.token, "Verification token", 43, 43);
  assert(/^[A-Za-z0-9_-]{43}$/.test(token), 400, "Invalid or expired verification link.");
  const password = passwordValue(body.password, 1);
  const row = db().prepare("SELECT u.* FROM users u JOIN email_verification_tokens t ON t.user_id=u.id WHERE t.token_hash=? AND t.expires_at>?").get(tokenHash(token), Date.now()) as UserRow | undefined;
  const [salt, expected] = row?.password_hash.split(":") || ["00000000000000000000000000000000", "00".repeat(64)];
  const actual = (await scrypt(password, salt, 64)) as Buffer;
  assert(row && timingSafeEqual(Buffer.from(expected, "hex"), actual), 400, "Invalid or expired verification link or incorrect password.");
  transaction(() => {
    const valid = db().prepare("DELETE FROM email_verification_tokens WHERE token_hash=? AND user_id=? AND expires_at>?").run(tokenHash(token), row.id, Date.now());
    assert(valid.changes === 1, 400, "Invalid or expired verification link.");
    db().prepare("UPDATE users SET email_verified_at=? WHERE id=?").run(new Date().toISOString(), row.id);
    db().prepare("DELETE FROM sessions WHERE user_id=?").run(row.id);
  });
}
export function createSession(userId: string): string {
  const token = randomBytes(32).toString("base64url"),
    now = Date.now();
  db().prepare("DELETE FROM sessions WHERE expires_at<=?").run(now);
  db()
    .prepare(
      "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)",
    )
    .run(tokenHash(token), userId, now + SESSION_MS);
  return token;
}
export function userForSession(token: string | undefined): User | null {
  if (!token || token.length > 100) return null;
  const row = db()
    .prepare(
      "SELECT u.* FROM users u JOIN sessions s ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.email_verified_at IS NOT NULL",
    )
    .get(tokenHash(token), Date.now()) as UserRow | undefined;
  return row ? publicUser(row) : null;
}
export function destroySession(token: string | undefined) {
  if (token)
    db()
      .prepare("DELETE FROM sessions WHERE token_hash=?")
      .run(tokenHash(token));
}
export function authorizePayer(emailInput: string): User {
  const email = v.email(emailInput);
  const row = db().prepare("SELECT * FROM users WHERE email=?").get(email) as
    UserRow | undefined;
  assert(
    row && row.role === "TEAM",
    404,
    "Create a team account with this email before authorizing it.",
  );
  db()
    .prepare(
      "INSERT INTO settings(key,value) VALUES('payer_user_id',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    )
    .run(row.id);
  return publicUser(row);
}
export function authorizeModerator(emailInput: string): User {
  const row = db().prepare("SELECT * FROM users WHERE email=? AND email_verified_at IS NOT NULL").get(v.email(emailInput)) as UserRow | undefined;
  assert(row, 404, "Create and verify the moderator account first.");
  db().prepare("INSERT INTO settings(key,value) VALUES('moderator_user_id',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(row.id);
  return publicUser(row);
}
export function sessionCookie(token: string, clear = false): string {
  const secure = process.env.APP_URL
    ? new URL(process.env.APP_URL).protocol === "https:"
    : process.env.NODE_ENV === "production";
  return `${COOKIE}=${clear ? "" : token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${clear ? 0 : SESSION_MS / 1000}${secure ? "; Secure" : ""}`;
}
