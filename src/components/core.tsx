"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Bug,
  Check,
  ChevronDown,
  CircleHelp,
  Compass,
  FileText,
  LayoutDashboard,
  LoaderCircle,
  LogOut,
  Plus,
  Radio,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import type { FiberStatus, Task, User } from "@/lib/types";
import { Avatar } from "./avatar";
import { JoyIDWallet } from "./joyid-wallet";
import { Notifications } from "./notifications";

export async function api<T>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData))
    headers.set("Content-Type", "application/json");
  const response = await fetch(url, { ...options, headers, cache: "no-store" });
  const data = await response
    .json()
    .catch(() => ({
      error: "The server could not complete that request. Please try again.",
    }));
  if (!response.ok)
    throw new Error(data.error || "Something went wrong. Please try again.");
  return data as T;
}
const Session = createContext<{
  user: User | null;
  loading: boolean;
  refresh: () => Promise<void>;
}>({ user: null, loading: true, refresh: async () => {} });
export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = async () => {
    try {
      setUser((await api<{ user: User | null }>("/api/session")).user);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    refresh().catch(() => setUser(null));
  }, []);
  return (
    <Session.Provider value={{ user, loading, refresh }}>
      {children}
    </Session.Provider>
  );
}
export const useSession = () => useContext(Session);
export function Brand({ light = false }: { light?: boolean }) {
  return (
    <Link
      className={`brand ${light ? "brand-light" : ""}`}
      href="/"
      aria-label="FiberBounty home"
    >
      <span className="brand-mark">
        <Bug size={20} strokeWidth={2.2} />
      </span>
      <span>
        fiber<span className="brand-bold">bounty</span>
        <span className="brand-dot">.</span>
      </span>
    </Link>
  );
}
export function SiteHeader() {
  const { user } = useSession();
  return (
    <header className="site-header">
      <div className="site-nav">
        <Brand />
        <nav aria-label="Main navigation">
          <Link href="/tasks">Explore bounties</Link>
          <a className="desktop-link" href="/#how-it-works">
            How it works
          </a>
          <span className="testnet-pill">
            <span /> CKB Testnet
          </span>
        </nav>
        <div className="nav-actions">
          {user ? (
            <>
              <Notifications key={user.id} />
              <Link className="button button-small button-dark" href="/dashboard">
                Your workspace <ArrowUpRight size={15} />
              </Link>
            </>
          ) : (
            <>
              <Link className="login-link" href="/login">
                Log in
              </Link>
              <Link className="button button-small button-dark" href="/signup">
                Get started <ArrowUpRight size={15} />
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
export function Loading({
  label = "Loading your workspace…",
}: {
  label?: string;
}) {
  return (
    <div className="loading-state" role="status">
      <LoaderCircle className="spin" size={25} />
      <p>{label}</p>
    </div>
  );
}
export function ErrorMessage({ message }: { message: string | null }) {
  return message ? (
    <div className="notice notice-error" role="alert">
      <CircleHelp size={17} />
      <span>{message}</span>
    </div>
  ) : null;
}
export function EmptyState({
  title,
  description,
  href,
  label,
}: {
  title: string;
  description: string;
  href?: string;
  label?: string;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <Compass size={28} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {href && (
        <Link className="button button-primary" href={href}>
          {label}
          <ArrowRight size={16} />
        </Link>
      )}
    </div>
  );
}
export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "green" | "blue" | "amber" | "red";
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}
export function PriorityBadge({ priority }: { priority: Task["priority"] }) {
  return (
    <Badge tone={priority === "HIGH" ? "red" : priority === "LOW" ? "green" : "amber"}>
      {priority === "HIGH" ? "High" : priority === "LOW" ? "Low" : "Medium"} priority
    </Badge>
  );
}
export function amount(value: string) {
  return value.includes(".")
    ? value.replace(/0+$/, "").replace(/\.$/, "")
    : value;
}
export function date(value: string) {
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}
export function RequireAuth({
  children,
  role,
}: {
  children: ReactNode;
  role?: "TEAM" | "TESTER";
}) {
  const { user, loading } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (!loading && !user)
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [user, loading, router, pathname]);
  if (loading || !user) return <Loading />;
  if (role && user.role !== role)
    return (
      <EmptyState
        title={`This page is for ${role === "TEAM" ? "software teams" : "testers"}`}
        description="Visit your workspace to see the actions available for your account."
        href="/dashboard"
        label="Go to workspace"
      />
    );
  return children;
}
export function WorkspaceShell({ children }: { children: ReactNode }) {
  const { user, loading, refresh } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const [mobile, setMobile] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [fiber, setFiber] = useState<FiberStatus | null>(null);
  useEffect(() => {
    if (user)
      api<FiberStatus>("/api/fiber/status")
        .then(setFiber)
        .catch(() => setFiber(null));
  }, [user]);
  const logout = async () => {
    try {
      await api("/api/auth/logout", { method: "POST" });
      if (user) sessionStorage.removeItem(`fiberbounty_joyid_${user.id}`);
      await refresh();
      router.push("/");
    } catch (e) {
      setLogoutError((e as Error).message);
    }
  };
  return (
    <div className="workspace">
      <aside className={`sidebar ${mobile ? "sidebar-open" : ""}`}>
        <div className="sidebar-brand">
          <Brand />
          <button
            className="icon-button mobile-only"
            onClick={() => setMobile(false)}
            aria-label="Close navigation"
          >
            <X size={20} />
          </button>
        </div>
        <div className="workspace-selector">
          {user ? <Avatar userId={user.id} /> : <span className="avatar">F</span>}
          <div>
            <strong>
              {user
                ? user.role === "TEAM"
                  ? "Team workspace"
                  : "Tester workspace"
                : "Welcome to FiberBounty"}
            </strong>
            <span>{user?.name || "Find your next opportunity"}</span>
          </div>
          <ChevronDown size={14} />
        </div>
        <p className="nav-label">WORKSPACE</p>
        <nav className="side-nav" aria-label="Workspace navigation">
          <Link
            className={pathname === "/dashboard" ? "active" : ""}
            href="/dashboard"
          >
            <LayoutDashboard size={18} />
            Overview
          </Link>
          <Link
            className={
              pathname.startsWith("/tasks") && pathname != "/tasks/new"
                ? "active"
                : ""
            }
            href="/tasks"
          >
            <Compass size={18} />
            Explore bounties
          </Link>
          {user?.role === "TEAM" && (
            <Link
              className={pathname === "/tasks/new" ? "active" : ""}
              href="/tasks/new"
            >
              <Plus size={18} />
              Post a bounty
            </Link>
          )}
          {user?.moderatorAuthorized && (
            <Link className={pathname === "/moderation" ? "active" : ""} href="/moderation">
              <ShieldCheck size={18} /> Appeals
            </Link>
          )}
        </nav>
        <div className="sidebar-bottom">
          {user && <JoyIDWallet userId={user.id} role={user.role} />}
          <div className="network-card">
            <div>
              <Radio size={15} />
              <strong>Fiber Network</strong>
              <span
                className={`status-dot ${fiber?.connected ? "online" : ""}`}
              />
            </div>
            <p>
              {fiber?.connected
                ? "Connected to CKB testnet"
                : fiber?.configured
                  ? "Connection unavailable"
                  : "Testnet payments"}
            </p>
            <span>Rewards use test CKB.</span>
          </div>
          <Link className="sidebar-help" href="/#how-it-works">
            <CircleHelp size={16} />
            How FiberBounty works
            <ArrowUpRight size={14} />
          </Link>
          {user ? (
            <div className="profile">
              <Avatar userId={user.id} className="avatar-small" />
              <div>
                <strong>{user.name}</strong>
                <span>
                  {user.role === "TEAM"
                    ? "Software team"
                    : "Independent tester"}
                </span>
              </div>
              <button
                className="icon-button"
                onClick={logout}
                aria-label="Log out"
              >
                <LogOut size={17} />
              </button>
            </div>
          ) : (
            !loading && (
              <Link className="button button-primary full" href="/signup">
                Create an account
                <ArrowRight size={16} />
              </Link>
            )
          )}
          <ErrorMessage message={logoutError} />
        </div>
      </aside>
      {mobile && (
        <button
          className="sidebar-backdrop"
          onClick={() => setMobile(false)}
          aria-label="Close navigation"
        />
      )}
      <div className="workspace-main">
        <header className="workspace-header">
          <button
            className="icon-button mobile-only"
            onClick={() => setMobile(true)}
            aria-label="Open navigation"
          >
            <LayoutDashboard size={20} />
          </button>
          <div className="breadcrumb">
            Workspace <span>/</span>{" "}
            <strong>
              {pathname === "/dashboard"
                ? "Overview"
                : pathname === "/tasks/new"
                  ? "New bounty"
                  : pathname.startsWith("/reports/")
                    ? "Report details"
                    : pathname.startsWith("/tasks/")
                      ? "Bounty details"
                      : "Explore bounties"}
            </strong>
          </div>
          <div className="header-right">
            <span className="testnet-pill">
              <span /> CKB Testnet
            </span>
            {user && <Notifications key={user.id} />}
            <Link href="/" className="icon-button" aria-label="Visit website">
              <ArrowUpRight size={18} />
            </Link>
          </div>
        </header>
        <main className="workspace-content">{children}</main>
        <footer className="workspace-footer">
          <span>Good work deserves a reward.</span>
          <span>
            Powered by <Zap size={12} /> Fiber Network
          </span>
        </footer>
      </div>
    </div>
  );
}
export function TaskCard({ task }: { task: Task }) {
  return (
    <Link className="task-card" href={`/tasks/${task.id}`}>
      <div className="task-card-top">
        <div className="task-card-owner">
          <Avatar userId={task.ownerId} className="avatar-card" />
          <span>Posted by <strong>{task.ownerName}</strong></span>
        </div>
        <Badge tone="blue">
          {task.platform === "WEB"
            ? "Web app"
            : task.platform === "MOBILE"
              ? "Mobile"
              : task.platform === "DESKTOP"
                ? "Desktop"
                : "API"}
        </Badge>
      </div>
      <p className="task-product">{task.productName}</p>
      <h3>{task.title}</h3>
      <div className="task-priority"><PriorityBadge priority={task.priority} /></div>
      <p className="task-description">{task.description}</p>
      <p className="task-description">Reward funding not secured</p>
      <div className="task-card-meta">
        <span>
          <FileText size={14} />
          {Math.max(0, task.maxAccepted - task.acceptedCount)} reward slots left
        </span>
        <span>{task.reviewDays}-day review</span>
      </div>
      <div className="task-card-bottom">
        <div>
          <strong>
            {amount(task.reward)} <span>test CKB</span>
          </strong>
          <p>per accepted report</p>
        </div>
        <span className="task-card-arrow">
          <ArrowUpRight size={19} />
        </span>
      </div>
    </Link>
  );
}
export function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}
export function FiberNotice({ status }: { status: FiberStatus | null }) {
  if (!status) return null;
  if (status.connected && status.payerAuthorized)
    return (
      <div className="notice notice-success">
        <ShieldCheck size={17} />
        <span>
          Your team’s payment connection is ready. Rewards are sent in test CKB.
        </span>
      </div>
    );
  return (
    <div className="notice notice-info">
      <Wallet size={18} />
      <div>
        <strong>
          {!status.configured
            ? "Payments need setup"
            : !status.connected
              ? "Payment connection unavailable"
              : !status.payerAuthorized
                ? "Payout access is not enabled"
                : "Fiber connection ready"}
        </strong>
        <p>
          {!status.configured
            ? "The workspace operator needs to connect a Fiber testnet payer before rewards can be sent."
            : !status.connected
              ? "Your configured Fiber node could not be reached. An operator needs to restore the connection before you pay."
              : !status.payerAuthorized
                ? "A workspace operator must authorize your team to use the connected payer. You can still post bounties and review reports."
                : "Ready for testnet payments."}
        </p>
      </div>
    </div>
  );
}
