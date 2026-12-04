"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** One entry of the navigation; marks itself `aria-current="page"` on its own route. Still rendered in the server HTML. */
export function NavLink({ href, children }: { href: string; children: ReactNode }): React.ReactElement {
  const path = usePathname() ?? "";
  const here = path.length > 1 ? path.replace(/\/$/, "") : path;
  return (
    <Link
      href={href}
      className="ds-nav-link"
      aria-current={here === href ? "page" : undefined}
      // the home carries the whole studio: no prefetch from a docs page
      prefetch={href === "/" ? false : undefined}
    >
      {children}
    </Link>
  );
}
