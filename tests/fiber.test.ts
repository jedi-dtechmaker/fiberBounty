import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import {
  createReceivingInvoice,
  FiberError,
  fiberHealth,
  fromAtomic,
  getPayment,
  parseInvoice,
  sendPayment,
  toAtomic,
} from "../src/lib/fiber";

const CHAIN =
  "0x10639e0895502b5688a6be8cf69460d76541bfa4821629d86d62ba0aae3f9606";
const HASH = `0x${"ab".repeat(32)}`;
const NODE = `02${"cd".repeat(32)}`;
const INVOICE = "fibt1000000001testinvoice";
const initialEnv = { ...process.env };

type RpcCall = {
  jsonrpc: string;
  id: string;
  method: string;
  params: Record<string, unknown>[];
};
function rawInvoice(overrides: Record<string, unknown> = {}) {
  return {
    currency: "Fibt",
    amount: "0x5f5e100",
    data: {
      payment_hash: HASH,
      timestamp: `0x${Date.now().toString(16)}`,
      attrs: [{ expiry_time: "0xe10" }, { payee_public_key: NODE }],
    },
    ...overrides,
  };
}

function mockRpc(respond: (call: RpcCall) => unknown = () => undefined) {
  const calls: RpcCall[] = [];
  mock.method(globalThis, "fetch", async (_url: unknown, init: RequestInit) => {
    const call = JSON.parse(String(init.body)) as RpcCall;
    calls.push(call);
    assert.equal(init.redirect, "error");
    assert.ok(init.signal);
    const custom = respond(call);
    const result =
      custom === undefined
        ? call.method === "node_info"
          ? { chain_hash: CHAIN, pubkey: NODE }
          : call.method === "parse_invoice"
            ? { invoice: rawInvoice() }
            : call.method === "get_payment"
              ? {
                  rpcError: {
                    code: -32000,
                    message: `InvalidParameter: Payment session not found: Hash256(${call.params[0].payment_hash})`,
                  },
                }
              : { payment_hash: HASH, status: "Inflight", fee: "0x0" }
        : custom;
    if (result && typeof result === "object" && "rpcError" in result) {
      return new Response(
        JSON.stringify({ jsonrpc: "2.0", id: call.id, error: result.rpcError }),
      );
    }
    return new Response(
      JSON.stringify({ jsonrpc: "2.0", id: call.id, result }),
      { headers: { "content-type": "application/json" } },
    );
  });
  return calls;
}

beforeEach(() => {
  process.env.FIBER_RPC_URL = "http://127.0.0.1:9227";
  process.env.FIBER_RECEIVER_RPC_URL = "http://127.0.0.1:8227";
  delete process.env.FIBER_MAX_FEE_CKB;
});
afterEach(() => {
  mock.restoreAll();
  for (const key of Object.keys(process.env))
    if (!(key in initialEnv)) delete process.env[key];
  Object.assign(process.env, initialEnv);
});

test("amount conversion preserves exact atomic precision above Number.MAX_SAFE_INTEGER", () => {
  assert.equal(toAtomic("0.00000001"), "1");
  assert.equal(toAtomic("90071992.54740993"), "9007199254740993");
  assert.equal(fromAtomic("9007199254740993"), "90071992.54740993");
  assert.equal(fromAtomic("100000001"), "1.00000001");
  assert.equal(fromAtomic("0"), "0");
  assert.equal(toAtomic("1.50000000"), "150000000");
  for (const amount of [
    "1e8",
    "-1",
    "NaN",
    "1.000000001",
    " 1",
    "1 ",
    "01",
    "0x10",
    ".5",
    "1.",
  ]) {
    assert.throws(() => toAtomic(amount));
  }
  assert.throws(() => toAtomic("340282366920938463463374607431768211456"));
});

test("parse verifies node chain, exact amount, timestamp units and expiry", async () => {
  const calls = mockRpc();
  const parsed = await parseInvoice(INVOICE);
  assert.equal(parsed.paymentHash, HASH);
  assert.equal(parsed.amountAtomic, "100000000");
  assert.equal(parsed.payee, NODE);
  assert.ok(Math.abs(parsed.expiresAt - (Date.now() + 3_600_000)) < 1000);
  assert.deepEqual(
    calls.map((call) => call.method),
    ["node_info", "parse_invoice"],
  );
  assert.deepEqual(calls[1].params, [{ invoice: INVOICE }]);
});

test("non-testnet node cannot parse or send payments", async () => {
  const calls = mockRpc((call) =>
    call.method === "node_info"
      ? { chain_hash: `0x${"0".repeat(64)}`, pubkey: NODE }
      : undefined,
  );
  await assert.rejects(sendPayment(INVOICE, HASH, "100000000"), /testnet/);
  assert.deepEqual(
    calls.map((call) => call.method),
    ["node_info"],
  );
});

