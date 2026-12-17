"use client";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bug,
  Code2,
  LoaderCircle,
  Zap,
} from "lucide-react";
import { api, Brand, ErrorMessage, useSession } from "./core";
import type { Role } from "@/lib/types";

export default function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const signup = mode === "signup";
  const router = useRouter();
  const { user, refresh } = useSession();
  const [role, setRole] = useState<Role>("TESTER");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [next, setNext] = useState("/dashboard");
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("role") === "TEAM") setRole("TEAM");
    const value = params.get("next");
    if (
      value?.startsWith("/") &&
      !value.startsWith("//") &&
      !/[\\\x00-\x20]/.test(value) &&
      !value.startsWith("/login") &&
      !value.startsWith("/signup")
    )
      setNext(value);
  }, []);
  useEffect(() => {
    if (user) router.replace(next);
  }, [user, router, next]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api(`/api/auth/${signup ? "register" : "login"}`, {
        method: "POST",
        body: JSON.stringify(
          signup ? { name, email, password, role } : { email, password },
        ),
      });
      if (signup) {
        sessionStorage.setItem("verificationEmail", email);
        router.push("/verify-email");
        return;
      }
      await refresh();
      router.push(next);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  async function resend() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api("/api/auth/resend-verification", { method: "POST", body: JSON.stringify({ email }) });
      sessionStorage.setItem("verificationEmail", email);
      setNotice("If this email belongs to an unverified account, a verification code has been sent.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-page">
      <section className="auth-story">
        <Brand />
        <div className="auth-story-content">
          <p className="eyebrow">FRESH EYES MAKE ALL THE DIFFERENCE.</p>
          <h1>
            Every good product
            <br />
            has room for
            <br />
            <span>
              one more
              <br />
              perspective.
            </span>
          </h1>
          <p>
            Join the teams and testers turning useful bug reports into better
            software. One thoughtful contribution at a time.
          </p>
        </div>
        <div className="auth-story-footer">
          <Zap size={14} /> Rewards powered by Fiber Network · CKB Testnet
        </div>
      </section>
      <section className="auth-form-side">
        <Link className="auth-back" href="/">
          <ArrowLeft size={13} />
          Back to home
        </Link>
        <form className="auth-form" onSubmit={submit}>
          <p className="eyebrow">
            {signup
              ? "LET’S BUILD SOMETHING BETTER"
              : "YOUR NEXT CONTRIBUTION STARTS HERE"}
          </p>
          <h2>{signup ? "Find your place." : "Welcome back."}</h2>
          <p>
            {signup
              ? "Create your account and choose how you want to contribute."
              : "Sign in to your workspace and pick up where you left off."}
          </p>
          {signup && (
            <>
              <span className="field-label">I’m here as a</span>
              <div
                className="role-options"
                role="group"
                aria-label="Account type"
              >
                <button
                  type="button"
                  className={`role-option ${role === "TESTER" ? "active" : ""}`}
                  aria-pressed={role === "TESTER"}
                  onClick={() => setRole("TESTER")}
                >
                  <Bug size={18} />
                  <div>
                    <strong>Independent tester</strong>
                    <span>Find bugs, earn rewards</span>
                  </div>
                </button>
                <button
                  type="button"
                  className={`role-option ${role === "TEAM" ? "active" : ""}`}
                  aria-pressed={role === "TEAM"}
                  onClick={() => setRole("TEAM")}
                >
                  <Code2 size={18} />
                  <div>
                    <strong>Software team</strong>
                    <span>Post tasks, review reports</span>
                  </div>
                </button>
              </div>
              <div className="field">
                <label htmlFor="name">
                  {role === "TEAM" ? "Your name or team name" : "Your name"}
                </label>
                <input
                  id="name"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  minLength={2}
                  maxLength={80}
                  placeholder="What should we call you?"
                />
              </div>
            </>
          )}
          <div className="field">
            <label htmlFor="email">Email address</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="you@example.com"
              maxLength={254}
            />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              autoComplete={signup ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={signup ? 10 : 1}
              maxLength={128}
              placeholder={
                signup ? "At least 10 characters" : "Enter your password"
              }
            />
          </div>
          <ErrorMessage message={error} />
          {notice && <div className="notice notice-info" role="status">{notice}</div>}
          <button className="button button-primary full" disabled={busy}>
            {busy ? <LoaderCircle size={16} className="spin" /> : null}
            {busy
              ? signup
                ? "Creating your account…"
                : "Signing in…"
              : signup
                ? "Create account"
                : "Sign in"}
            {!busy && <ArrowRight size={16} />}
          </button>
          <button type="button" className="button button-text" disabled={busy || !email} onClick={resend}>
            Send a verification code
          </button>
          <Link className="inline-link" href="/verify-email">Enter a verification code</Link>
          <p className="auth-disclaimer">
            This release runs on CKB testnet. Test CKB has no real monetary
            value.
          </p>
          <p className="auth-switch">
            {signup ? "Already have an account?" : "New to FiberBounty?"}{" "}
            <Link
              href={
                signup
                  ? `/login?next=${encodeURIComponent(next)}`
                  : `/signup?next=${encodeURIComponent(next)}`
              }
            >
              {signup ? "Sign in" : "Create an account"}{" "}
              <ArrowUpRight size={10} />
            </Link>
          </p>
        </form>
      </section>
    </main>
  );
}
