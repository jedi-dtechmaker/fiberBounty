"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import "./notifications.css";

type Notification = {
  id: string;
  message: string;
  href: string;
  createdAt: string;
  readAt: string | null;
};

type NotificationFeed = {
  notifications: Notification[];
  unreadCount: number;
};

export function Notifications() {
  const [feed, setFeed] = useState<NotificationFeed>({ notifications: [], unreadCount: 0 });
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [marking, setMarking] = useState(false);
  const container = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/notifications", { cache: "no-store" });
      if (!response.ok) throw new Error();
      setFeed(await response.json());
      setError(null);
    } catch {
      setError("Unable to load notifications. Please try again.");
    }
  }, []);

  useEffect(() => {
    void refresh();
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 30000);
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const markRead = async () => {
    setMarking(true);
    try {
      const response = await fetch("/api/notifications/read", { method: "POST" });
      if (!response.ok) throw new Error();
      await refresh();
    } catch {
      setError("Unable to mark notifications as read. Please try again.");
    } finally {
      setMarking(false);
    }
  };

  return (
    <div className="notifications" ref={container}>
      <button
        type="button"
        className="icon-button notifications-trigger"
        aria-label={`Notifications${feed.unreadCount ? `, ${feed.unreadCount} unread` : ""}`}
        aria-expanded={open}
        aria-controls="notification-panel"
        onClick={() => {
          setOpen(!open);
          if (!open) void refresh();
        }}
      >
        <Bell size={19} />
        {feed.unreadCount > 0 && <span className="notifications-count">{feed.unreadCount > 99 ? "99+" : feed.unreadCount}</span>}
      </button>
      {open && (
        <section className="notifications-panel" id="notification-panel" aria-label="Notifications">
          <div className="notifications-heading">
            <strong>Notifications</strong>
            {feed.unreadCount > 0 && (
              <button type="button" onClick={markRead} disabled={marking}>
                {marking ? "Marking…" : "Mark all as read"}
              </button>
            )}
          </div>
          {error && <p className="notifications-status" role="alert">{error}</p>}
          {!error && feed.notifications.length === 0 && (
            <p className="notifications-status">No notifications yet.</p>
          )}
          <div className="notifications-list">
            {feed.notifications.map((notification) => (
              <Link
                className={`notifications-item ${notification.readAt ? "" : "notifications-unread"}`}
                href={notification.href}
                key={notification.id}
                onClick={() => setOpen(false)}
              >
                <span>{notification.message}</span>
                <time dateTime={notification.createdAt}>
                  {new Date(notification.createdAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                </time>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
