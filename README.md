# FiberBounty

**Better software. Rewarded curiosity.**

FiberBounty lets software teams post focused testing tasks, review useful bug reports, and pay accepted contributions through Fiber Network. Independent testers get clear instructions, a stated reward, a private place to submit evidence, and a record of the team's review and payment.

This is a working **Nervos CKB testnet** application for the [Show Me the Use Case hackathon](https://talk.nervos.org/t/show-me-the-use-case-fiber-network-product-hackathon-announcement/11371). Runtime activity comes from users and real Fiber nodes. The landing-page illustration is labeled as an example. Demo records can be added explicitly for local testing; the application does not simulate settled payments.

## Why we're building it

Small software teams need fresh eyes on signup, checkout, and other important user journeys. Independent testers can find useful problems, but coordinating instructions, evidence, review, and small rewards across separate tools makes the process cumbersome.

FiberBounty brings that workflow together. Fiber lets a team send individual small rewards as reports are accepted. Whether teams will pay for this service, and whether testers will accept the wallet and liquidity setup, remain hypotheses to validate with users.

## What works

- A responsive landing page, public bounty discovery and search, and team/tester workspaces.
- Email-verified password accounts and persistent sessions. Teams publish scoped tasks with priorities, fixed rewards, reward limits, and review targets. Existing bounties default to medium priority when the database is upgraded.
- Testers submit reproduction steps, expected and actual behavior, their environment, and an optional screenshot.
- Reports and evidence are private to the submitting tester and the task owner.
- Teams accept or reject a report with feedback. Accepted reports consume reward slots atomically.
- Testers can appeal a rejection within seven days. An independently authorized moderator can review it; a valid appeal cannot create an extra reward if all slots are filled.
- A tester attaches a native test CKB Fiber invoice for the exact reward. An authorized team initiates a real payment.
- Payment attempts are persisted, repeated clicks do not submit the same attempt twice, and uncertain results can be checked against the payer node.
- Only a confirmed node payment success marks a reward paid. Approval alone does not.

There is **no escrow**. Teams pay after approval. Test CKB has no real monetary value. This release supports one operator-managed payer account; every team does not yet have an independently funded wallet.

## Run it locally

Use **Node.js 24+** and a persistent disk.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Open **http://127.0.0.1:3001**. If `.env.local` is already present, keep your existing settings rather than copying over it. `APP_URL` must exactly match the browser origin, including hostname and port. Restart the server after changing it.

1. Create a **Software team** account and publish a bounty.
2. Use a separate browser profile or private window to create an **Independent tester** account.
3. Submit a report, then review and accept it from the team account.
4. Authorize the team to use the configured payer node, attach the tester's invoice, and send the reward.

The app initializes an empty SQLite database at `data/fiberbounty.sqlite`. No account credentials or sample tasks are preinstalled.

For Vercel, connect a Turso database and configure the environment variables described in [deployment](docs/deployment.md). Existing local data is not copied automatically.

For local demonstrations, `npm run seed:demo` adds labeled fictional teams, testers, and bounties without changing existing records. Generated demo login credentials are saved to the ignored file `data/demo-credentials.txt`. The operator enables these synthetic accounts directly: their reserved `.invalid` emails are not verified. These bounties use a placeholder product URL and are not real testing requests or promises of payment. Do not seed a public deployment. The command refuses to run again if its demo accounts or credentials file already exist. To enable demo accounts created before email verification was added, run `npm run seed:enable-demo` locally.

## Connect real Fiber payments

The server uses FNN **v0.10.1**. The local configuration points to the existing testnet pair:

```dotenv
APP_URL=http://127.0.0.1:3001
DATABASE_PATH=data/fiberbounty.sqlite
FIBER_RPC_URL=http://127.0.0.1:9227
FIBER_RECEIVER_RPC_URL=http://127.0.0.1:8227
FIBER_MAX_FEE_CKB=0.01
```

`FIBER_RPC_URL` is the team's **payer**. `FIBER_RECEIVER_RPC_URL` is only a CLI convenience for a receiving node you operate; it is not a shared wallet for registered testers. Node URLs and optional gateway tokens stay on the server.

After registering your team, run:

```sh
npm run fiber:authorize -- your-team@example.com
```

This grants that account access to the configured payer and revokes any previous authorization. Registration alone cannot grant spending permission.

For a tester receiving into your local node, create an invoice for the exact bounty amount:

```sh
npm run fiber:invoice -- --amount 1 --description "FiberBounty accepted report"
```

Paste its `invoice` value into the accepted report from the tester account. The team can then select **Send 1 test CKB**. If the payment is pending, use **Check payment status**. A payment route with sufficient liquidity must exist.

The existing node keys and channel state remain in the sibling FiberSlip project. FiberBounty accesses those nodes through RPC. Starting this web app does not start the node services. See [Fiber setup and RPC details](docs/fiber.md).

## Email and JoyID

Registration and sign-in use email and password. Set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM` in `.env.local` or your server environment, then restart the app. Port 587 uses STARTTLS; port 465 uses TLS from connection. Keep the password private. Registration requires SMTP. Users enter their emailed six-digit verification code and account password before signing in. Codes expire after 10 minutes and can be requested again from the sign-in page. If email delivery fails after account creation, request a new code. Existing accounts also need to verify their email and any old sessions are invalidated. Previously issued verification links are no longer valid; request a code instead. Local synthetic demo accounts are explicitly enabled by the operator without email verification.

Signed-in users can connect a JoyID CKB testnet wallet from their workspace. The connection is held in the current browser tab and can be disconnected there. A team may choose to publish an address on its profile and remove it later. Published addresses are self-reported: ownership and funds are not verified, and rewards are not secured by them. The connection does not sign the user in or create a Fiber invoice: testers still need an invoice from a Fiber receiving node to receive a reward.

If a tester has no JoyID or Fiber wallet, an accepted report offers **Let the app create my invoice**. The backend creates a receiving invoice for the exact reward on the operator's configured receiver node (`FIBER_RECEIVER_RPC_URL`) and attaches it with the same validation as a pasted invoice. The tester can also record a CKB testnet forwarding address so the operator can forward the confirmed test CKB reward after payment. This is a demo/testnet fallback, not a shared wallet: the reward settles on the operator's receiving node, and payment still requires an explicitly authorized team.

To review appeals, an operator can authorize one existing verified account with `npm run moderation:authorize -- moderator@example.com`. The moderator cannot review their own bounty or report. If an appeal is valid and a reward slot remains, the report becomes accepted; if all slots are filled, the decision records that the report was valid without creating a new payout. This is a review process, not escrow.

## Stack and structure

Next.js App Router, React, TypeScript, custom CSS, Lucide icons, and libSQL (local SQLite or hosted Turso). Screenshots are private database blobs. The backend talks directly to Fiber over JSON-RPC.

```text
src/app/                  Landing page and application routes
src/app/api/[...path]/     HTTP API entry point
src/components/           Navigation, session state, and UI
src/lib/auth.ts           Passwords, sessions, payer authorization
src/lib/db.ts             Database schema and transactions
src/lib/service.ts        Tasks, reviews, invoices, payout state
src/lib/fiber.ts          Testnet adapter and exact amount handling
scripts/                  Operator tools and live verification
tests/                    Backend, adapter, and browser tests
docs/                     Setup, deployment, and verification
```

## Verify the build

```sh
npm run typecheck
npm test
npm run build
```

Browser tests start a local verification server, an isolated SQLite database, and a local TLS SMTP sink. They require OpenSSL, curl, and Playwright's Chromium:

```sh
npm run test:e2e
# Or use an existing Chromium:
PLAYWRIGHT_CHROMIUM_PATH=/usr/bin/chromium npm run test:e2e
```

The live payment verification creates already-verified fixture accounts in an isolated database and sends **one additional test CKB**. Email verification is exercised separately by the browser test. Start an isolated server in a separate terminal:

```sh
APP_URL=http://127.0.0.1:3101 DATABASE_PATH=data/verification/app.sqlite \
  node --env-file-if-exists=.env.local node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3101
```

Then run:

```sh
FIBER_LIVE_TEST=1 APP_URL=http://127.0.0.1:3101 \
  DATABASE_PATH=data/verification/app.sqlite npm run verify:live
```

See [verification results](docs/verification.md) and [deployment instructions](docs/deployment.md).

## What comes next

The central task → report → review → payout flow works on testnet. Before opening this to a broad audience, the next work is secured bounty funding, independently funded team wallets, easier tester onboarding, password recovery, and more robust moderation. We also need to test demand with software teams and measure the usefulness of paid reports.

This build does not claim real-dollar earnings, automatic arbitration, escrow protection, fiat conversion, or public production deployment.
