/** Server-side adapter for FNN v0.10.1. Native CKB testnet only. */
const TESTNET_CHAIN =
  "0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606";
const ATOMIC_UNIT = 100_000_000n;
const U128_MAX = (1n << 128n) - 1n;
const RPC_TIMEOUT_MS = 12_000;
const MAX_RESPONSE_BYTES = 512 * 1024;
type NodeRole = "payer" | "receiver";
type JsonRecord = Record<string, unknown>;

export type ParsedInvoice = {
  invoice: string;
  paymentHash: string;
  amountAtomic: string;
  /** UNIX milliseconds, matching Date.now(). */
  expiresAt: number;
  payee?: string;
};
export type FiberPayment = {
  paymentHash: string;
  status: "PENDING" | "PAID" | "FAILED";
  feeAtomic: string;
  error?: string;
};

/** A preflight failure is safe to reopen for a new user-triggered payout attempt. */
export class FiberError extends Error {
  constructor(
    message: string,
    public readonly safeBeforeSubmission = false,
  ) {
    super(message);
    this.name = "FiberError";
  }
}

class PaymentNotFoundError extends FiberError {
  constructor() {
    super(
      "This payment is not yet recorded by the Fiber payer node. Check its status again.",
    );
    this.name = "PaymentNotFoundError";
  }
}

function record(value: unknown): JsonRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Fiber returned an invalid response.");
  }
  return value as JsonRecord;
}

function integer(value: unknown, label: string, max = U128_MAX): bigint {
  if (
    typeof value !== "string" ||
    value.length > 80 ||
    !/^(?:0x[0-9a-fA-F]+|[0-9]+)$/.test(value)
  ) {
    throw new Error(`Invalid ${label}.`);
  }
  const result = BigInt(value);
  if (result > max) throw new Error(`Invalid ${label}.`);
  return result;
}

function hash(value: unknown): string {
  if (typeof value !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error("Invalid Fiber payment hash.");
  }
  return value.toLowerCase();
}

/** Exact decimal conversion; never converts a reward through a floating point number. */
export function toAtomic(decimal: string): string {
  if (
    typeof decimal !== "string" ||
    decimal.length > 50 ||
    !/^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,8})?$/.test(decimal)
  ) {
    throw new Error("Use a test CKB amount with at most 8 decimal places.");
  }
  const [whole, fraction = ""] = decimal.split(".");
  const amount = BigInt(whole) * ATOMIC_UNIT + BigInt(fraction.padEnd(8, "0"));
  if (amount > U128_MAX) throw new Error("Test CKB amount is too large.");
  return amount.toString();
}

export function fromAtomic(atomic: string): string {
  const amount = integer(atomic, "atomic amount");
  const fraction = (amount % ATOMIC_UNIT)
    .toString()
    .padStart(8, "0")
    .replace(/0+$/, "");
  return `${amount / ATOMIC_UNIT}${fraction ? `.${fraction}` : ""}`;
}

function config(role: NodeRole) {
  const raw =
    process.env[role === "payer" ? "FIBER_RPC_URL" : "FIBER_RECEIVER_RPC_URL"];
  if (!raw)
    throw new Error(
      role === "payer"
        ? "The team's Fiber payer node is not configured."
        : "The receiving Fiber node is not configured.",
    );
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("Invalid Fiber RPC configuration.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw new Error("Invalid Fiber RPC configuration.");
  }
  const token =
    process.env[
      role === "payer" ? "FIBER_RPC_TOKEN" : "FIBER_RECEIVER_RPC_TOKEN"
    ];
  return { url, token };
}

/** Bounded body reads also protect against an accidentally misconfigured RPC endpoint. */
async function readJson(response: Response): Promise<unknown> {
  if (!response.body) throw new Error("Fiber returned an empty response.");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES)
        throw new Error("Fiber response was too large.");
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    await reader.cancel().catch(() => undefined);
    throw new Error("Fiber returned an invalid response.");
  } finally {
    reader.releaseLock();
  }
}

