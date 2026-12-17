"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  Bug,
  Check,
  CheckCheck,
  CircleCheck,
  Clock,
  ExternalLink,
  FileText,
  LoaderCircle,
  RefreshCw,
  Send,
  ShieldCheck,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import {
  api,
  amount,
  Badge,
  date,
  ErrorMessage,
  FiberNotice,
  Loading,
  RequireAuth,
  useSession,
  WorkspaceShell,
} from "@/components/core";
import type { FiberStatus, Report, Task } from "@/lib/types";

type FiberWalletProvider = {
  isCkbFiber: true;
  enable(): Promise<unknown>;
  makeInvoice(args: {
    amount: `0x${string}`;
    currency: "Fibt";
    description: string;
    expiry: `0x${string}`;
  }): Promise<{ invoice: string }>;
};

function walletInvoiceAmount(reward: string): `0x${string}` {
  if (!/^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,8})?$/.test(reward)) {
    throw new Error("The reward amount is invalid.");
  }
  const [whole, fraction = ""] = reward.split(".");
  const shannons = BigInt(whole) * 100_000_000n + BigInt(fraction.padEnd(8, "0"));
  return `0x${shannons.toString(16)}`;
}

export default function ReportPage() {
  return (
    <WorkspaceShell>
      <RequireAuth>
        <ReportContent />
      </RequireAuth>
    </WorkspaceShell>
  );
}
function ReportContent() {
  const { id } = useParams<{ id: string }>();
  const { user } = useSession();
  const [report, setReport] = useState<Report | null>(null);
  const [task, setTask] = useState<Task | null>(null);
  const [fiber, setFiber] = useState<FiberStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState("");
  const [invoice, setInvoice] = useState("");
  const [payoutAddress, setPayoutAddress] = useState("");
  const [appealReason, setAppealReason] = useState("");
  const [resolution, setResolution] = useState("");
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      api<{ report: Report; task: Task }>(`/api/reports/${id}`),
      api<FiberStatus>("/api/fiber/status"),
    ])
      .then(([data, status]) => {
        if (active) {
          setReport(data.report);
          setTask(data.task);
          setFiber(status);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);
  async function action(name: string, body: unknown = {}) {
    setBusy(name);
    setActionError(null);
    try {
      const data = await api<{ report: Report }>(`/api/reports/${id}/${name}`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      setReport(data.report);
      if (name === "invoice") setInvoice("");
    } catch (e) {
      setActionError((e as Error).message);
      if (name === "pay") {
        try {
          const data = await api<{ report: Report; task: Task }>(
            `/api/reports/${id}`,
          );
          setReport(data.report);
        } catch {
          /* Keep the original payment error visible. */
        }
      }
    } finally {
      setBusy(null);
    }
  }
  async function review(decision: "ACCEPTED" | "REJECTED") {
    if (feedback.trim().length < 3) {
      setActionError(
        "Add a short review note so the tester understands your decision.",
      );
      return;
    }
    await action("review", { decision, feedback });
  }
  async function generateInvoice() {
    if (!report) return;
    const provider = (window as Window & { ckbfiber?: FiberWalletProvider }).ckbfiber;
    if (!provider || provider.isCkbFiber !== true || typeof provider.enable !== "function" || typeof provider.makeInvoice !== "function") {
      setActionError("No compatible Fiber wallet was found. Set up the experimental Fiber WebLN extension, or paste an invoice from your own Fiber receiving node below.");
      return;
    }
    setBusy("wallet-invoice");
    setActionError(null);
    try {
      await provider.enable();
      const result = await provider.makeInvoice({
        amount: walletInvoiceAmount(report.reward),
        currency: "Fibt",
        description: "FiberBounty report reward",
        expiry: "0xe10",
      });
      if (!result || typeof result.invoice !== "string") {
        throw new Error("Your Fiber wallet did not return an invoice. Try again or paste one below.");
      }
      const data = await api<{ report: Report }>(`/api/reports/${id}/invoice`, {
        method: "POST",
        body: JSON.stringify({ invoice: result.invoice }),
      });
      setReport(data.report);
      setInvoice("");
    } catch (error) {
      const message = (error as Error).message;
      setActionError(message && /invoice could not be validated|invoice amount|invoice expires|invoice has already|no longer available/i.test(message)
        ? message
        : "Could not create or attach an invoice. Check your Fiber wallet, approve its request, and try again, or paste an invoice below.");
    } finally {
      setBusy(null);
    }
  }
  async function refresh() {
    setBusy("refresh");
    setActionError(null);
    try {
      const [data, status] = await Promise.all([
        api<{ report: Report; task: Task }>(`/api/reports/${id}`),
        api<FiberStatus>("/api/fiber/status"),
      ]);
      setReport(data.report);
      setTask(data.task);
      setFiber(status);
    } catch (e) {
      setActionError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  const owner = user?.id === report?.ownerId;
  const author = user?.id === report?.authorId;
  const moderator = !!user?.moderatorAuthorized && !author && !owner;
  const accepted = report?.status === "ACCEPTED";
  const paid = report?.paymentStatus === "PAID";
  const pending = report?.paymentStatus === "PENDING";
  const ready = report?.paymentStatus === "READY";
  const failed = report?.paymentStatus === "FAILED";
  return (
    <>
      <Link className="back-link" href="/dashboard">
        <ArrowLeft size={13} />
        Back to your workspace
      </Link>
      <ErrorMessage message={error} />
      {loading ? (
        <Loading label="Opening the report…" />
      ) : (
        report &&
        task && (
          <>
            <div className="detail-grid">
              <div>
                <div className="detail-heading">
                  <div className="report-status-group">
                    <Badge tone="blue">
                      <Bug size={11} />
                      Bug report
                    </Badge>
                    <Badge
                      tone={
                        accepted
                          ? "green"
                          : report.status === "REJECTED"
                            ? "red"
                            : "amber"
                      }
                    >
                      {accepted
                        ? "Accepted"
                        : report.status === "REJECTED"
                          ? "Not accepted"
                          : "Awaiting review"}
                    </Badge>
                    {paid && (
                      <Badge tone="green">
                        <CheckCheck size={11} />
                        Reward paid
                      </Badge>
                    )}
                  </div>
                  <h1>{report.title}</h1>
                  <div className="detail-meta">
                    <span>By {report.authorName}</span>
                    <span>·</span>
                    <span>{date(report.createdAt)}</span>
                    <span>·</span>
                    <Link className="inline-link" href={`/tasks/${task.id}`}>
                      {task.productName}
                      <ArrowUpRight size={11} />
                    </Link>
                  </div>
                </div>
                {paid && (
                  <div className="success-banner">
                    <CircleCheck size={23} />
                    <div>
                      <h3>A good catch, rewarded.</h3>
                      <p>
                        The Fiber payer confirmed a successful payment of{" "}
                        {amount(report.reward)} test CKB.
                        {report.paidAt
                          ? ` Recorded ${date(report.paidAt)}.`
                          : ""}
                      </p>
                    </div>
                  </div>
                )}
                <section className="detail-section">
                  <h2>Steps to reproduce</h2>
                  <p>{report.steps}</p>
                </section>
                <section className="detail-section">
                  <h2>Expected behavior</h2>
                  <p>{report.expected}</p>
                </section>
                <section className="detail-section">
                  <h2>Actual behavior</h2>
                  <p>{report.actual}</p>
                </section>
                <section className="detail-section">
                  <h2>Testing environment</h2>
                  <p>{report.environment}</p>
                </section>
                {report.evidenceUrl && (
                  <section className="detail-section">
                    <h2>Attached evidence</h2>
                    <a
                      href={report.evidenceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <img
                        className="report-evidence"
                        src={report.evidenceUrl}
                        alt={`Screenshot submitted with the report: ${report.title}`}
                      />
                    </a>
                    <p style={{ fontSize: 9, marginTop: 10 }}>
                      Click the screenshot to open the full image. Evidence is
                      visible to the tester, task owner, and an authorized moderator if appealed.
                    </p>
                  </section>
                )}
                {report.feedback && (
                  <section className="detail-section">
                    <h2>Team review</h2>
                    <div className="report-subheading">
                      <Badge tone={accepted ? "green" : "red"}>
                        {report.appeal?.status === "ACCEPTED" ? "Accepted on appeal" : accepted ? "Accepted by the team" : "Not accepted"}
                      </Badge>
                      {report.reviewedAt && (
                        <span>{date(report.reviewedAt)}</span>
                      )}
                    </div>
                    <p style={{ marginTop: 15 }}>{report.feedback}</p>
                  </section>
                )}
                {owner && report.status === "SUBMITTED" && (
                  <section className="review-card">
                    <h2>Give this report a thoughtful review.</h2>
                    <p>
                      Check the finding against your bounty’s scope. Accepting
                      it commits your team to the stated reward of{" "}
                      {amount(report.reward)} test CKB. Rejections may be appealed within seven days.
                    </p>
                    <div className="field">
                      <label htmlFor="feedback">Review note</label>
                      <textarea
                        id="feedback"
                        value={feedback}
                        onChange={(e) => setFeedback(e.target.value)}
                        minLength={3}
                        maxLength={3000}
                        rows={3}
                        placeholder="Let the tester know what was useful, or why the report doesn’t meet your criteria."
                      />
                    </div>
                    <div className="review-buttons">
                      <button
                        className="button button-primary"
                        disabled={!!busy}
                        onClick={() => review("ACCEPTED")}
                      >
                        {busy === "review" ? (
                          <LoaderCircle className="spin" size={15} />
                        ) : (
                          <Check size={15} />
                        )}
                        Accept report
                      </button>
                      <button
                        className="button button-outline"
                        disabled={!!busy}
                        onClick={() => review("REJECTED")}
                      >
                        <X size={15} />
                        Decline with feedback
                      </button>
                    </div>
                  </section>
                )}
                {author && report.status === "SUBMITTED" && (
                  <div className="notice notice-info">
                    <Clock size={18} />
                    <span>
                      Your report has been submitted. The team’s review target
                      is {task.reviewDays} days. Refresh this page to check for
                      their decision.
                    </span>
                  </div>
                )}
                {report.appeal && (
                  <section className="detail-section">
                    <h2>Appeal</h2>
                    <p>{report.appeal.reason}</p>
                    <p>{report.appeal.status === "PENDING" ? "Awaiting an independent moderator." : report.appeal.status === "ACCEPTED" ? "The moderator accepted this report; the reward can now be paid." : report.appeal.status === "VALID_NO_SLOT" ? "The moderator found this report valid, but all reward slots were already filled. No additional reward is available." : "The moderator upheld the rejection."}</p>
                    {report.appeal.resolution && <p>{report.appeal.resolution}</p>}
                  </section>
                )}
                {author && report.status === "REJECTED" && !report.appeal && (
                  <section className="review-card">
                    <h2>Appeal this decision</h2>
                    <p>You can appeal within seven days. If every reward slot is already filled, even a valid appeal cannot add another reward.</p>
                    <div className="field"><label htmlFor="appeal-reason">Why should this report be reconsidered?</label><textarea id="appeal-reason" value={appealReason} onChange={(event) => setAppealReason(event.target.value)} minLength={10} maxLength={3000} rows={3} /></div>
                    <button className="button button-outline" disabled={!!busy || appealReason.trim().length < 10} onClick={() => action("appeal", { reason: appealReason })}>Submit appeal</button>
                  </section>
                )}
                {moderator && report.appeal?.status === "PENDING" && (
                  <section className="review-card">
                    <h2>Review appeal</h2>
                    <p>If the report is valid and a reward slot remains, it becomes accepted. If all slots are filled, no extra reward is created.</p>
                    <div className="field"><label htmlFor="resolution">Moderator decision note</label><textarea id="resolution" value={resolution} onChange={(event) => setResolution(event.target.value)} minLength={10} maxLength={3000} rows={3} /></div>
                    <div className="review-buttons">
                      <button className="button button-primary" disabled={!!busy || resolution.trim().length < 10} onClick={() => action("resolve-appeal", { decision: "VALID", resolution })}>Find report valid</button>
                      <button className="button button-outline" disabled={!!busy || resolution.trim().length < 10} onClick={() => action("resolve-appeal", { decision: "UPHOLD_REJECTION", resolution })}>Uphold rejection</button>
                    </div>
                  </section>
                )}
                {owner && accepted && !paid && <FiberNotice status={fiber} />}
                <ErrorMessage message={actionError} />
                <div className="refresh-row">
                  <span>
                    Check for new review, invoice, or connection updates.
                  </span>
                  <button
                    className="button button-text"
                    disabled={!!busy}
                    onClick={refresh}
                  >
                    {busy === "refresh" ? (
                      <LoaderCircle className="spin" size={13} />
                    ) : (
                      <RefreshCw size={13} />
                    )}
                    Refresh report
                  </button>
                </div>
              </div>
              <aside className="reward-card">
                <p className="reward-card-label">
                  <Zap size={14} />
                  {paid ? "REWARD CONFIRMED" : "BOUNTY REWARD"}
                </p>
                <div className="reward-amount">
                  {amount(report.reward)} <span>test CKB</span>
                </div>
                <p className="reward-caption">
                  {paid
                    ? "sent through Fiber Network"
                    : "for this report, if accepted"}
                </p>
                <div className="reward-facts">
                  <div>
                    <span>Product</span>
                    <strong>{report.productName}</strong>
                  </div>
                  <div>
                    <span>Network</span>
                    <strong>CKB Testnet</strong>
                  </div>
                  <div>
                    <span>Payment</span>
                    <strong>
                      {paid
                        ? "Paid"
                        : pending
                          ? "Pending"
                          : ready
                            ? "Ready to send"
                            : failed
                              ? "Failed"
                              : "Not sent"}
                    </strong>
                  </div>
                </div>
                <div className="payment-step">
                  <span className="completed">
                    <Check size={12} />
                  </span>
                  <div>
                    <strong>Report submitted</strong>
                    <p>A finding, ready for the team.</p>
                  </div>
                </div>
                <div className="payment-step">
                  <span className={accepted ? "completed" : ""}>
                    {accepted ? <Check size={12} /> : 2}
                  </span>
                  <div>
                    <strong>
                      {report.status === "REJECTED"
                        ? "Report not accepted"
                        : "Team review"}
                    </strong>
                    <p>
                      {accepted
                        ? "Your report was accepted."
                        : report.status === "REJECTED"
                          ? "See the team’s feedback for details."
                          : "The team checks the finding against its scope."}
                    </p>
                  </div>
                </div>
                <div className="payment-step">
                  <span className={paid ? "completed" : ""}>
                    {paid ? <Check size={12} /> : 3}
                  </span>
                  <div>
                    <strong>
                      {paid ? "Reward paid" : "Reward through Fiber"}
                    </strong>
                    <p>
                      {paid
                        ? "A successful payment is recorded."
                        : "The tester supplies an invoice. The team sends the reward."}
                    </p>
                  </div>
                </div>
                {accepted && author && !pending && !paid && (
                  <form
                    onSubmit={(event: FormEvent) => {
                      event.preventDefault();
                      action("invoice", { invoice });
                    }}
                  >
                    <div className="form-divider" />
                    <button
                      type="button"
                      className="button button-outline full"
                      disabled={!!busy}
                      onClick={generateInvoice}
                    >
                      {busy === "wallet-invoice" ? <LoaderCircle className="spin" size={14} /> : <Wallet size={14} />}
                      Generate with Fiber wallet
                    </button>
                    <p>
                      Uses the experimental <a href="https://github.com/HappySonnyDev/fiber-WebLn" target="_blank" rel="noreferrer">Fiber WebLN</a> browser extension and your own testnet receiving channel with inbound liquidity. Keep your receiving node online until paid. JoyID alone cannot create a Fiber invoice.
                    </p>
                    <button
                      type="button"
                      className="button button-outline full"
                      disabled={!!busy}
                      onClick={() =>
                        action("generate-invoice", {
                          payoutAddress: payoutAddress.trim() || undefined,
                        })
                      }
                    >
                      {busy === "generate-invoice" ? <LoaderCircle className="spin" size={14} /> : <Zap size={14} />}
                      Let the app create my invoice
                    </button>
                    <p>
                      No Fiber wallet or receiving node? The app can create a receiving invoice on its operator-managed testnet node for you. The team’s test CKB reward is confirmed on that node; add your CKB testnet address below so the operator can forward it to you after payment.
                    </p>
                    <div className="field">
                      <label htmlFor="payout-address">CKB address to forward the reward (optional)</label>
                      <input
                        id="payout-address"
                        type="text"
                        value={payoutAddress}
                        onChange={(e) => setPayoutAddress(e.target.value)}
                        maxLength={200}
                        placeholder="ckt1…"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="invoice">
                        {ready || failed
                          ? "Replace your payment invoice"
                          : "Your Fiber payment invoice"}
                      </label>
                      <textarea
                        className="invoice-field"
                        id="invoice"
                        value={invoice}
                        onChange={(e) => setInvoice(e.target.value)}
                        required
                        maxLength={10000}
                        placeholder="Paste your Fiber testnet invoice…"
                      />
                      <small>
                        Create an invoice for exactly {amount(report.reward)}{" "}
                        native test CKB using your Fiber wallet or receiving
                        node. It needs a payment route with incoming liquidity.
                      </small>
                    </div>
                    <button
                      className="button button-primary full"
                      disabled={!!busy || !invoice.trim()}
                    >
                      {busy === "invoice" ? (
                        <LoaderCircle className="spin" size={14} />
                      ) : (
                        <FileText size={14} />
                      )}{" "}
                      {ready || failed
                        ? "Update invoice"
                        : "Add payment invoice"}
                    </button>
                  </form>
                )}
                {accepted && ready && author && (
                  <div className="notice notice-success">
                    <Check size={16} />
                    <span>
                      Your invoice is attached. The team can now send your
                      reward.
                    </span>
                  </div>
                )}
                {accepted && owner && report.paymentStatus === "NONE" && (
                  <div className="notice notice-info">
                    <Wallet size={16} />
                    <span>
                      The tester needs to attach a Fiber invoice before you can
                      send the reward.
                    </span>
                  </div>
                )}
                {accepted && owner && ready && (
                  <button
                    className="button button-primary full"
                    disabled={
                      !!busy || !fiber?.connected || !fiber?.payerAuthorized
                    }
                    onClick={() => action("pay")}
                  >
                    {busy === "pay" ? (
                      <LoaderCircle className="spin" size={15} />
                    ) : (
                      <Send size={15} />
                    )}
                    Send {amount(report.reward)} test CKB
                  </button>
                )}
                {accepted && failed && (
                  <div className="notice notice-error">
                    <Wallet size={16} />
                    <span>
                      This payment did not succeed.{" "}
                      {author
                        ? "Create and attach a fresh invoice to try again."
                        : "Ask the tester for a fresh invoice before attempting another payment."}
                    </span>
                  </div>
                )}
                {accepted && pending && (
                  <>
                    <div className="notice notice-info">
                      <Clock size={16} />
                      <span>
                        The payment is being checked. Check its status before
                        taking any further action.
                      </span>
                    </div>
                    <button
                      className="button button-outline full"
                      disabled={!!busy}
                      onClick={() => action("payment-status")}
                    >
                      {busy === "payment-status" ? (
                        <LoaderCircle className="spin" size={14} />
                      ) : (
                        <RefreshCw size={14} />
                      )}
                      Check payment status
                    </button>
                  </>
                )}
                {report.paymentError && (
                  <div className="notice notice-error">
                    <span>{report.paymentError}</span>
                  </div>
                )}
                {report.paymentHash && (
                  <p className="payment-hash">
                    <strong>Payment hash</strong>
                    <br />
                    {report.paymentHash}
                  </p>
                )}
                {report.payoutAddress && (
                  <p className="payment-hash">
                    <strong>Forward reward to</strong>
                    <br />
                    {report.payoutAddress}
                  </p>
                )}
                {report.fee && paid && (
                  <p className="reward-disclaimer">
                    Network fee paid by the team: {amount(report.fee)} test CKB.
                  </p>
                )}
                <p className="reward-disclaimer">
                  Test CKB has no real monetary value. Rewards are paid by the
                  team after approval and are not held in escrow.
                </p>
              </aside>
            </div>
          </>
        )
      )}
    </>
  );
}
