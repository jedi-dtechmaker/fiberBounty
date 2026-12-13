"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { api, Brand, ErrorMessage } from "@/components/core";

export default function VerifyEmailPage() {
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setToken(window.location.hash.slice(1));
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/verify-email", { method: "POST", body: JSON.stringify({ token, password }) });
      setPassword("");
      setToken("");
      setVerified(true);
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
            <p>Enter the password you chose when creating your account to confirm your email address.</p>
            <div className="field"><label htmlFor="password">Password</label><input id="password" type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} /></div>
            <ErrorMessage message={error} />
            <button className="button button-primary full" disabled={busy || !token}>{busy ? "Verifying…" : "Verify email"}</button>
            {!token && <p>Verification link missing. Request another from the sign-in page.</p>}
            <Link className="inline-link" href="/login">Back to sign in</Link>
          </>}
        </form>
      </section>
    </main>
  );
}
