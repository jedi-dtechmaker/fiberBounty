"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { api, date, ErrorMessage, Loading, WorkspaceShell } from "@/components/core";
import { Avatar } from "@/components/avatar";

type Profile = { id: string; name: string; createdAt: string; walletAddress: string | null };

export default function ProfilePage() {
  const { id } = useParams<{ id: string }>();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api<{ profile: Profile }>(`/api/profiles/${id}`)
      .then((data) => { if (active) setProfile(data.profile); })
      .catch((err) => { if (active) setError(err.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id]);

  return (
    <WorkspaceShell>
      <Link className="back-link" href="/tasks"><ArrowLeft size={13} />Back to bounties</Link>
      <ErrorMessage message={error} />
      {loading ? <Loading label="Opening profile…" /> : profile && (
        <div className="detail-heading">
          <Avatar userId={profile.id} className="avatar-profile" />
          <h1>{profile.name}</h1>
          <div className="detail-meta">Team · Joined {date(profile.createdAt)}</div>
          <section className="detail-section">
            <h2>CKB testnet wallet</h2>
            {profile.walletAddress ? <p className="word-break">{profile.walletAddress}</p> : <p>No public wallet connected.</p>}
            <p>Wallet ownership and available funds have not been verified. A wallet address does not secure a bounty reward.</p>
          </section>
        </div>
      )}
    </WorkspaceShell>
  );
}
