import { createClient, type Client, type Transaction, type InValue } from "@libsql/client";
import { AsyncLocalStorage } from "node:async_hooks";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

let client: Client | undefined;
let clientKey: string | undefined;
let initialized: Promise<void> | undefined;
const transactionContext = new AsyncLocalStorage<Transaction>();

const schema = `
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('TEAM','TESTER')),
      created_at TEXT NOT NULL, email_verified_at TEXT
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
      priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK(priority IN ('LOW','MEDIUM','HIGH')),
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
      invoice TEXT, payment_hash TEXT, invoice_expires_at INTEGER, payment_error TEXT, paid_at TEXT, fee_atomic TEXT,
      payout_address TEXT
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
    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), message TEXT NOT NULL,
      href TEXT NOT NULL, created_at TEXT NOT NULL, read_at TEXT
    );
    CREATE INDEX IF NOT EXISTS notifications_user ON notifications(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS tasks_owner ON tasks(owner_id);
    CREATE INDEX IF NOT EXISTS reports_task ON reports(task_id);
    CREATE INDEX IF NOT EXISTS reports_author ON reports(author_id);
    CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
`;

function getClient(): Client {
  const url = process.env.TURSO_DATABASE_URL;
  const token = process.env.TURSO_AUTH_TOKEN;
  if (url && !token && !url.startsWith("file:")) throw new Error("TURSO_AUTH_TOKEN is required for the Turso database");
  if (process.env.VERCEL && (!url || url.startsWith("file:"))) {
    throw new Error("TURSO_DATABASE_URL and TURSO_AUTH_TOKEN must be configured with a remote database on Vercel");
  }
  const path = process.env.DATABASE_PATH || "data/fiberbounty.sqlite";
  const effectiveUrl = url || (path === ":memory:" ? "file::memory:" : `file:${resolve(path)}`);
  const key = `${effectiveUrl}\0${token || ""}`;
  if (client && clientKey === key) return client;
  if (client) client.close();
  if (!url && path !== ":memory:") mkdirSync(dirname(resolve(path)), { recursive: true, mode: 0o700 });
  client = createClient({ url: effectiveUrl, authToken: token });
  clientKey = key;
  initialized = undefined;
  return client;
}

async function ready(): Promise<Client> {
  const current = getClient();
  if (!initialized) initialized = (async () => {
    await current.executeMultiple(schema);
    // Existing local databases may predate these columns. New databases include them above.
    for (const [table, column, definition] of [
      ["users", "email_verified_at", "TEXT"],
      ["payment_attempts", "send_started_at", "INTEGER"],
      ["reports", "payout_address", "TEXT"],
      ["tasks", "priority", "TEXT NOT NULL DEFAULT 'MEDIUM' CHECK(priority IN ('LOW','MEDIUM','HIGH'))"],
    ]) {
      const result = await current.execute(`PRAGMA table_info(${table})`);
      if (!result.rows.some((row) => row.name === column)) {
        try { await current.execute(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`); }
        catch (error) {
          // Another server instance may have added the same column concurrently.
          const refreshed = await current.execute(`PRAGMA table_info(${table})`);
          if (!refreshed.rows.some((row) => row.name === column)) throw error;
        }
      }
    }
  })().catch((error) => { initialized = undefined; throw error; });
  await initialized;
  return current;
}

export function db() {
  return {
    prepare(sql: string) {
      async function execute(args: InValue[]) {
        const current = await ready();
        return (transactionContext.getStore() || current).execute({ sql, args });
      }
      return {
        async get(...args: InValue[]) { return (await execute(args)).rows[0]; },
        async all(...args: InValue[]) { return (await execute(args)).rows; },
        async run(...args: InValue[]) { const result = await execute(args); return { changes: result.rowsAffected, lastInsertRowid: result.lastInsertRowid }; },
      };
    },
  };
}

export async function transaction<T>(fn: () => Promise<T>): Promise<T> {
  if (transactionContext.getStore()) throw new Error("Nested transactions are not supported");
  const current = await ready();
  const tx = await current.transaction("write");
  try {
    const result = await transactionContext.run(tx, fn);
    await tx.commit();
    return result;
  } catch (error) {
    await tx.rollback();
    throw error;
  } finally {
    tx.close();
  }
}

export function closeDb() {
  client?.close();
  client = undefined;
  clientKey = undefined;
  initialized = undefined;
}
