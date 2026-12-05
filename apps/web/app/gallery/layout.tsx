import type { Metadata } from "next";

// robots.txt must not block these pages, or the noindex tag can't be read (see app/robots.ts).
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function Layout({ children }: { children: React.ReactNode }): React.ReactNode {
  return children;
}
