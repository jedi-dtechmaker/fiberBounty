import { authorizeModerator } from "../src/lib/auth";
import { closeDb } from "../src/lib/db";

async function main() {
const email = process.argv[2];
if (!email || process.argv.length !== 3) {
  console.error("Usage: npm run moderation:authorize -- moderator@example.com");
  process.exitCode = 1;
} else {
  try {
    const user = await authorizeModerator(email);
    console.log(`Authorized ${user.name} (${user.email}) as moderator; any previous moderator was replaced.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Could not authorize moderator.");
    process.exitCode = 1;
  } finally {
    closeDb();
  }
}

}
void main();
