"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { api, TaskCard } from "@/components/core";
import type { Task } from "@/lib/types";

export function HomeBounties() {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    api<{ tasks: Task[] }>("/api/tasks")
      .then(({ tasks }) => {
        if (active) {
          setTasks(
            tasks.filter((task) => task.acceptedCount < task.maxAccepted).slice(0, 3),
          );
        }
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <section className="home-bounties section-width" aria-labelledby="home-bounties-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">YOUR NEXT GOOD CATCH</p>
          <h2 id="home-bounties-title">Explore active bounties.</h2>
        </div>
        <Link className="button button-outline" href="/tasks">
          View all bounties <ArrowUpRight size={16} />
        </Link>
      </div>
      {error ? (
        <p className="home-bounties-message" role="status">
          Bounties are unavailable right now. Please try again later.
        </p>
      ) : tasks === null ? (
        <p className="home-bounties-message" role="status">Loading bounties…</p>
      ) : tasks.length ? (
        <div className="tasks-grid">
          {tasks.map((task) => <TaskCard key={task.id} task={task} />)}
        </div>
      ) : (
        <p className="home-bounties-message">
          No bounties with open reward slots yet. Check back soon or post one for your team.
        </p>
      )}
    </section>
  );
}
