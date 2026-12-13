import type { Metadata } from "next";
import { SessionProvider } from "@/components/core";
import "./globals.css";

export const metadata: Metadata = {
  icons: { icon: "/icon.svg" },
  title: {
    default: "FiberBounty — Better software. Rewarded curiosity.",
    template: "%s · FiberBounty",
  },
  description:
    "Connect software teams with curious testers. Submit useful bug reports and receive rewards through Fiber Network on CKB testnet.",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <SessionProvider>{children}</SessionProvider>
      </body>
    </html>
  );
}
