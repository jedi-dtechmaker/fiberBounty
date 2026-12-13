import { db, closeDb } from "../src/lib/db";

const url = new URL(process.env.APP_URL || "http://127.0.0.1:3001");
if (!["127.0.0.1", "localhost"].includes(url.hostname))
  throw new Error("Demo accounts can only be enabled for a local application.");
const result = db().prepare(`UPDATE users SET email_verified_at='LOCAL_DEMO'
  WHERE email_verified_at IS NULL AND name LIKE '[DEMO] %'
  AND (email GLOB 'demo-team-[1-3]@example.invalid' OR email GLOB 'demo-tester-[1-9]@example.invalid' OR email GLOB 'demo-tester-1[0-2]@example.invalid')`).run();
console.log(`Enabled ${result.changes} local demo accounts. Their email addresses are fictional and have not been verified.`);
closeDb();
