"use client";

import { connect, initConfig } from "@joyid/ckb";
import { useEffect, useState } from "react";
import { Link, LogOut, Unlink, Wallet } from "lucide-react";

async function walletRequest(method: string, address?: string | null) {
  const response = await fetch("/api/wallet", {
    method,
    ...(method === "POST" ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ address }) } : {}),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Could not update wallet.");
  return result as { address?: string | null };
}

export function JoyIDWallet({ userId, role }: { userId: string; role: "TEAM" | "TESTER" }) {
  const [address, setAddress] = useState<string | null>(null);
  const [publicAddress, setPublicAddress] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const storageKey = `fiberbounty_joyid_${userId}`;

  useEffect(() => {
    let active = true;
    setAddress(sessionStorage.getItem(storageKey));
    if (role === "TEAM") walletRequest("GET")
      .then((result) => { if (active) setPublicAddress(result.address ?? null); })
      .catch(() => { if (active) setError("Could not load your public wallet."); });
    return () => { active = false; };
  }, [storageKey, role]);

  async function connectWallet() {
    setBusy(true);
    setError(null);
    try {
      initConfig({ name: "FiberBounty", logo: new URL("/icon.svg", window.location.origin).href, joyidAppURL: "https://testnet.joyid.dev" });
      const result = await connect();
      if (!result.address.startsWith("ckt1")) throw new Error("Connect a CKB testnet wallet.");
      sessionStorage.setItem(storageKey, result.address);
      setAddress(result.address);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not connect JoyID.");
    } finally {
      setBusy(false);
    }
  }

  async function publish(value: string | null) {
    setBusy(true);
    setError(null);
    try {
      await walletRequest("POST", value);
      setPublicAddress(value);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update your public wallet.");
    } finally {
      setBusy(false);
    }
  }

  function disconnect() {
    sessionStorage.removeItem(storageKey);
    setAddress(null);
    setError(null);
  }

  return (
    <div className="network-card joyid-card">
      <div><Wallet size={15} /><strong>JoyID wallet</strong></div>
      {address ? <>
        <p title={address}>{address.slice(0, 12)}…{address.slice(-8)}</p>
        <button type="button" className="joyid-action" onClick={disconnect}><LogOut size={13} aria-hidden="true" />Disconnect</button>
      </> : <>
        <p>Connect your CKB testnet wallet.</p>
        <button type="button" className="joyid-action" onClick={connectWallet} disabled={busy}><Wallet size={13} aria-hidden="true" />{busy ? "Connecting…" : "Connect JoyID"}</button>
      </>}
      {role === "TEAM" && <>
        {publicAddress && <p className="word-break">Public address: {publicAddress}</p>}
        {address && address !== publicAddress && <button type="button" className="joyid-action" disabled={busy} onClick={() => publish(address)}><Link size={13} aria-hidden="true" />Publish address on profile</button>}
        {publicAddress && <button type="button" className="joyid-action" disabled={busy} onClick={() => publish(null)}><Unlink size={13} aria-hidden="true" />Remove public address</button>}
        <span>Public addresses are unverified and do not secure bounty rewards.</span>
      </>}
      <span>Fiber rewards still require a Fiber invoice.</span>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
