"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  Bug,
  ExternalLink,
  LoaderCircle,
  Send,
  ShieldCheck,
  Zap,
} from "lucide-react";
import {
  api,
  amount,
  Badge,
  date,
  ErrorMessage,
  Loading,
  PriorityBadge,
  useSession,
  WorkspaceShell,
} from "@/components/core";
import type { Report, Task } from "@/lib/types";
import { Avatar } from "@/components/avatar";
export default function TaskDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user } = useSession();
  const [task, setTask] = useState<Task | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api<{ task: Task }>(`/api/tasks/${id}`)
      .then((data) => {
        if (active) setTask(data.task);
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
  async function toggle() {
    if (!task) return;
    setBusy(true);
    setSubmitError(null);
    try {
      setTask(
        (
          await api<{ task: Task }>(`/api/tasks/${id}`, {
            method: "PATCH",
            body: JSON.stringify({
              status: task.status === "OPEN" ? "CLOSED" : "OPEN",
            }),
          })
        ).task,
      );
    } catch (e) {
      setSubmitError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setSubmitError(null);
    try {
      const { report } = await api<{ report: Report }>(
        `/api/tasks/${id}/reports`,
        { method: "POST", body: new FormData(event.currentTarget) },
      );
      router.push(`/reports/${report.id}`);
    } catch (e) {
      setSubmitError((e as Error).message);
      setBusy(false);
    }
  }
  const owner = user?.id === task?.ownerId;
  return (
    <WorkspaceShell>
      <Link className="back-link" href="/tasks">
        <ArrowLeft size={13} />
        Back to bounties
      </Link>
      <ErrorMessage message={error} />
      {loading ? (
        <Loading label="Opening the bounty…" />
      ) : (
        task && (
          <div className="detail-grid">
            <div>
              <div className="detail-heading">
                <div className="product-avatar">
                  {task.productName.charAt(0).toUpperCase()}
                </div>
                <div className="report-status-group">
                  <Badge tone="blue">
                    {task.platform === "WEB"
                      ? "Web app"
                      : task.platform === "MOBILE"
                        ? "Mobile app"
                        : task.platform === "DESKTOP"
                          ? "Desktop"
                          : "API"}
                  </Badge>
                  <Badge tone={task.status === "OPEN" ? "green" : "neutral"}>
                    {task.status === "OPEN" ? "Open for reports" : "Closed"}
                  </Badge>
                  <PriorityBadge priority={task.priority} />
                </div>
                <h1>{task.title}</h1>
                <div className="detail-meta">
                  <span>{task.productName}</span>
                  <span>·</span>
                  <span>by <Link className="inline-link poster-link" href={`/profiles/${task.ownerId}`}><Avatar userId={task.ownerId} className="avatar-poster" />{task.ownerName}</Link></span>
                  <span>·</span>
                  <span>Posted {date(task.createdAt)}</span>
                </div>
              </div>
              {task.acceptedCount >= task.maxAccepted && (
                <div className="notice notice-info">
                  <ShieldCheck size={17} />
                  <span>
                    All reward slots have been filled. This bounty is no longer
                    accepting new reports.
                  </span>
                </div>
              )}
              <section className="detail-section">
                <h2>The task</h2>
                <p>{task.description}</p>
              </section>
              <section className="detail-section">
                <h2>Where to test</h2>
                <a
                  className="inline-link word-break"
                  href={task.productUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {task.productUrl}
                  <ExternalLink size={12} />
                </a>
              </section>
              <section className="detail-section">
                <h2>Testing instructions</h2>
                <p>{task.instructions}</p>
              </section>
              <section className="detail-section">
                <h2>Scope & acceptance criteria</h2>
                <p>{task.scope}</p>
              </section>
              {owner ? (
                <div className="notice notice-info">
                  <ShieldCheck size={18} />
                  <span>
                    You own this bounty. Review submitted reports in{" "}
                    <Link className="inline-link" href="/dashboard">
                      your workspace <ArrowUpRight size={11} />
                    </Link>
                    .
                  </span>
                </div>
              ) : user?.role === "TESTER" &&
                task.status === "OPEN" &&
                task.acceptedCount < task.maxAccepted ? (
                <section className="report-form" id="submit-report">
                  <h2>Found something useful?</h2>
                  <p>
                    Give the team enough detail to understand and reproduce the
                    issue. Reports are private to you and the task owner.
                  </p>
                  <form className="form-card" onSubmit={submit}>
                    <div className="field">
                      <label htmlFor="reportTitle">Report title</label>
                      <input
                        id="reportTitle"
                        name="title"
                        required
                        minLength={5}
                        maxLength={160}
                        placeholder="Describe the problem in one sentence"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="steps">Steps to reproduce</label>
                      <textarea
                        id="steps"
                        name="steps"
                        required
                        minLength={15}
                        maxLength={12000}
                        rows={5}
                        placeholder={
                          "1. Open the page…\n2. Tap or click…\n3. Observe…"
                        }
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="expected">What did you expect?</label>
                      <textarea
                        id="expected"
                        name="expected"
                        required
                        minLength={5}
                        maxLength={5000}
                        rows={3}
                        placeholder="Describe the intended behavior."
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="actual">What actually happened?</label>
                      <textarea
                        id="actual"
                        name="actual"
                        required
                        minLength={5}
                        maxLength={5000}
                        rows={3}
                        placeholder="Describe what went wrong and how it affects the user."
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="environment">
                        Device, browser & environment
                      </label>
                      <input
                        id="environment"
                        name="environment"
                        required
                        minLength={3}
                        maxLength={1000}
                        placeholder="e.g. iPhone 15, iOS 18, Safari"
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="screenshot">
                        Screenshot <span className="optional">optional</span>
                      </label>
                      <input
                        id="screenshot"
                        name="screenshot"
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file && file.size > 4 * 1024 * 1024) {
                            e.target.value = "";
                            setSubmitError(
                              "Please choose a screenshot smaller than 4 MiB.",
                            );
                          } else setSubmitError(null);
                        }}
                      />
                      <small>
                        PNG, JPEG, or WebP · up to 4 MiB. Remove personal data
                        or credentials from your screenshot.
                      </small>
                    </div>
                    <ErrorMessage message={submitError} />
                    <div className="form-actions">
                      <p>
                        Only reports accepted against this bounty’s criteria
                        qualify for its stated reward. Reward slots are limited;
                        an appeal cannot create an extra reward once they are filled.
                      </p>
                      <button className="button button-primary" disabled={busy}>
                        {busy ? (
                          <LoaderCircle className="spin" size={15} />
                        ) : (
                          <Send size={15} />
                        )}{" "}
                        {busy ? "Submitting…" : "Submit report"}
                      </button>
                    </div>
                  </form>
                </section>
              ) : !user &&
                task.status === "OPEN" &&
                task.acceptedCount < task.maxAccepted ? (
                <div className="quick-start">
                  <div>
                    <h2>Your fresh perspective belongs here.</h2>
                    <p>
                      Create a tester account to submit a report for this
                      bounty.
                    </p>
                  </div>
                  <Link
                    className="button button-primary"
                    href={`/signup?next=${encodeURIComponent(`/tasks/${id}`)}`}
                  >
                    Join as a tester <ArrowUpRight size={14} />
                  </Link>
                </div>
              ) : null}
            </div>
            <aside className="reward-card">
              <p className="reward-card-label">
                <Zap size={14} />
                THE REWARD FOR A USEFUL CATCH
              </p>
              <div className="reward-amount">
                {amount(task.reward)} <span>test CKB</span>
              </div>
              <p className="reward-caption">per accepted report</p>
              <p className="reward-caption"><strong>Funding not secured</strong></p>
              <div className="reward-facts">
                <div>
                  <span>Reward slots left</span>
                  <strong>
                    {Math.max(0, task.maxAccepted - task.acceptedCount)} of{" "}
                    {task.maxAccepted}
                  </strong>
                </div>
                <div>
                  <span>Review target</span>
                  <strong>{task.reviewDays} days</strong>
                </div>
                <div>
                  <span>Reports submitted</span>
                  <strong>{task.reportCount}</strong>
                </div>
              </div>
              {owner ? (
                <>
                  <button
                    className="button button-outline full"
                    disabled={busy}
                    onClick={toggle}
                  >
                    {busy ? <LoaderCircle size={14} className="spin" /> : null}
                    {task.status === "OPEN"
                      ? "Close bounty to new reports"
                      : "Reopen bounty"}
                  </button>
                  <ErrorMessage message={submitError} />
                </>
              ) : user?.role === "TESTER" &&
                task.status === "OPEN" &&
                task.acceptedCount < task.maxAccepted ? (
                <a className="button button-primary full" href="#submit-report">
                  <Bug size={15} />
                  Submit a report <ArrowUpRight size={14} />
                </a>
              ) : !user &&
                task.status === "OPEN" &&
                task.acceptedCount < task.maxAccepted ? (
                <Link
                  className="button button-primary full"
                  href={`/signup?next=${encodeURIComponent(`/tasks/${id}`)}`}
                >
                  Get started <ArrowUpRight size={14} />
                </Link>
              ) : null}
              <p className="reward-disclaimer">
                The team pays after accepting your report. Rewards are not held
                in escrow. This release uses test CKB, which has no real
                monetary value.
              </p>
            </aside>
          </div>
        )
      )}
    </WorkspaceShell>
  );
}
