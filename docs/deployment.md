# Run and deploy FiberBounty

Use Node.js 24 or later. This release uses SQLite, including private screenshot evidence in the database, and needs a persistent disk. Run one application instance. It is not configured for ephemeral serverless storage or horizontal scaling.

## Local development

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Visit `http://127.0.0.1:3001`. `APP_URL` must match the exact origin you use, including the port. Mutations from a different origin are rejected. If you use another hostname, set `APP_URL` to that origin and restart the app.

Register a team account to post tasks. Use a second browser profile or a private window for a tester account. All lists start empty. Reports and screenshots are visible only to their author and the team that owns the task.

Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM` in the server environment for registration and email verification. Port 587 requires STARTTLS; port 465 uses TLS. Restart after changes. Users must open their verification link and enter their account password before signing in. Links expire after 24 hours; users can request another link from the sign-in page. Existing accounts must verify their email as well. The local synthetic demo accounts use reserved `.invalid` addresses and are explicitly enabled by the operator without email verification; never use these accounts on a public deployment.

## Payout setup

Set `FIBER_RPC_URL` to a reachable, privately accessible **payer** node on CKB testnet. It must have a ready channel and sufficient outgoing liquidity to the tester's receiving node. Configure an optional gateway token with `FIBER_RPC_TOKEN`.

Explicitly bind the payer to one existing team account:

```sh
npm run fiber:authorize -- your-team@example.com
```

This command replaces any prior payer authorization. It uses the same `DATABASE_PATH` as the app and must run on the server. Registration alone never permits spending from the node. This first release supports one operator-managed payer; it does not provide separate funded wallets for every team.

A tester creates an invoice on their own testnet node for the exact reward and attaches it to an accepted report. For a local receiving node, the included helper is:

```sh
npm run fiber:invoice -- --amount 1 --description "FiberBounty reward"
```

`FIBER_RECEIVER_RPC_URL` is used only by that local helper, not as a shared receiving wallet for registered testers. Do not issue invoices to testers from a node you control while implying they control its funds.

The team presses the payment button explicitly. The app stores the attempted payment before submitting and checks the node's payment state. Review approval alone does not count as payment. An uncertain response must be reconciled rather than blindly retried.

## Production host

Build and run behind an HTTPS reverse proxy:

```sh
npm ci
npm run build
npm start
```

Set `APP_URL` to the public HTTPS origin and restart. Secure cookies are enabled for HTTPS. Keep the server's SQLite database on a persistent volume and back it up using SQLite-aware tooling (including WAL state). Protect server access: local operator authorization can control the payer's funds.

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
