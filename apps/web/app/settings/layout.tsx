import type { Metadata } from "next";

// A page of a visitor's own drawings, settings or an internal demo: robots.txt keeps crawlers out, and this tag removes it from the index too.
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default function Layout({ children }: { children: React.ReactNode }): React.ReactNode {
  return children;
}
