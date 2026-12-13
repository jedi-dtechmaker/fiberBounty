import { authorizePayer } from "../src/lib/auth";
import { closeDb } from "../src/lib/db";
async function main() {
const email = process.argv[2];
if (!email || process.argv.length !== 3) {
  console.error("Usage: npm run fiber:authorize -- team@example.com");
  process.exitCode = 1;
} else {
  try {
    const user = await authorizePayer(email);
    console.log(
      `Authorized ${user.name} (${user.email}) to use the configured Fiber payer node.`,
    );
    console.log("Any previously authorized team has been revoked.");
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "Could not authorize the payer.",
    );
    process.exitCode = 1;
  } finally {
    closeDb();
  }
}

}
void main();