test("non-native, mainnet, zero and missing amount invoices are rejected", async (t) => {
  for (const [name, invoice] of Object.entries({
    mainnet: rawInvoice({ currency: "Fibb" }),
    zero: rawInvoice({ amount: "0x0" }),
    amountless: rawInvoice({ amount: undefined }),
    udt: rawInvoice({
      data: {
        payment_hash: HASH,
        timestamp: `0x${Date.now().toString(16)}`,
        attrs: [{ expiry_time: "0xe10" }, { udt_script: "0x1234" }],
      },
    }),
  })) {
    await t.test(name, async () => {
      mock.restoreAll();
      mockRpc((call) =>
        call.method === "parse_invoice" ? { invoice } : undefined,
      );
      await assert.rejects(parseInvoice(INVOICE));
    });
  }
});

test("expired, missing, duplicate and overflowing expiry are rejected", async (t) => {
  for (const [name, attrs] of Object.entries({
    expired: [{ expiry_time: "0x0" }],
    missing: [],
    duplicate: [{ expiry_time: "0xe10" }, { expiry_time: "0xe10" }],
    overflow: [{ expiry_time: "0xffffffffffffffff" }],
  })) {
    await t.test(name, async () => {
      mock.restoreAll();
      mockRpc((call) =>
        call.method === "parse_invoice"
          ? {
              invoice: rawInvoice({
                data: {
                  payment_hash: HASH,
                  timestamp: `0x${(Date.now() - 1000).toString(16)}`,
                  attrs,
                },
              }),
            }
          : undefined,
      );
      await assert.rejects(parseInvoice(INVOICE), /expir/i);
    });
  }
});

test("send validates hash and exact approved amount before send_payment", async () => {
  const calls = mockRpc();
  await assert.rejects(
    sendPayment(INVOICE, `0x${"ef".repeat(32)}`, "100000000"),
    /hash does not match/,
  );
  await assert.rejects(
    sendPayment(INVOICE, HASH, "100000001"),
    /amount does not match/,
  );
  assert.equal(
    calls.filter((call) => call.method === "send_payment").length,
    0,
  );
});

test("send uses explicit invoice/hash/amount and bounded fee while preserving pending", async () => {
  const calls = mockRpc();
  let beforeSubmitCalls = 0;
  const result = await sendPayment(INVOICE, HASH, "100000000", () => {
    beforeSubmitCalls += 1;
    assert.equal(calls.at(-1)?.method, "get_payment");
  });
  assert.equal(beforeSubmitCalls, 1);
  assert.equal(result.status, "PENDING");
  assert.deepEqual(
    calls.find((call) => call.method === "send_payment")?.params,
    [
      {
        invoice: INVOICE,
        payment_hash: HASH,
        amount: "0x5f5e100",
        max_fee_amount: "0xf4240",
        timeout: "0x3c",
      },
    ],
  );
});

test("preexisting payment sessions cannot be adopted as a new reward", async (t) => {
  for (const status of ["Created", "Inflight", "Success", "Failed"]) {
    await t.test(status, async () => {
      mock.restoreAll();
      const calls = mockRpc((call) =>
        call.method === "get_payment"
          ? { payment_hash: HASH, status, fee: "0x0" }
          : undefined,
      );
      let boundary = false;
      await assert.rejects(
        sendPayment(INVOICE, HASH, "100000000", () => {
          boundary = true;
        }),
        (error: unknown) => {
          assert.ok(error instanceof FiberError);
          assert.equal(error.safeBeforeSubmission, true);
          assert.match(error.message, /already has a payment attempt/);
          return true;
        },
      );
      assert.equal(boundary, false);
      assert.equal(
        calls.filter((call) => call.method === "send_payment").length,
        0,
      );
    });
  }
});

test("only an exact missing-session RPC error permits first submission", async (t) => {
  for (const [name, rpcError] of Object.entries({
    wrongHash: {
      code: -32000,
      message: `InvalidParameter: Payment session not found: Hash256(0x${"ef".repeat(32)})`,
    },
    wrongCode: {
      code: -32603,
      message: `InvalidParameter: Payment session not found: Hash256(${HASH})`,
    },
    otherError: {
      code: -32000,
      message: "Unknown session failure with private server detail",
    },
  })) {
    await t.test(name, async () => {
      mock.restoreAll();
      const calls = mockRpc((call) =>
        call.method === "get_payment" ? { rpcError } : undefined,
      );
      await assert.rejects(
        sendPayment(INVOICE, HASH, "100000000"),
        (error: unknown) => {
          assert.ok(error instanceof FiberError);
          assert.equal(error.safeBeforeSubmission, true);
          assert.ok(!error.message.includes("private"));
          return true;
        },
      );
      assert.equal(
        calls.filter((call) => call.method === "send_payment").length,
        0,
      );
    });
  }
});

test("failed submission boundary prevents payment and stays safe to retry", async () => {
  const calls = mockRpc();
  await assert.rejects(
    sendPayment(INVOICE, HASH, "100000000", () => {
      throw new Error("private database details");
    }),
    (error: unknown) => {
      assert.ok(error instanceof FiberError);
      assert.equal(error.safeBeforeSubmission, true);
      assert.ok(!error.message.includes("private"));
      return true;
    },
  );
  assert.equal(
    calls.filter((call) => call.method === "send_payment").length,
    0,
  );
});

