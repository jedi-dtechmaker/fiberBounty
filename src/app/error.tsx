"use client";
import { ErrorMessage } from "@/components/core";
export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="section-width" style={{ padding: "70px 0" }}>
      <h1>Something interrupted this page.</h1>
      <ErrorMessage message="We couldn’t finish loading. Please try again." />
      <button className="button button-primary" onClick={reset}>
        Try again
      </button>
    </main>
  );
}
