"use client";

/**
 * Colour-space dots and the light/dark button of the docs, the twin of the studio sidebar's footer.
 * They read and write the studio's own preferences (localStorage `doodl-studio-prefs`, merged, never clobbered), so the
 * choice carries between the studio and the docs. The pre-paint script (prefs-script.ts) has already put the saved
 * values on the `.dl.ds` root; this component only mirrors them into its state before the first paint.
 */

import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { Icon } from "@/components/studio/icons";
import { SPACES, type SpaceId, type ThemeMode } from "@/components/studio/types";
import { studioStorage } from "@/lib/preview-frame";

const PREFS_KEY = "doodl-studio-prefs";

function isSpace(v: unknown): v is SpaceId {
  return v === "dusk" || v === "ocean" || v === "sage";
}
function isTheme(v: unknown): v is ThemeMode {
  return v === "light" || v === "dark";
}

function readPrefs(): { theme?: ThemeMode; space?: SpaceId } {
  try {
    const p = JSON.parse(studioStorage().getItem(PREFS_KEY) ?? "{}") as { theme?: unknown; space?: unknown };
    return { theme: isTheme(p.theme) ? p.theme : undefined, space: isSpace(p.space) ? p.space : undefined };
  } catch {
    return {}; // private mode: the choice simply does not stick
  }
}

function savePrefs(patch: { theme?: ThemeMode; space?: SpaceId }): void {
  try {
    const storage = studioStorage();
    const cur = JSON.parse(storage.getItem(PREFS_KEY) ?? "{}") as object;
    storage.setItem(PREFS_KEY, JSON.stringify({ ...cur, ...patch }));
  } catch {
    /* ignore */
  }
}

export function ThemeControls(): React.ReactElement {
  const [theme, setTheme] = useState<ThemeMode>("light");
  const [space, setSpace] = useState<SpaceId>("sage");
  const ref = useRef<HTMLDivElement>(null);

  const root = (): HTMLElement | null => ref.current?.closest<HTMLElement>(".dl.ds") ?? null;

  useLayoutEffect(() => {
    const p = readPrefs();
    const el = root();
    const t = p.theme ?? (el?.getAttribute("data-theme") as ThemeMode | null) ?? "light";
    const s = p.space ?? (el?.getAttribute("data-space") as SpaceId | null) ?? "sage";
    if (isTheme(t)) setTheme(t); // eslint-disable-line react-hooks/set-state-in-effect
    if (isSpace(s)) setSpace(s);
    if (el) {
      if (isTheme(t)) el.setAttribute("data-theme", t);
      if (isSpace(s)) el.setAttribute("data-space", s);
    }
  }, []);

  const pickSpace = (s: SpaceId): void => {
    setSpace(s);
    root()?.setAttribute("data-space", s);
    savePrefs({ space: s });
  };
  const toggleTheme = (): void => {
    const n: ThemeMode = theme === "dark" ? "light" : "dark";
    setTheme(n);
    root()?.setAttribute("data-theme", n);
    savePrefs({ theme: n });
  };

  /** Radio-group keys: arrows move the choice and the focus, as in a native radio group. */
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = SPACES.findIndex((x) => x.id === space);
    const next = SPACES[(i + step + SPACES.length) % SPACES.length];
    pickSpace(next.id);
    ref.current?.querySelectorAll<HTMLButtonElement>("[role=radio]")[SPACES.indexOf(next)]?.focus();
  };

  return (
    <div className="ds-theme" ref={ref}>
      <div className="ds-dots" role="radiogroup" aria-label="Colour theme" onKeyDown={onKeyDown}>
        {SPACES.map((s) => (
          <button
            type="button"
            key={s.id}
            className="ds-dot"
            style={{ "--c": s.color } as React.CSSProperties}
            role="radio"
            aria-checked={space === s.id}
            aria-label={s.name}
            title={s.name}
            tabIndex={space === s.id ? 0 : -1}
            onClick={() => pickSpace(s.id)}
          />
        ))}
      </div>
      <button
        type="button"
        className="ds-gb"
        aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
        title={theme === "dark" ? "Light theme" : "Dark theme"}
        onClick={toggleTheme}
      >
        <Icon name={theme === "dark" ? "sun" : "moon"} />
      </button>
    </div>
  );
}

/**
 * For the home body, which sits below the studio in a root of its own: keeps that root's `data-theme` and
 * `data-space` equal to the studio's (the studio changes them on its own root, also when it picks a space by itself).
 */
export function ThemeSync(): React.ReactElement {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current?.closest<HTMLElement>(".dl.ds");
    if (!el) return;
    const studio = document.querySelector<HTMLElement>(".dl.app:not(.ds)");
    if (!studio) return;
    const copy = (): void => {
      for (const a of ["data-theme", "data-space"]) {
        const v = studio.getAttribute(a);
        if (v && el.getAttribute(a) !== v) el.setAttribute(a, v);
      }
    };
    copy();
    const mo = new MutationObserver(copy);
    mo.observe(studio, { attributes: true, attributeFilter: ["data-theme", "data-space"] });
    return () => mo.disconnect();
  }, []);
  return <i ref={ref} hidden />;
}
