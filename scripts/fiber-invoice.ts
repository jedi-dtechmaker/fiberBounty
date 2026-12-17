import { parseArgs } from "node:util";
import { createReceivingInvoice, fromAtomic } from "../src/lib/fiber";

async function main() {
  const { values } = parseArgs({
    options: {
      amount: { type: "string" },
      description: {
        type: "string",
        default: "FiberBounty accepted report reward",
      },
      help: { type: "boolean", short: "h" },
    },
    strict: true,
  });
  if (values.help) {
    console.log(
      'Usage: npm run fiber:invoice -- --amount 1 --description "Report reward"',
    );
    console.log(
      "Creates a native test CKB invoice on FIBER_RECEIVER_RPC_URL; expires in one hour.",
    );
    return;
  }
  if (!values.amount)
    throw new Error("Specify --amount as the exact task reward in test CKB.");
  const result = await createReceivingInvoice(
    values.amount,
    values.description,
  );
  console.log(
    JSON.stringify(
      {
        invoice: result.invoice,
        paymentHash: result.paymentHash,
        amount: fromAtomic(result.amountAtomic),
        asset: "test CKB",
        expiresAt: new Date(result.expiresAt).toISOString(),
      },
      null,
      2,
    ),
  );
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : "Could not create a receiving invoice.",
  );
  process.exitCode = 1;
});