async function rpc(
  method: string,
  params?: JsonRecord,
  role: NodeRole = "payer",
): Promise<JsonRecord> {
  const { url, token } = config(role);
  const id = crypto.randomUUID();
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (token) headers.authorization = `Bearer ${token}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id,
        method,
        params: params ? [params] : [],
      }),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
      cache: "no-store",
      redirect: "error",
    });
  } catch {
    // Never expose a configured URL, credential, or raw network exception to a user.
    throw new Error(
      "Fiber node is unavailable. Check its connection and configuration.",
    );
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error(
      "Fiber node rejected the request. Check its connection and configuration.",
    );
  }
  const body = record(await readJson(response));
  if (body.jsonrpc !== "2.0" || body.id !== id) {
    throw new Error(
      `Fiber ${method} could not be confirmed. Check the node and try checking its status again.`,
    );
  }
  if (body.error) {
    const error = record(body.error);
    // Match only FNN v0.10.1's exact missing-session error, including the queried hash.
    // Other RPC/transport errors must never be treated as evidence of absence.
    if (
      method === "get_payment" &&
      error.code === -32000 &&
      error.message ===
        `InvalidParameter: Payment session not found: Hash256(${params?.payment_hash})`
    ) {
      throw new PaymentNotFoundError();
    }
    throw new Error(
      `Fiber ${method} could not be confirmed. Check the node and try checking its status again.`,
    );
  }
  if (body.result === undefined) {
    // In particular, a missing get_payment result does not prove payment failure.
    throw new Error(
      `Fiber ${method} could not be confirmed. Check the node and try checking its status again.`,
    );
  }
  return record(body.result);
}

async function assertTestnet(role: NodeRole = "payer") {
  const info = await rpc("node_info", undefined, role);
  if (info.chain_hash !== TESTNET_CHAIN)
    throw new Error("FiberBounty requires a CKB testnet Fiber node.");
  if (
    typeof info.pubkey !== "string" ||
    !/^(?:0x)?0[23][0-9a-fA-F]{64}$/.test(info.pubkey)
  ) {
    throw new Error("Fiber node returned an invalid identity.");
  }
  return { nodeId: info.pubkey };
}

export async function fiberHealth(): Promise<{
  configured: boolean;
  connected: boolean;
  nodeId?: string;
  error?: string;
}> {
  if (!process.env.FIBER_RPC_URL) {
    return {
      configured: false,
      connected: false,
      error: "The team's Fiber payer node is not configured.",
    };
  }
  try {
    const { nodeId } = await assertTestnet();
    return { configured: true, connected: true, nodeId };
  } catch (error) {
    return {
      configured: true,
      connected: false,
      error:
        error instanceof Error ? error.message : "Fiber node is unavailable.",
    };
  }
}

function encodedInvoice(invoice: unknown): asserts invoice is string {
  if (
    typeof invoice !== "string" ||
    invoice.length < 10 ||
    invoice.length > 16_384 ||
    !/^fibt[a-z0-9]+$/.test(invoice)
  ) {
    throw new Error(
      "Enter an encoded Fiber testnet invoice beginning with fibt.",
    );
  }
}

function normalizeInvoice(value: unknown, encoded: string): ParsedInvoice {
  const invoice = record(value);
  if (invoice.currency !== "Fibt")
    throw new Error("Only Fiber testnet invoices are supported.");
  const amount = integer(invoice.amount, "invoice amount");
  if (amount === 0n) throw new Error("Invoice must specify a positive amount.");
  const data = record(invoice.data);
  const paymentHash = hash(data.payment_hash);
  const timestamp = integer(
    data.timestamp,
    "invoice timestamp",
    BigInt(Number.MAX_SAFE_INTEGER),
  );
  if (timestamp > BigInt(Date.now() + 300_000))
    throw new Error("Invoice timestamp is in the future.");
  if (!Array.isArray(data.attrs))
    throw new Error("Invalid Fiber invoice attributes.");
  const attrs = data.attrs.map(record);
  if (attrs.some((attr) => "udt_script" in attr)) {
    throw new Error(
      "Only native test CKB is supported; token invoices cannot be used.",
    );
  }
  const expiries = attrs.filter((attr) => "expiry_time" in attr);
  if (expiries.length !== 1)
    throw new Error("Invoice must include one explicit expiry time.");
  // FNN v0.10.1 duration_hex serializes expiry_time as hexadecimal seconds.
  const expirySeconds = integer(
    expiries[0].expiry_time,
    "invoice expiry",
    (1n << 64n) - 1n,
  );
  const expiryMs = timestamp + expirySeconds * 1000n;
  if (expiryMs > BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error("Invalid invoice expiry.");
  const expiresAt = Number(expiryMs);
  if (expiresAt <= Date.now())
    throw new Error(
      "This invoice has expired. Create a new receiving invoice.",
    );
  const payees = attrs.filter((attr) => "payee_public_key" in attr);
  if (payees.length > 1) throw new Error("Invalid invoice payee.");
  const payee = payees[0]?.payee_public_key;
  if (
    payee !== undefined &&
    (typeof payee !== "string" || !/^(?:0x)?0[23][0-9a-fA-F]{64}$/.test(payee))
  ) {
    throw new Error("Invalid invoice payee.");
  }
  return {
    invoice: encoded,
    paymentHash,
    amountAtomic: amount.toString(),
    expiresAt,
    ...(typeof payee === "string" ? { payee } : {}),
  };
}

export async function parseInvoice(invoice: string): Promise<ParsedInvoice> {
  encodedInvoice(invoice);
  await assertTestnet();
  const result = await rpc("parse_invoice", { invoice });
  return normalizeInvoice(result.invoice, invoice);
}

function normalizePayment(
  result: JsonRecord,
  expectedHash: string,
): FiberPayment {
  const paymentHash = hash(result.payment_hash);
  if (paymentHash !== hash(expectedHash))
    throw new Error(
      "Fiber returned a different payment hash. Check the original payment status.",
    );
  const statuses: Record<string, FiberPayment["status"]> = {
    Created: "PENDING",
    Inflight: "PENDING",
    Success: "PAID",
    Failed: "FAILED",
  };
  if (
    typeof result.status !== "string" ||
    !Object.hasOwn(statuses, result.status)
  ) {
    throw new Error(
      "Fiber returned an unknown payment state. Check its status again.",
    );
  }
  const status = statuses[result.status];
  const feeAtomic = integer(result.fee, "payment fee").toString();
  return {
    paymentHash,
    status,
    feeAtomic,
    ...(status === "FAILED"
      ? {
          error:
            "Fiber payment failed. Check channel liquidity and the receiving node before providing a new invoice.",
        }
      : {}),
  };
}

export async function sendPayment(
  invoice: string,
  expectedHash: string,
  expectedAmountAtomic: string,
  beforeSubmit?: () => void | Promise<void>,
): Promise<FiberPayment> {
  let params: JsonRecord;
  let expectedPaymentHash: string;
  try {
    expectedPaymentHash = hash(expectedHash);
    const expectedAmount = integer(
      expectedAmountAtomic,
      "expected payment amount",
    );
    if (expectedAmount === 0n)
      throw new Error("Payment amount must be positive.");
    // Reparse immediately before sending; the caller supplies the immutable task reward.
    const parsed = await parseInvoice(invoice);
    if (parsed.paymentHash !== expectedPaymentHash)
      throw new Error(
        "Invoice payment hash does not match the approved report.",
      );
    if (BigInt(parsed.amountAtomic) !== expectedAmount)
      throw new Error("Invoice amount does not match the approved reward.");
    const maxFee = BigInt(toAtomic(process.env.FIBER_MAX_FEE_CKB || "0.01"));
    try {
      await rpc("get_payment", { payment_hash: expectedPaymentHash });
      throw new Error(
        "This invoice already has a payment attempt on the payer node. Provide a new receiving invoice.",
      );
    } catch (error) {
      if (!(error instanceof PaymentNotFoundError)) throw error;
    }
    params = {
      invoice,
      payment_hash: expectedPaymentHash,
      amount: `0x${expectedAmount.toString(16)}`,
      max_fee_amount: `0x${maxFee.toString(16)}`,
      timeout: "0x3c",
    };
    // The caller persists this boundary before get_payment may reconcile the attempt.
    try {
      await beforeSubmit?.();
    } catch {
      throw new Error(
        "Payment could not be prepared. No payout was submitted.",
      );
    }
  } catch (error) {
    throw new FiberError(
      error instanceof Error ? error.message : "Payment could not be prepared.",
      true,
    );
  }
  try {
    const result = await rpc("send_payment", params);
    return normalizePayment(result, expectedPaymentHash);
  } catch (error) {
    // Once send_payment has been attempted, even a rejected/garbled response is ambiguous.
    throw new FiberError(
      error instanceof Error
        ? error.message
        : "Check the original payment status before retrying.",
      false,
    );
  }
}

export async function getPayment(paymentHash: string): Promise<FiberPayment> {
  const expectedHash = hash(paymentHash);
  await assertTestnet();
  return normalizePayment(
    await rpc("get_payment", { payment_hash: expectedHash }),
    expectedHash,
  );
}

/** CLI-only convenience: create an invoice on the separately configured tester node. */
export async function createReceivingInvoice(
  amount: string,
  description: string,
): Promise<ParsedInvoice> {
  const atomic = BigInt(toAtomic(amount));
  if (atomic === 0n) throw new Error("Invoice amount must be positive.");
  if (
    typeof description !== "string" ||
    Buffer.byteLength(description, "utf8") > 512
  )
    throw new Error("Invoice description must be at most 512 bytes.");
  await assertTestnet("receiver");
  const result = await rpc(
    "new_invoice",
    {
      amount: `0x${atomic.toString(16)}`,
      currency: "Fibt",
      expiry: "0xe10",
      description,
    },
    "receiver",
  );
  encodedInvoice(result.invoice_address);
  const parsed = normalizeInvoice(result.invoice, result.invoice_address);
  if (parsed.amountAtomic !== atomic.toString())
    throw new Error("Receiving invoice amount did not match the request.");
  return parsed;
}
