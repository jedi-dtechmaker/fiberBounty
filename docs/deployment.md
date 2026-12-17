# Run and deploy FiberBounty

Use Node.js 24 or later. The application uses libSQL: local SQLite for development and a hosted Turso database for Vercel. Screenshots are stored as private database blobs.

## Local development

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Visit `http://127.0.0.1:3001`. `APP_URL` must match the exact origin you use, including the port. Mutations from a different origin are rejected. If you use another hostname, set `APP_URL` to that origin and restart the app.

Register a team account to post tasks. Use a second browser profile or a private window for a tester account. All lists start empty. Reports and screenshots are visible only to their author and the team that owns the task.

Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM` in the server environment for registration and email verification. Port 587 requires STARTTLS; port 465 uses TLS. Restart after changes. Users must enter their emailed six-digit verification code and account password before signing in. Codes expire after 10 minutes; users can request another code from the sign-in page. Previously issued verification links no longer work. Existing accounts must verify their email as well. The local synthetic demo accounts use reserved `.invalid` addresses and are explicitly enabled by the operator without email verification; never use these accounts on a public deployment.

## Payout setup

Set `FIBER_RPC_URL` to a reachable, privately accessible **payer** node on CKB testnet. It must have a ready channel and sufficient outgoing liquidity to the tester's receiving node. Configure an optional gateway token with `FIBER_RPC_TOKEN`.

Explicitly bind the payer to one existing team account:

```sh
npm run fiber:authorize -- your-team@example.com
```

This command replaces any prior payer authorization. It must use the same database configuration as the app: `DATABASE_PATH` locally, or `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` for Turso. Run it only in a trusted operator environment. Registration alone never permits spending from the node. This first release supports one operator-managed payer; it does not provide separate funded wallets for every team.

A tester creates an invoice on their own testnet node for the exact reward and attaches it to an accepted report. For a local receiving node, the included helper is:

```sh
npm run fiber:invoice -- --amount 1 --description "FiberBounty reward"
```

`FIBER_RECEIVER_RPC_URL` is used only by that local helper, not as a shared receiving wallet for registered testers. Do not issue invoices to testers from a node you control while implying they control its funds.

The team presses the payment button explicitly. The app stores the attempted payment before submitting and checks the node's payment state. Review approval alone does not count as payment. An uncertain response must be reconciled rather than blindly retried.

## Vercel and Turso

1. Connect a Turso database to the Vercel project. Verify `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` are present in the environment for the deployment. The database URL takes precedence over `DATABASE_PATH`. Keep the token secret.
2. Set `APP_URL` to the exact public HTTPS origin, without a trailing slash. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM` for verification emails. Redeploy after changing environment variables. Since `APP_URL` is one fixed origin, set it appropriately for the environment being tested.
3. Set `FIBER_RPC_URL` to a securely reachable payer node if payouts are needed. `127.0.0.1` on Vercel refers to the Vercel runtime, not your computer. Do not expose an unprotected Fiber RPC endpoint. Set `FIBER_RPC_TOKEN` if your gateway requires it.
4. The app creates its tables on first use. Existing local SQLite accounts, tasks, reports, and evidence are not imported automatically. Back up and migrate them separately if needed.
5. To authorize a payer or moderator, run the corresponding operator command from a trusted machine with the same Turso URL and token in its environment. These commands modify the shared database.

## Other production hosts

Build and run behind an HTTPS reverse proxy:

```sh
npm ci
npm run build
npm start
```

Set `APP_URL` to the public HTTPS origin and restart. Secure cookies are enabled for HTTPS. If using a local SQLite database, keep it on a persistent volume and back it up using SQLite-aware tooling (including WAL state); use Turso for multiple or ephemeral instances. Protect server access: local operator authorization can control the payer's funds.

The supplied Dockerfile and Compose file are an optional deployment starting point. With Compose, `docker compose exec web npm run fiber:authorize -- your-team@example.com` uses the container's persistent database. Change the node URLs to addresses reachable from the container; its `127.0.0.1` is not the host's loopback. Keep Fiber RPC private. Do not expose it publicly to make browser payments work.

If your reverse proxy replaces untrusted `X-Forwarded-For` headers with the real client address, set `TRUST_PROXY=1` for per-client authentication rate limits. Otherwise the app uses a shared registration limit. Apply request size and traffic limits at the proxy as well.

## Current operational limits

- Password sign-in and email verification are implemented; password recovery is not.
- Appeals need an independently operated verified moderator account authorized with `npm run moderation:authorize -- moderator@example.com`; one moderator is supported and cannot review their own bounty or report. A valid appeal does not create an extra reward when all slots are filled.
- One team can spend from the operator's configured payer. Public onboarding of independently funded teams requires additional wallet/node integration.
- Rewards are native testnet CKB, not USD or production earnings. No escrow is implemented.
- Teams make final review decisions. Review periods are stated expectations; no automated arbitration or reward guarantee is implemented.
- Hosted deployment, domain, HTTPS termination, user support, and production moderation need operator setup.
- The source includes a Docker deployment configuration, but it must be tested on the intended host before deployment.
