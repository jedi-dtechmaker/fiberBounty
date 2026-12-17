"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { api, Brand, ErrorMessage } from "@/components/core";

export default function VerifyEmailPage() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setEmail(sessionStorage.getItem("verificationEmail") || "");
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/verify-email", { method: "POST", body: JSON.stringify({ email, code, password }) });
      setPassword("");
      setCode("");
      sessionStorage.removeItem("verificationEmail");
      setVerified(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api("/api/auth/resend-verification", { method: "POST", body: JSON.stringify({ email }) });
      setNotice("If this email belongs to an unverified account, a new code has been sent.");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-form-side">
        <Brand />
        <form className="auth-form" onSubmit={submit}>
          <h2>{verified ? "Email verified." : "Verify your email."}</h2>
          {verified ? <p>Your account is ready. <Link className="inline-link" href="/login">Sign in</Link>.</p> : <>
            <p>Enter the six-digit code sent to your email and the password you chose when signing up. The code expires in 10 minutes.</p>
            <div className="field"><label htmlFor="email">Email address</label><input id="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} /></div>
            <div className="field"><label htmlFor="code">Verification code</label><input id="code" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={(event) => setCode(event.target.value)} /></div>
            <div className="field"><label htmlFor="password">Password</label><input id="password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></div>
            <ErrorMessage message={error} />
            {notice && <div className="notice notice-info" role="status">{notice}</div>}
            <button className="button button-primary full" disabled={busy}>{busy ? "Please wait…" : "Verify email"}</button>
            <button type="button" className="button button-text" disabled={busy || !email} onClick={resend}>Resend verification code</button>
            <Link className="inline-link" href="/login">Back to sign in</Link>
          </>}
        </form>
      </section>
    </main>
  );
}
