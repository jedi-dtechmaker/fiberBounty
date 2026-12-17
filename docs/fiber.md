# Real Fiber testnet payments

FiberBounty uses the [FNN v0.10.1 JSON-RPC schema](https://github.com/nervosnetwork/fiber/blob/v0.10.1/crates/fiber-lib/src/rpc/README.md). The application pays native **test CKB** rewards. These are test assets; a test CKB reward is not a dollar quote. There is no escrow: accepting a report records a team's decision, and the team then explicitly sends its reward.

## Configure the payer and receiver

The backend uses one operator-configured payer node. A locally authorized team account may spend from it; creating a team account does not grant access to the node's funds. Run `npm run fiber:authorize -- your-team@example.com` after registering that team account.

In `.env.local`:

```dotenv
FIBER_RPC_URL=http://127.0.0.1:9227
FIBER_RECEIVER_RPC_URL=http://127.0.0.1:8227
FIBER_MAX_FEE_CKB=0.01
# Optional bearer tokens for your own private RPC gateway:
# FIBER_RPC_TOKEN=
# FIBER_RECEIVER_RPC_TOKEN=
```

`FIBER_RECEIVER_RPC_URL` is used only by the invoice creation CLI. A tester can instead create an invoice using their own receiving node and paste it into their accepted report. The app does not expose arbitrary node RPC endpoints to browsers. Keep both nodes' RPC interfaces on loopback or a private authenticated network. Do not put these variables in `NEXT_PUBLIC_` settings.

For wallet-assisted invoice creation, an accepted report offers **Generate with Fiber wallet**. This requests an invoice from the tester's [Fiber WebLN](https://github.com/HappySonnyDev/fiber-WebLn) browser extension and submits it for the same server-side validation as a pasted invoice. Fiber WebLN is an experimental third-party testnet project, not JoyID; its embedded wallet currently lacks complete backup and recovery. The tester needs a configured receiving node or wallet, a ready channel, and inbound liquidity. An available route is still required for payment. The manual invoice option remains available.

When a tester has no JoyID or Fiber wallet, an accepted report also offers **Let the app create my invoice**. The backend creates a receiving invoice for the exact reward on the operator's configured receiver (`FIBER_RECEIVER_RPC_URL`) and attaches it with the same validation as a pasted invoice. The reward therefore settles on the operator-managed receiving node rather than the tester's own wallet. The tester can record a CKB testnet forwarding address (for example a `ckt1…` address) so the operator can hand the confirmed test CKB reward over after payment. This is a testnet convenience for demos; it is not a shared wallet and must not be presented as one. Allowing a tester to create an invoice on the receiver node does not let them spend funds—payment still requires an explicitly authorized team.

The existing local FiberSlip pair can be used without migrating or regenerating its node state: its `payer` listens at port `9227`, and its `merchant` at `8227` becomes the receiving tester for a local integration run. The services remain named `fiberslip-fnn@payer` and `fiberslip-fnn@merchant`. Starting FiberBounty's web server does not start those services. Check them with:

```sh
systemctl --user status fiberslip-fnn@payer fiberslip-fnn@merchant
```

Their keys, channel databases and service paths still belong to the original checkout. Keep that checkout and its `.local/fiber` state in place. Do not copy private keys into this application or recreate an existing channel just to change projects.

## Complete a reward

1. Create a team account, authorize it locally to use the payer, and publish a testing task with a fixed test CKB reward.
2. Create a tester account, submit a useful functional bug report, and have the task owner accept it.
3. Generate a receiving invoice for the exact reward. For a one-test-CKB task:

   ```sh
   npm run fiber:invoice -- --amount 1 --description "FiberBounty accepted report reward"
   ```

4. As the tester, paste the returned `invoice` into the accepted report. The backend parses it using the payer's `parse_invoice` RPC and checks the payment hash, exact amount, native asset, testnet currency, and expiry.
5. As the authorized task owner, click the report's payment action. The backend records the attempt before calling `send_payment`. It includes the approved amount, invoice payment hash, 60-second node payment timeout, and a maximum fee budget of 0.01 test CKB by default.
6. Refresh the report's payment status. Only `get_payment`/`send_payment` state `Success` marks it paid. `Created` and `Inflight` remain pending; a network error does not prove failure.

The CLI prints the invoice, public payment hash, amount, and expiry. It never prints a node token, wallet key, or payment preimage. Invoices it creates expire after one hour. Invoice timestamps use milliseconds, while the RPC `expiry_time` attribute uses hexadecimal seconds. That serialization is pinned to [FNN's duration implementation](https://github.com/nervosnetwork/fiber/blob/v0.10.1/crates/fiber-types/src/serde_utils.rs) and [invoice types](https://github.com/nervosnetwork/fiber/blob/v0.10.1/crates/fiber-types/src/invoice.rs).

## When payment is pending or fails

A healthy RPC connection confirms that the node is reachable on CKB testnet. It does not prove that a route has sufficient outgoing liquidity. The payer must have a ready channel or route to the invoice's payee, sufficient outgoing balance for the reward and fee, and a reachable receiving node. The local pair already has an established channel; inspect its actual state before testing if either service has been stopped.

Before sending, the adapter checks that the payer has no existing payment session for the invoice hash. A previously paid or attempted invoice cannot be adopted as a new reward. It accepts only FNN v0.10.1's exact missing-session error, including the requested hash, as proof that a first submission may proceed. The backend records a submission boundary immediately before the payout RPC; reconciliation cannot adopt a payment while preflight is still running.

The application never automatically sends another payment after an ambiguous request. A timeout could occur after a node accepted the payment. Use **Check payment status** with the original hash to reconcile. A missing `get_payment` result or unavailable node after submission leaves the attempt pending. If the original payment is definitively `Failed`, a tester may supply a new invoice. Known preflight failures return the report to its ready state because no payout RPC was called. A process crash or an unknown outcome at the submission boundary can require operator investigation; there is deliberately no blind retry button.

Rewards and fees use integer shannons (100,000,000 per test CKB) on the server. Eight decimal places are supported, with no floating point rounding. The adapter rejects mainnet nodes and invoices, UDT invoices, amountless invoices, expired invoices, mismatched hashes, and rewards differing even by one shannon. The configured maximum fee is additional to the reward; it is not subtracted from the tester's reward.

## Hosting

Deploy the web server where it has private connectivity to the payer RPC. A hosted server's `127.0.0.1` refers to that server, not your laptop. Keep persistent application storage and node state on durable disks. This release uses a single explicitly authorized team with one payer node; independent teams connecting their own nodes and easier tester wallet onboarding are later work. Do not present it as a public multi-tenant custody service.

The invoice CLI is a setup convenience, not a public invoice-generation API. A real tester needs control of the receiving node or wallet that creates their invoice, plus a route with inbound liquidity. A public liquidity service is not assumed.

## Adapter tests

`npm test` includes exact amount conversion, network and asset rejection, expiry handling, payout hash/amount binding, terminal payment states, fee limits and safe error handling. RPC responses are mocked only inside unit tests. Application runtime always uses the configured FNN node. A live end-to-end payment must be verified separately through the actual task → report → approval → invoice → payout workflow.
