import Link from "next/link";
import { ArrowLeft, Compass } from "lucide-react";
import { SiteHeader } from "@/components/core";
export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="section-width" style={{ padding: "70px 0" }}>
        <div className="empty-state">
          <span className="empty-icon">
            <Compass size={28} />
          </span>
          <h1>This page went exploring.</h1>
          <p>
            We couldn’t find that page. Head back and find your next good catch.
          </p>
          <Link className="button button-primary" href="/tasks">
            <ArrowLeft size={15} />
            Explore bounties
          </Link>
        </div>
      </main>
    </>
  );
}
