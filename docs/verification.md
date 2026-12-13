# Verification

## 13 December 2026 rerun

An isolated local application database and the configured CKB testnet Fiber nodes completed a new 1 test CKB payout on 13 December 2026. The payer reported success and the receiving node reported the invoice paid. The payment hash was `0xb6ad4224d28271d8fb323caf3493bb39f7ecbf23733737c09663e602bf85d0c5`. The run also checked report privacy and that approval alone does not mark a payment as paid. This off-chain payment hash is not a CKB explorer transaction hash.

TypeScript checking, the backend and Fiber adapter tests, and both Chromium workflow tests passed. The browser workflow created a bounty and submitted a report without connecting a wallet. This does not verify escrow or proof of funds: neither is implemented.

The application was exercised locally on 28 November 2026 with actual FNN v0.10.1 nodes on CKB testnet. Verification records used a separate SQLite database; the normal application starts empty.

## Real payout

The live verification created team and tester accounts, posted a task with a 1 test CKB reward, submitted a report, accepted it, created a receiving invoice, attached it as the tester, and submitted the payment as the explicitly authorized task owner.

- Payment hash: `0xfaf57907d94680498ae7b22107296b75c64476c49b17ce9913c8ce180e666cb5`
- Payer: confirmed `Success`, mapped to application `PAID`.
- Receiver: confirmed `Paid` through `get_invoice`.
- Unrelated account: denied access to the private report.
- Approval: did not mark the report paid before payment.

The machine-readable evidence is in ignored `data/verification/live-payment.json`. Fiber payments are off-chain; this payment hash is not a CKB explorer transaction hash.

## Automated checks

Passed on this build: 14 backend tests, 42 Fiber adapter checks (including subtests), 2 Chromium browser workflows, TypeScript checking, and the optimized Next.js production build.

Backend tests cover authentication, explicit payer authorization, private reports and screenshots, accepted-report limits, invoice amount and expiry, invoice reuse, concurrent payment requests, ambiguous responses, historical payments, origin checks, and request limits.

Adapter tests cover atomic precision, correct testnet chain, native-asset invoices, expiry, exact approved amounts, routing fee limits, prior payment sessions, failures before and after submission, and authoritative payment statuses. Mock node responses are confined to tests.

Browser tests use Chromium to check the landing page and mobile navigation, team and tester registration, task creation, screenshot report submission, private evidence, review, invoice validation, and full reward-slot behavior.

## Boundaries

This verifies the local testnet setup. Public hosting, Docker deployment, external tester wallets, and independent team funding have not been verified. Those need separate configuration and testing.

If the process crashes while reserving a payment before its submission marker is persisted, the app conservatively keeps it pending. Operator recovery must establish that no payment was submitted before releasing the reservation. Do not clear a pending record or issue a new payment merely because the browser timed out.
