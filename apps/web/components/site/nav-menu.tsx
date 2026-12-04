"use client";

/**
 * The menu button of the phone top bar and the logic of the slide-over: `data-nav="open"` on the `.dl.ds` root shows
 * the panel (CSS), the rest of the page goes inert while it is open, Escape or a tap on the scrim, the close button or a
 * link closes it, and the focus goes into the panel and back to the button. Above 900 px the panel is always there.
 */

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/studio/icons";

const PHONE = "(max-width: 900px)";

export function MenuButton(): React.ReactElement {
  const path = usePathname();
  const [openAt, setOpenAt] = useState<string | null>(null);
  const open = openAt === path; // a navigation closes the panel by itself
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const root = btn.current?.closest<HTMLElement>(".dl.ds");
    if (!root) return;
    const body = root.querySelector<HTMLElement>("#ds-body");
    const nav = root.querySelector<HTMLElement>("#ds-nav");
    // behind the panel: the page, the skip link and the top bar's wordmark (the menu button stays reachable)
    const behind = [body, root.querySelector<HTMLElement>(".ds-skip"), root.querySelector<HTMLElement>(".ds-top .ds-wm")];
    const setInert = (on: boolean): void => {
      for (const el of behind) if (el) el.inert = on;
    };
    const mql = window.matchMedia(PHONE);
    if (!open || !mql.matches) {
      root.removeAttribute("data-nav");
      setInert(false);
      return;
    }
    root.setAttribute("data-nav", "open");
    setInert(true);
    const first = nav?.querySelector<HTMLElement>("a[aria-current=page]") ?? nav?.querySelector<HTMLElement>("a");
    const raf = requestAnimationFrame(() => first?.focus());
    const close = (): void => setOpenAt(null);
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        close();
        btn.current?.focus();
      }
    };
    const onClick = (e: MouseEvent): void => {
      const t = e.target as Element | null;
      if (t?.closest("[data-ds-close]")) {
        close();
        btn.current?.focus(); // the scrim and the close button give the focus back to the menu button
      } else if (t?.closest("#ds-nav a")) close(); // a link navigates; the new page takes the focus
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick);
    mql.addEventListener("change", close);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick);
      mql.removeEventListener("change", close);
      root.removeAttribute("data-nav");
      setInert(false);
    };
  }, [open]);

  return (
    <button
      ref={btn}
      type="button"
      className="ds-gb ds-menu"
      aria-label="Menu"
      aria-expanded={open}
      aria-controls="ds-nav"
      onClick={() => setOpenAt(open ? null : path)}
    >
      <Icon name="list" />
    </button>
  );
}
