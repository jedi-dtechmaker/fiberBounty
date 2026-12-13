"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, EmptyState, ErrorMessage, Loading, PageHeading, RequireAuth, WorkspaceShell } from "@/components/core";
import type { Report } from "@/lib/types";

function AppealQueue() {
  const [reports, setReports] = useState<Report[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ reports: Report[] }>("/api/moderation/appeals").then((data) => setReports(data.reports)).catch((err) => setError(err.message));
  }, []);
  return <>
    <PageHeading eyebrow="INDEPENDENT REVIEW" title="Appeals" description="Review disputed rejections and give both parties a clear decision." />
    <ErrorMessage message={error} />
    {!reports && !error ? <Loading label="Loading appeals…" /> : reports?.length ? <div className="tasks-grid">{reports.map((report) => (
      <Link className="task-card" href={`/reports/${report.id}`} key={report.id}>
        <p className="task-product">{report.taskTitle}</p><h3>{report.title}</h3><p className="task-description">{report.appeal?.reason}</p>
      </Link>
    ))}</div> : !error ? <EmptyState title="No pending appeals" description="New appeals will appear here for independent review." /> : null}
  </>;
}
export default function ModerationPage() {
  return <WorkspaceShell><RequireAuth><AppealQueue /></RequireAuth></WorkspaceShell>;
}
