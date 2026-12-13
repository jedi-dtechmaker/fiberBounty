"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus, Search, SlidersHorizontal, Sparkles } from "lucide-react";
import {
  api,
  EmptyState,
  ErrorMessage,
  Loading,
  PageHeading,
  TaskCard,
  useSession,
  WorkspaceShell,
} from "@/components/core";
import type { Task } from "@/lib/types";
export default function Tasks() {
  const { user } = useSession();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [search, setSearch] = useState("");
  const [platform, setPlatform] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      api<{ tasks: Task[] }>(
        `/api/tasks?search=${encodeURIComponent(search)}&platform=${platform}`,
      )
        .then((data) => {
          if (active) {
            setTasks(data.tasks);
            setError(null);
          }
        })
        .catch((e) => {
          if (active) setError(e.message);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search, platform]);
  return (
    <WorkspaceShell>
      <PageHeading
        eyebrow="A FRESH PAIR OF EYES GOES A LONG WAY"
        title="Find your next good catch."
        description="Explore focused testing tasks. Help a team improve their product and earn a reward for a useful report."
        action={
          user?.role === "TEAM" ? (
            <Link href="/tasks/new" className="button button-primary">
              <Plus size={15} />
              Post a bounty
            </Link>
          ) : undefined
        }
      />
      <div className="notice notice-info">
        <Sparkles size={16} />
        <span>
          Clear scope. Thoughtful reports. Rewards are paid in{" "}
          <strong style={{ display: "inline" }}>test CKB</strong> after team
          approval. This testnet release uses no real money.
        </span>
      </div>
      <div className="filter-bar">
        <label className="search-field">
          <Search size={16} />
          <span className="sr-only">Search bounties</span>
          <input
            placeholder="Search by product or task…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search bounties"
          />
        </label>
        <select
          aria-label="Filter by platform"
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
        >
          <option value="">All platforms</option>
          <option value="WEB">Web apps</option>
          <option value="MOBILE">Mobile</option>
          <option value="DESKTOP">Desktop</option>
          <option value="API">API</option>
        </select>
        <span className="result-count">
          {!loading &&
            `${tasks.length} open ${tasks.length === 1 ? "bounty" : "bounties"}`}
        </span>
      </div>
      <ErrorMessage message={error} />
      {loading ? (
        <Loading label="Finding open bounties…" />
      ) : !error && tasks.length ? (
        <div className="tasks-grid">
          {tasks.map((task) => (
            <TaskCard key={task.id} task={task} />
          ))}
        </div>
      ) : !error ? (
        <EmptyState
          title={
            search || platform
              ? "No bounties match your search."
              : "The next good catch starts here."
          }
          description={
            search || platform
              ? "Try a different search or platform to find an open task."
              : "There are no open bounties yet. Teams can post a focused testing task and invite curious testers to help."
          }
          href={
            user?.role === "TEAM"
              ? "/tasks/new"
              : !user
                ? "/signup?role=TEAM"
                : undefined
          }
          label="Post the first bounty"
        />
      ) : null}
    </WorkspaceShell>
  );
}
