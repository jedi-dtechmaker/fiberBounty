# Bounty funding design

Status: design only. Bounties in the application are not funded or escrowed.

The intended flow keeps registration, bounty publication, and report submission available without a connected wallet. A team may separately fund a bounty using a CKB testnet wallet. A public wallet address is self-reported and is not evidence of ownership or available funds.

## Agreed review and refund rules

- Only accepted reports qualify for payment. A rejection does not trigger a payout.
- A tester may appeal a rejection within seven days to an independent moderator. An overturned rejection can qualify for payment if a reward slot remains; an upheld rejection does not.
- Unused locked funds may be returned to the poster after the bounty closes and its submitted reports, including any appeals, are resolved.
- One report can be rewarded per slot. If a moderator finds a report valid after every slot is filled, the application records the finding without creating an additional payout. This limits tester protection and must be explained before a report is submitted.
- The application supports appeals and one operator-authorized moderator, who cannot review their own bounty or report. The handling of moderator unavailability needs further work. Refunds and funding are not yet enforced by the application or a smart contract.

## Contract requirements

- Lock enough test CKB for the advertised reward slots, with any required cell capacity and transaction fees accounted for separately.
- Bind each deposit to its bounty, funding owner, asset, release authority, and refund rules. Confirm the exact live cell, lock script, amount, and confirmation state before presenting funding as secured.
- Prevent the same locked capacity from backing multiple bounties or reward slots. Reconcile spent or reorganized cells and handle concurrent release attempts safely.
- Specify who can approve releases and resolve disputes, when unspent funds can be refunded, and how unresolved reports are handled. Test rejection, timeout, partial payout, refund, and double-spend cases.
- Treat smart-contract release and application review as distinct states. No wallet balance, user-supplied address, or database flag alone proves a deposit is locked.

## Fiber payout boundary

CKB held in an on-chain cell is not automatically available as outgoing Fiber channel liquidity. The design must define and test how a Fiber payer receives funds or is reimbursed while preserving the escrow's rules. A payment preimage alone must not be accepted as independent proof by an on-chain contract: the invoice recipient already knows it. The system also needs a way to handle routing failure, pending payments, insufficient liquidity, and recovery without paying twice.

Fiber hold invoices can temporarily commit channel funds, but their invoice and TLC timeouts and their release authority need to be compatible with the bounty's review and dispute periods. They are not automatically equivalent to a CKB smart-contract escrow.

## Work before calling a bounty funded

Implement and test the contract and transaction construction, define release and dispute authority, verify deposits and chain state, integrate a safe Fiber settlement path, and perform an end-to-end testnet deposit, release, and refund. The current project has no contract toolchain or deployed escrow contract configured. Until these are complete, the interface must keep showing that funding is not secured.
