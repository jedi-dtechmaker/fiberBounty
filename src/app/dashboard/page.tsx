"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Bug,
  CheckCheck,
  Compass,
  FileText,
  Plus,
  Wallet,
  Zap,
} from "lucide-react";
import {
  api,
  amount,
  Badge,
  date,
  EmptyState,
  ErrorMessage,
  FiberNotice,
  Loading,
  PageHeading,
  RequireAuth,
  TaskCard,
  useSession,
  WorkspaceShell,
} from "@/components/core";
import type { Dashboard, FiberStatus } from "@/lib/types";
export default function DashboardPage() {
  return (
    <WorkspaceShell>
      <RequireAuth>
        <DashboardContent />
      </RequireAuth>
    </WorkspaceShell>
  );
}
function DashboardContent() {
  const { user } = useSession();
  const [data, setData] = useState<Dashboard | null>(null);
  const [fiber, setFiber] = useState<FiberStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const team = user?.role === "TEAM";
  useEffect(() => {
    Promise.all([
      api<Dashboard>("/api/dashboard"),
      api<FiberStatus>("/api/fiber/status"),
    ])
      .then(([dashboard, status]) => {
        setData(dashboard);
        setFiber(status);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  return (
    <>
      <PageHeading
        eyebrow={
          team
            ? "YOUR PRODUCT, SEEN THROUGH FRESH EYES"
            : "YOUR CURIOSITY HAS A HOME"
        }
        title={`Welcome back, ${user?.name.split(" ")[0] || "there"}.`}
        description={
          team
            ? "A clear view of your bounties, incoming reports, and the people making your product better."
            : "Track your reports, follow team reviews, and collect rewards for your good catches."
        }
        action={
          <Link
            className="button button-primary"
            href={team ? "/tasks/new" : "/tasks"}
          >
            {team ? <Plus size={15} /> : <Compass size={15} />}{" "}
            {team ? "Post a bounty" : "Explore bounties"}
          </Link>
        }
      />
      <ErrorMessage message={error} />
      {loading ? (
        <Loading />
      ) : (
        data && (
          <>
            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-label">
                  {team ? "Open bounties" : "Awaiting review"}
                  {team ? <Compass size={15} /> : <FileText size={15} />}
                </div>
                <div className="stat-value">
                  {team ? data.stats.openTasks : data.stats.submitted}
                </div>
                <p className="stat-caption">
                  {team
                    ? "Ready for fresh perspectives"
                    : "Reports pending a decision"}
                </p>
              </div>
              <div className="stat-card">
                <div className="stat-label">
                  {team ? "Awaiting review" : "Accepted reports"}
                  <Bug size={15} />
                </div>
                <div className="stat-value">
                  {team
                    ? data.reports.filter((r) => r.status === "SUBMITTED")
                        .length
                    : data.stats.accepted}
                </div>
                <p className="stat-caption">
                  {team
                    ? "Reports that need your attention"
                    : "Useful findings recognized"}
                </p>
              </div>
              <div className="stat-card">
                <div className="stat-label">
                  Rewards paid
                  <CheckCheck size={15} />
                </div>
                <div className="stat-value">{data.stats.paid}</div>
                <p className="stat-caption">Confirmed Fiber payments</p>
              </div>
              <div className="stat-card">
                <div className="stat-label">
                  {team ? "Total rewarded" : "Total received"}
                  <Wallet size={15} />
                </div>
                <div className="stat-value">
                  {amount(data.stats.totalPaid)} <small>test CKB</small>
                </div>
                <p className="stat-caption">Testnet tokens · no cash value</p>
              </div>
            </div>
            {team && <FiberNotice status={fiber} />}
            <div className="panel">
              <div className="panel-header">
                <div>
                  <h2>{team ? "Incoming reports" : "Your reports"}</h2>
                  <p>
                    {team
                      ? "The useful discoveries, ready for your review."
                      : "From first submission to a confirmed reward."}
                  </p>
                </div>
                <Badge>
                  {data.reports.length}{" "}
                  {data.reports.length === 1 ? "report" : "reports"}
                </Badge>
              </div>
              {data.reports.length ? (
                <div className="report-list">
                  {data.reports.map((report) => (
                    <Link
                      className="report-row"
                      key={report.id}
                      href={`/reports/${report.id}`}
                    >
                      <div className="report-row-title">
                        <span className="report-row-icon">
                          <Bug size={17} />
                        </span>
                        <div>
                          <strong>{report.title}</strong>
                          <p>
                            {report.productName} ·{" "}
                            {team ? report.authorName : date(report.createdAt)}
                          </p>
                        </div>
                      </div>
                      <div className="report-row-amount">
                        {amount(report.reward)} <span>test CKB</span>
                      </div>
                      <div className="row-badges">
                        <Badge
                          tone={
                            report.status === "ACCEPTED"
                              ? "green"
                              : report.status === "REJECTED"
                                ? "red"
                                : "blue"
                          }
                        >
                          {report.status === "ACCEPTED"
                            ? "Accepted"
                            : report.status === "REJECTED"
                              ? "Not accepted"
                              : "In review"}
                        </Badge>
                        {report.status === "ACCEPTED" && (
                          <Badge
                            tone={
                              report.paymentStatus === "PAID"
                                ? "green"
                                : report.paymentStatus === "FAILED"
                                  ? "red"
                                  : "amber"
                            }
                          >
                            {report.paymentStatus === "PAID"
                              ? "Reward paid"
                              : report.paymentStatus === "PENDING"
                                ? "Payment pending"
                                : report.paymentStatus === "READY"
                                  ? "Ready for payment"
                                  : report.paymentStatus === "FAILED"
                                    ? "Payment failed"
                                    : "Invoice needed"}
                          </Badge>
                        )}
                      </div>
                      <ArrowUpRight size={16} />
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="panel-body">
                  <EmptyState
                    title={
                      team
                        ? "Your next insight is on its way."
                        : "Your first good catch is out there."
                    }
                    description={
                      team
                        ? "Publish a bounty and share it with testers. Their reports will appear here for your review."
                        : "Choose a task, follow its scope, and submit a useful report. You’ll track every update here."
                    }
                    href={team ? "/tasks/new" : "/tasks"}
                    label={team ? "Post a bounty" : "Explore bounties"}
                  />
                </div>
              )}
            </div>
            {team && (
              <>
                <div className="section-title">
                  <h2>Your bounties</h2>
                  <Link href="/tasks/new">
                    Create a new task <ArrowUpRight size={14} />
                  </Link>
                </div>
                {data.tasks.length ? (
                  <div className="tasks-grid">
                    {data.tasks.map((task) => (
                      <div key={task.id}>
                        <TaskCard task={task} />
                        {task.status === "CLOSED" && (
                          <div style={{ marginTop: 7 }}>
                            <Badge>Closed to new reports</Badge>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    title="Start with one important flow."
                    description="Your signup, checkout, or latest feature could use a fresh perspective. Give testers a focused task to explore."
                    href="/tasks/new"
                    label="Create your first bounty"
                  />
                )}
              </>
            )}
            {!team && (
              <div className="quick-start">
                <div>
                  <h2>Small details can make a big difference.</h2>
                  <p>
                    Clear steps and thoughtful evidence make a report easier to
                    review.
                  </p>
                </div>
                <Link className="button button-outline" href="/tasks">
                  Find your next task <ArrowRight size={14} />
                </Link>
              </div>
            )}
          </>
        )
      )}
    </>
  );
}
