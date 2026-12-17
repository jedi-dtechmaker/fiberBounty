"use client";
import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, LoaderCircle, ShieldCheck } from "lucide-react";
import {
  api,
  ErrorMessage,
  PageHeading,
  RequireAuth,
  WorkspaceShell,
} from "@/components/core";
import type { Task } from "@/lib/types";
export default function NewTask() {
  return (
    <WorkspaceShell>
      <RequireAuth role="TEAM">
        <TaskForm />
      </RequireAuth>
    </WorkspaceShell>
  );
}
function TaskForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const data = new FormData(event.currentTarget);
    const fields = Object.fromEntries(data.entries());
    try {
      const { task } = await api<{ task: Task }>("/api/tasks", {
        method: "POST",
        body: JSON.stringify({
          ...fields,
          maxAccepted: Number(fields.maxAccepted),
          reviewDays: Number(fields.reviewDays),
        }),
      });
      router.push(`/tasks/${task.id}`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeading
        eyebrow="GREAT REPORTS START WITH A CLEAR TASK"
        title="Put your product in fresh hands."
        description="Tell testers what to explore, what counts as a useful report, and what you’ll reward."
      />
      <form className="form-card" onSubmit={submit}>
        <h2 className="form-section-title">The product & the task</h2>
        <p className="form-section-description">
          Give testers a useful starting point.
        </p>
        <div className="field-row">
          <div className="field">
            <label htmlFor="productName">Product name</label>
            <input
              id="productName"
              name="productName"
              required
              minLength={2}
              maxLength={100}
              placeholder="Your app or product"
            />
          </div>
          <div className="field">
            <label htmlFor="platform">Platform</label>
            <select id="platform" name="platform">
              <option value="WEB">Web app</option>
              <option value="MOBILE">Mobile app</option>
              <option value="DESKTOP">Desktop app</option>
              <option value="API">API</option>
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor="productUrl">Product or testing environment URL</label>
          <input
            id="productUrl"
            name="productUrl"
            type="url"
            required
            placeholder="https://your-product.com"
            maxLength={2000}
          />
          <small>
            Use an environment you own or are authorized to have tested. Provide
            test-account instructions below if needed.
          </small>
        </div>
        <div className="field">
          <label htmlFor="title">Bounty title</label>
          <input
            id="title"
            name="title"
            required
            minLength={5}
            maxLength={140}
            placeholder="e.g. Test our checkout flow on mobile"
          />
        </div>
        <div className="field">
          <label htmlFor="priority">Priority</label>
          <select id="priority" name="priority" defaultValue="MEDIUM">
            <option value="LOW">Low</option>
            <option value="MEDIUM">Medium</option>
            <option value="HIGH">High</option>
          </select>
          <small>Choose how urgently you want testers to investigate this bounty.</small>
        </div>
        <div className="field">
          <label htmlFor="description">What needs a fresh perspective?</label>
          <textarea
            id="description"
            name="description"
            required
            minLength={20}
            maxLength={6000}
            placeholder="Describe the product, who uses it, and the experience you want to improve."
            rows={4}
          />
        </div>
        <div className="form-divider" />
        <h2 className="form-section-title">Make a good report easy</h2>
        <p className="form-section-description">
          Clear instructions help testers spend their time where it matters.
        </p>
        <div className="field">
          <label htmlFor="instructions">Testing instructions</label>
          <textarea
            id="instructions"
            name="instructions"
            required
            minLength={20}
            maxLength={10000}
            placeholder="Explain how to access the test environment and the specific user journey to try. Never include private credentials."
            rows={4}
          />
        </div>
        <div className="field">
          <label htmlFor="scope">Scope & acceptance criteria</label>
          <textarea
            id="scope"
            name="scope"
            required
            minLength={10}
            maxLength={5000}
            placeholder="What counts as a valid report? List included flows, excluded areas, and how you handle duplicate reports."
            rows={4}
          />
        </div>
        <div className="form-divider" />
        <h2 className="form-section-title">Set a clear reward</h2>
        <p className="form-section-description">
          Rewards are fixed when you publish. You pay separately for each
          accepted report.
        </p>
        <div className="field-row three">
          <div className="field">
            <label htmlFor="reward">Reward per report · test CKB</label>
            <input
              id="reward"
              name="reward"
              type="text"
              inputMode="decimal"
              pattern="[0-9]+(\.[0-9]{1,8})?"
              required
              placeholder="e.g. 1"
            />
            <small>Native test CKB, up to 8 decimals.</small>
          </div>
          <div className="field">
            <label htmlFor="maxAccepted">Maximum accepted reports</label>
            <input
              id="maxAccepted"
              name="maxAccepted"
              type="number"
              defaultValue={5}
              min={1}
              max={1000}
              required
            />
            <small>Number of reward slots.</small>
          </div>
          <div className="field">
            <label htmlFor="reviewDays">Review target · days</label>
            <input
              id="reviewDays"
              name="reviewDays"
              type="number"
              defaultValue={3}
              min={1}
              max={30}
              required
            />
            <small>Set expectations for testers.</small>
          </div>
        </div>
        <div className="notice notice-info">
          <ShieldCheck size={17} />
          <span>
            Rewards are a team commitment, not escrow. Test CKB has no real
            monetary value. A connected and authorized Fiber payer is required
            to send rewards.
          </span>
        </div>
        <label className="checkbox-field">
          <input type="checkbox" required />
          I’m authorized to have this product tested and will review reports
          against the criteria above.
        </label>
        <ErrorMessage message={error} />
        <div className="form-actions">
          <p>
            Your bounty will appear publicly. Reports and evidence are private
            to your team and the submitting tester.
          </p>
          <button className="button button-primary" disabled={busy}>
            {busy ? (
              <LoaderCircle className="spin" size={16} />
            ) : (
              <ArrowUpRight size={16} />
            )}{" "}
            {busy ? "Publishing…" : "Publish bounty"}
          </button>
        </div>
      </form>
    </>
  );
}