test("transport failure after submission remains ambiguous with no retry", async () => {
  const calls = mockRpc((call) => {
    if (call.method === "send_payment")
      throw new Error("secret network failure");
    return undefined;
  });
  let boundary = false;
  await assert.rejects(
    sendPayment(INVOICE, HASH, "100000000", () => {
      boundary = true;
    }),
    (error: unknown) => {
      assert.ok(error instanceof FiberError);
      assert.equal(error.safeBeforeSubmission, false);
      assert.ok(!error.message.includes("secret"));
      return true;
    },
  );
  assert.equal(boundary, true);
  assert.equal(
    calls.filter((call) => call.method === "send_payment").length,
    1,
  );
});

test("missing get_payment during reconciliation stays unknown", async () => {
  mockRpc();
  await assert.rejects(getPayment(HASH), /not yet recorded/);
});

test("only definitive node Success and Failed become terminal states", async (t) => {
  for (const [raw, expected] of Object.entries({
    Created: "PENDING",
    Inflight: "PENDING",
    Success: "PAID",
    Failed: "FAILED",
  })) {
    await t.test(raw, async () => {
      mock.restoreAll();
      mockRpc((call) =>
        call.method === "get_payment"
          ? {
              payment_hash: HASH,
              status: raw,
              fee: "0x1",
              failed_error: "secret raw endpoint detail",
            }
          : undefined,
      );
      const result = await getPayment(HASH);
      assert.equal(result.status, expected);
      assert.equal(result.feeAtomic, "1");
      assert.ok(!JSON.stringify(result).includes("secret"));
    });
  }
});

test("unknown payment, mismatched hash and malformed fee never become paid or failed", async (t) => {
  for (const [name, value] of Object.entries({
    missing: null,
    unknown: { payment_hash: HASH, status: "Pending", fee: "0x0" },
    wrongHash: {
      payment_hash: `0x${"ef".repeat(32)}`,
      status: "Success",
      fee: "0x0",
    },
    badFee: { payment_hash: HASH, status: "Success", fee: "NaN" },
  })) {
    await t.test(name, async () => {
      mock.restoreAll();
      mockRpc((call) => (call.method === "get_payment" ? value : undefined));
      await assert.rejects(getPayment(HASH));
    });
  }
});

test("network failure remains an exception and does not expose credentials", async () => {
  mock.method(globalThis, "fetch", async () => {
    throw new Error("https://private.internal/?token=private-key");
  });
  await assert.rejects(
    sendPayment(INVOICE, HASH, "100000000"),
    (error: Error) => {
      assert.match(error.message, /unavailable/);
      assert.ok(!error.message.includes("private"));
      return true;
    },
  );
  const health = await fiberHealth();
  assert.equal(health.configured, true);
  assert.equal(health.connected, false);
  assert.ok(!health.error?.includes("private"));
});

test("RPC error messages and identifiers from a mismatched response are not trusted", async () => {
  mock.method(
    globalThis,
    "fetch",
    async () =>
      new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: "different-id",
          result: { chain_hash: CHAIN, pubkey: NODE },
          error: { message: "secret raw error" },
        }),
      ),
  );
  await assert.rejects(parseInvoice(INVOICE), (error: Error) => {
    assert.match(error.message, /could not be confirmed/);
    assert.ok(!error.message.includes("secret"));
    return true;
  });
});

test("oversized RPC response is rejected", async () => {
  mock.method(
    globalThis,
    "fetch",
    async () => new Response("x".repeat(512 * 1024 + 1)),
  );
  await assert.rejects(parseInvoice(INVOICE), /invalid response/);
});

test("invalid or absent node configuration reports disconnected", async () => {
  delete process.env.FIBER_RPC_URL;
  assert.deepEqual(await fiberHealth(), {
    configured: false,
    connected: false,
    error: "The team's Fiber payer node is not configured.",
  });
  process.env.FIBER_RPC_URL = "http://user:private-password@localhost:9227";
  const health = await fiberHealth();
  assert.equal(health.connected, false);
  assert.equal(health.error, "Invalid Fiber RPC configuration.");
});

test("receiving CLI invoice creates an expiring native test CKB invoice", async () => {
  const calls = mockRpc((call) =>
    call.method === "new_invoice"
      ? { invoice_address: INVOICE, invoice: rawInvoice() }
      : undefined,
  );
  const result = await createReceivingInvoice("1", "Accepted report reward");
  assert.equal(result.amountAtomic, "100000000");
  assert.deepEqual(
    calls.find((call) => call.method === "new_invoice")?.params,
    [
      {
        amount: "0x5f5e100",
        currency: "Fibt",
        expiry: "0xe10",
        description: "Accepted report reward",
      },
    ],
  );
});
