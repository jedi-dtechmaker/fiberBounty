import { randomBytes } from "node:crypto";
import { closeSync, mkdirSync, openSync, writeSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { register } from "../src/lib/auth";
import { closeDb, db } from "../src/lib/db";
import { createTask } from "../src/lib/service";
import type { User } from "../src/lib/types";

const credentialsPath = resolve("data/demo-credentials.txt");
const teams = ["Northstar", "Pixel Harbor", "Orbit Labs"];
const testers = [
  "Ada", "Amara", "Chen", "David", "Farah", "Ife", "Jules", "Kai",
  "Lina", "Maya", "Noah", "Zara",
];
const ideas = [
  ["Check the sign-up journey", "Northstar Notes", "WEB", "2"],
  ["Explore keyboard navigation", "Northstar Notes", "WEB", "3"],
  ["Test search and empty results", "Northstar Notes", "WEB", "2.5"],
  ["Review the mobile menu", "Northstar Notes", "MOBILE", "2"],
  ["Try the checkout flow", "Pixel Cart", "WEB", "4"],
  ["Look for cart calculation issues", "Pixel Cart", "WEB", "3"],
  ["Test small-screen layouts", "Pixel Cart", "MOBILE", "2.5"],
  ["Review account settings", "Pixel Cart", "WEB", "2"],
  ["Explore the onboarding flow", "Orbit Planner", "MOBILE", "3"],
  ["Test date and time selection", "Orbit Planner", "WEB", "3"],
  ["Review error messages", "Orbit Planner", "DESKTOP", "2"],
  ["Test filtering and sorting", "Orbit Planner", "WEB", "2.5"],
] as const;

async function main() {
  const appUrl = new URL(process.env.APP_URL || "http://127.0.0.1:3001");
  if (!["127.0.0.1", "localhost"].includes(appUrl.hostname))
    throw new Error("Demo accounts can only be created for a local application.");
  if (process.env.TURSO_DATABASE_URL && !process.env.TURSO_DATABASE_URL.startsWith("file:"))
    throw new Error("Demo accounts require a local database.");
  const demoEmails = [
    ...teams.map((_, index) => `demo-team-${index + 1}@example.invalid`),
    ...testers.map((_, index) => `demo-tester-${index + 1}@example.invalid`),
  ];
  const findUser = db().prepare("SELECT id FROM users WHERE email=?");
  if ((await Promise.all(demoEmails.map((email) => findUser.get(email)))).some(Boolean))
    throw new Error("Demo accounts already exist; no changes were made.");

  mkdirSync(dirname(credentialsPath), { recursive: true, mode: 0o700 });
  const credentials = openSync(credentialsPath, "wx", 0o600);
  const teamUsers: User[] = [];
  try {
    writeSync(credentials, "Demo accounts for local testing only. Do not use on a public deployment.\n\n");
    for (const [index, name] of teams.entries()) {
      const email = demoEmails[index];
      const password = randomBytes(18).toString("base64url");
      const user = await register({ name: `[DEMO] ${name}`, email, password, role: "TEAM" });
      await db().prepare("UPDATE users SET email_verified_at='LOCAL_DEMO' WHERE id=?").run(user.id);
      writeSync(credentials, `${email} ${password}\n`);
      teamUsers.push(user);
    }
    for (const [index, name] of testers.entries()) {
      const email = demoEmails[teams.length + index];
      const password = randomBytes(18).toString("base64url");
      const user = await register({ name: `[DEMO] ${name}`, email, password, role: "TESTER" });
      await db().prepare("UPDATE users SET email_verified_at='LOCAL_DEMO' WHERE id=?").run(user.id);
      writeSync(credentials, `${email} ${password}\n`);
    }
    for (const [index, [title, productName, platform, reward]] of ideas.entries()) {
      await createTask(teamUsers[Math.floor(index / 4)], {
        title: `[DEMO] ${title}`,
        productName: `[DEMO] ${productName}`,
        productUrl: "https://example.com/",
        description: "Demo bounty for a fictional product. This is sample data for exploring FiberBounty, not a real testing request or a promise of payment.",
        instructions: "This is a fictional example. Explore the interface and practice writing a clear report with steps, expected behavior, and actual behavior.",
        scope: "Demo only: interface and workflow exploration.",
        platform,
        reward,
        maxAccepted: 3,
        reviewDays: 7,
      });
    }
    console.log(`Created ${teams.length} demo teams, ${testers.length} demo testers, and ${ideas.length} demo bounties.`);
    console.log(`Demo login credentials: ${credentialsPath}`);
  } finally {
    closeSync(credentials);
    closeDb();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Could not create demo data.");
  process.exitCode = 1;
});
