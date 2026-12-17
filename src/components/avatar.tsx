import Image from "next/image";

export function Avatar({ userId, className = "" }: { userId: string; className?: string }) {
  let hash = 2166136261;
  for (const character of userId) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  }
  const avatarNumber = (hash >>> 0) % 5 + 1;

  return (
    <span className={`avatar ${className}`} aria-hidden="true">
      <Image src={`/avatars/3d_${avatarNumber}.png`} alt="" width={200} height={200} className="avatar-image" />
    </span>
  );
}
