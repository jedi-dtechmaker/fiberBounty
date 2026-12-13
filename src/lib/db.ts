import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

let database: DatabaseSync | undefined;
let databasePath: string | undefined;
export function db(): DatabaseSync {
  const path = process.env.DATABASE_PATH || "data/fiberbounty.sqlite";
  if (database && databasePath === path) return database;
  if (database) database.close();
  if (path !== ":memory:")
    mkdirSync(dirname(resolve(path)), { recursive: true, mode: 0o700 });
  database = new DatabaseSync(path);
  databasePath = path;
  database.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('TEAM','TESTER')),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS email_verification_tokens (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL UNIQUE REFERENCES users(id), expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS public_wallets (
      user_id TEXT PRIMARY KEY REFERENCES users(id), address TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, reset_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS tasks (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id), title TEXT NOT NULL,
      product_name TEXT NOT NULL, product_url TEXT NOT NULL, description TEXT NOT NULL,
      instructions TEXT NOT NULL, scope TEXT NOT NULL, platform TEXT NOT NULL,
      reward_atomic TEXT NOT NULL, max_accepted INTEGER NOT NULL, review_days INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','CLOSED')), created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id), author_id TEXT NOT NULL REFERENCES users(id),
      title TEXT NOT NULL, steps TEXT NOT NULL, expected TEXT NOT NULL, actual TEXT NOT NULL,
      environment TEXT NOT NULL, evidence BLOB, evidence_type TEXT,
      status TEXT NOT NULL DEFAULT 'SUBMITTED' CHECK(status IN ('SUBMITTED','ACCEPTED','REJECTED')),
      feedback TEXT, created_at TEXT NOT NULL, reviewed_at TEXT,
      payment_status TEXT NOT NULL DEFAULT 'NONE' CHECK(payment_status IN ('NONE','READY','PENDING','PAID','FAILED')),
      invoice TEXT, payment_hash TEXT, invoice_expires_at INTEGER, payment_error TEXT, paid_at TEXT, fee_atomic TEXT
    );
    CREATE TABLE IF NOT EXISTS payment_attempts (
      payment_hash TEXT PRIMARY KEY, report_id TEXT NOT NULL REFERENCES reports(id), invoice TEXT NOT NULL,
      status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, send_started_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS report_appeals (
      report_id TEXT PRIMARY KEY REFERENCES reports(id), reason TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('PENDING','REJECTION_UPHELD','ACCEPTED','VALID_NO_SLOT')),
      submitted_at TEXT NOT NULL, resolved_at TEXT, resolution TEXT, moderator_id TEXT REFERENCES users(id)
    );
    CREATE INDEX IF NOT EXISTS tasks_owner ON tasks(owner_id);
    CREATE INDEX IF NOT EXISTS reports_task ON reports(task_id);
    CREATE INDEX IF NOT EXISTS reports_author ON reports(author_id);
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
  `);
  const userColumns = database.prepare("PRAGMA table_info(users)").all() as { name: string }[];
  if (!userColumns.some((column) => column.name === "email_verified_at"))
    database.exec("ALTER TABLE users ADD COLUMN email_verified_at TEXT");
  const attemptColumns = database
    .prepare("PRAGMA table_info(payment_attempts)")
    .all() as { name: string }[];
  if (!attemptColumns.some((column) => column.name === "send_started_at"))
    database.exec(
      "ALTER TABLE payment_attempts ADD COLUMN send_started_at INTEGER",
    );
  return database;
}
export function transaction<T>(fn: () => T): T {
  const database = db();
  database.exec("BEGIN IMMEDIATE");
  try {
    const value = fn();
    database.exec("COMMIT");
    return value;
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
}
export function closeDb() {
  database?.close();
  database = undefined;
  databasePath = undefined;
}
