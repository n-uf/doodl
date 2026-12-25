/**
 * The idle loader: what stands in for the overlay until the notes are wanted. It is behind `mountLazy` (`lazy.ts`, which
 * gets the overlay with `import()`) and `doodl-notes.loader.js` (`loader.ts`, which gets it with a script tag).
 *
 * While idle there is one button on the page, "Notes", where the bar will be. Nothing is asked of the network until:
 * - the address has a link of ours (`#doodl=` is taken off it at once, before a router reads it, and handed to the overlay;
 *   `#doodl-<add-on>=` is left for its add-on);
 * - this path has notes in storage, now or after a route change;
 * - the button or the toggle key is pressed, or the page calls `load()` or `importNotes()`.
 * (A mouse over the button, or the focus on it, asks for the code ahead of the press, and runs nothing.)
 *
 * What decides all this is the overlay's own code, in files that need neither the drawing engine nor the notes' reader:
 * `fragment.ts`, `storage-key.ts`, `editable-guard.ts`, `key-combo.ts`, `path-watch.ts` and `settings.ts`.
 */

import type { NotesAddon } from "./addons";
import { attrs, el } from "./dom";
import { isEditable } from "./editable-guard";
import { hasNotesFragment, readAddonFragment, takeFragment } from "./fragment";
import { HANDOFF } from "./handoff";
import type { Handoff, WithHandoff } from "./handoff";
import { penIcon } from "./icon-pen";
import { DEFAULT_TOGGLE_KEY, matches, parseCombo } from "./key-combo";
import { LAZY_CSS } from "./lazy-css";
import { createNotesDocument } from "./notes";
import type { NotesDocument } from "./notes";
import { checkDocument, currentOverlay } from "./overlay-state";
import type { ImportResult, MountOptions, NotesOverlay } from "./overlay-state";
import { watchPath } from "./path-watch";
import { homeSpot, loadSettings } from "./settings";
import { hasStoredNotes, pagePath } from "./storage-key";
import { ariaKeys, comboLabel, isApple } from "./ui";

/** `mount()`'s options, and what only the idle loader needs. */
export interface LazyMountOptions extends MountOptions {
  /** The nonce of the page's Content-Security-Policy, for the style element of a browser without constructed style sheets. */
  nonce?: string;
}

/** The handle while the notes may not have loaded. Once they have, it has everything of `NotesOverlay` too. */
export interface LazyNotesOverlay {
  /** The element the button lives in; once the notes have loaded, theirs. */
  readonly host: HTMLElement;
  /** Resolves when the notes have loaded, whatever asked for them. It waits as long as that takes, and never rejects. */
  readonly ready: Promise<NotesOverlay>;
  isLoaded(): boolean;
  /** Load the notes now. One load at a time: calls meanwhile get the same promise. It rejects when loading failed (the next call tries again) or after `unmount()`. */
  load(): Promise<NotesOverlay>;
  /** Add an add-on: now, or in this order once the notes have loaded. Returns what takes it off again, before that too. */
  use(addon: NotesAddon): () => void;
  /** Take everything off the page. A load that is under way puts nothing on it any more. */
  unmount(): void;
  /** The notes of the current path; a document without notes until they have loaded. */
  getDocument(): NotesDocument;
  /** The agent brief; empty until the notes have loaded. */
  getBrief(): string;
  /** Add the notes of a notes file, given as its text or as a document. Loads the notes first if need be, and then answers with a promise. */
  importNotes(input: string | NotesDocument): Promise<ImportResult> | ImportResult;
}

export type Mount = (options?: MountOptions) => NotesOverlay;

/** Where the overlay's code comes from. */
export interface LazyRuntime {
  /** Get the overlay's `mount`. Asked again after it failed. */
  load(): Promise<Mount>;
  /** Get the code ahead of time, without running into an error. */
  warm(): void;
  /** Take what these two put on the page off it. */
  destroy?(): void;
}

/** One idle loader per page, whatever loaded it (as `CURRENT` in `overlay-state.ts`). */
const LAZY = Symbol.for("doodl-notes.lazy");
type WindowWithLazy = Window & { [LAZY]?: LazyNotesOverlay | undefined };

const GONE = "doodl-notes: unmounted.";
const FAILED = "The notes could not be loaded.";

interface Queued {
  addon: NotesAddon;
  /** Taken off again. */
  gone: boolean;
  off?: () => void;
}

export function createLazy(options: LazyMountOptions, runtime: LazyRuntime): LazyNotesOverlay {
  const page = window as WindowWithLazy;
  const before = page[LAZY];
  if (before?.host.isConnected) {
    for (const addon of options.addons ?? []) before.use(addon);
    return before;
  }
  // (Its host was removed by something other than `unmount()`: let go of what it holds.)
  before?.unmount();
  checkDocument(options);

  // ── A link in the address: before anything else, and before the page's router ──
  let fragment: { payload: string; path: string } | undefined;
  let addonFragment: Handoff["addonFragment"];
  /** Is there a link of ours? What is the overlay's is taken off the address. */
  function takeLink(): boolean {
    if (!hasNotesFragment()) return false;
    const payload = takeFragment();
    if (payload !== undefined) fragment = { payload, path: pagePath(window.location) };
    addonFragment = readAddonFragment() ?? addonFragment;
    return true;
  }
  const linked = takeLink();

  const { nonce, addons, ...mounting } = options;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const settings = loadSettings();

  // ── The button ──
  const host = el("doodl-notes");
  const root = host.attachShadow({ mode: "open" });
  try {
    const sheet = new window.CSSStyleSheet();
    sheet.replaceSync(LAZY_CSS);
    root.adoptedStyleSheets = [sheet];
  } catch {
    const style = el("style");
    if (nonce) style.setAttribute("nonce", nonce);
    style.textContent = LAZY_CSS;
    root.append(style);
  }
  // (The look the overlay will have: the person's choice, else the site's, else the system's.)
  const systemDark = window.matchMedia?.("(prefers-color-scheme: dark)");
  const syncTheme = (): void => {
    const site = options.theme === "dark" ? true : options.theme === "light" ? false : undefined;
    host.setAttribute("data-doodl-theme", (settings.dark ?? site ?? systemDark?.matches) ? "dark" : "light");
  };
  syncTheme();
  systemDark?.addEventListener?.("change", syncTheme, { signal });

  const toggleKey = options.keys === false || settings.keys === false ? false : (options.toggleKey ?? DEFAULT_TOGGLE_KEY);
  const pill = attrs(el<HTMLButtonElement>("button", { type: "button", className: "pill", hidden: options.launcher === false }), {
    title: toggleKey ? `Notes (${comboLabel(toggleKey, isApple())} to add one)` : "Notes",
    "aria-keyshortcuts": toggleKey ? ariaKeys(toggleKey) : null,
  });
  pill.append(penIcon(), "Notes");
  /** What went wrong, read out as it is filled. */
  const problem = attrs(el("div", { className: "problem" }), { role: "alert" });
  const corner = el("div", { className: "corner" }, pill, problem);
  // (Where the bar will be: the corner, and the distance from its two edges.)
  const spot = settings.dock ?? homeSpot(options.position);
  corner.classList.add(...spot.corner.split("-"), ...("mid" in spot ? ["mid"] : []));
  corner.style.setProperty("--dx", `${spot.dx}px`);
  corner.style.setProperty("--dy", `${spot.dy}px`);
  root.append(corner);

  const run = (): void => void load().catch(() => {});
  pill.addEventListener("click", run);
  pill.addEventListener("focus", () => runtime.warm());
  pill.addEventListener("pointerenter", (event) => {
    if (event.pointerType === "mouse" || window.matchMedia?.("(pointer: fine)").matches) runtime.warm();
  });

  // ── The toggle key: under the overlay's own rule, and it does what it does there once the notes have loaded ──
  let adding = false;
  if (toggleKey) {
    const combo = parseCombo(toggleKey);
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.repeat || !matches(event, combo) || isEditable(event.composedPath()[0], false)) return;
        event.preventDefault();
        event.stopPropagation();
        adding = !adding;
        run();
      },
      { capture: true, signal },
    );
  }

  // ── Loading: one at a time ──
  let overlay: NotesOverlay | undefined;
  let unmounted = false;
  let loading: Promise<NotesOverlay> | undefined;
  let settle!: (overlay: NotesOverlay) => void;
  const ready = new Promise<NotesOverlay>((resolve) => (settle = resolve));
  const queue: Queued[] = (addons ?? []).map((addon) => ({ addon, gone: false }));
  let replayed = false;

  function load(): Promise<NotesOverlay> {
    if (unmounted) {
      const gone = Promise.reject<NotesOverlay>(new Error(GONE));
      gone.catch(() => {});
      return gone;
    }
    if (loading) return loading;
    say();
    pill.setAttribute("aria-busy", "true");
    const attempt = fetchAndMount();
    loading = attempt;
    // (Handled here for whoever does not: a page that only says `load()` gets no "unhandled rejection". This runs before what
    // the caller put on the promise, so a call from there is a new try.)
    attempt.catch((error: unknown) => {
      loading = undefined;
      if (unmounted) return;
      adding = false;
      pill.removeAttribute("aria-busy");
      console.error("doodl-notes: could not load the notes.", error);
      say(FAILED);
    });
    return attempt;
  }

  async function fetchAndMount(): Promise<NotesOverlay> {
    const mount = await runtime.load();
    if (unmounted) throw new Error(GONE);
    const handoff: Handoff = {
      // (A link's notes are for the route it opened, as in the overlay.)
      ...(fragment?.path === pagePath(window.location) ? { fragment: fragment.payload } : {}),
      ...(addonFragment ? { addonFragment } : {}),
      ...(nonce ? { nonce } : {}),
    };
    const focused = root.activeElement !== null;
    const made = mount({ ...mounting, [HANDOFF]: handoff } as WithHandoff);
    overlay = made;
    stop();
    host.remove();
    const part = (selector: string): HTMLElement | null | undefined => made.host.shadowRoot?.querySelector<HTMLElement>(selector);
    // (The bar comes in as the button goes. Not the host: its style is all `!important`, which an animation does not win over.)
    if (!pill.hidden && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) part(".dock")?.animate?.({ opacity: [0, 1] }, 160);
    // The handle is the overlay's from here on, in place: whoever has it goes on with it. (What differs stays the loader's.)
    const { unmount: _unmount, use: _use, importNotes: _import, ...rest } = Object.getOwnPropertyDescriptors(made);
    Object.defineProperties(lazy, rest);
    // (An add-on that puts on another while it is put on: that one is at the end of the queue, and has its turn.)
    for (const entry of queue) if (!entry.gone && !unmounted) putOn(entry);
    replayed = true;
    if (unmounted) throw new Error(GONE);
    if (adding && !made.adding) made.toggle();
    else if (focused) part(".launcher")?.focus({ preventScroll: true });
    settle(made);
    return made;
  }

  function putOn(entry: Queued): void {
    try {
      entry.off = overlay!.use(entry.addon);
      if (entry.gone) entry.off();
    } catch (error) {
      // (One that is refused does not keep the others, or the notes, from the page.)
      console.error(error);
    }
  }

  /** Say what went wrong, with a button to try again; nothing when it is a new try. */
  function say(text?: string): void {
    const focused = problem.contains(root.activeElement);
    problem.replaceChildren();
    if (focused) pill.focus({ preventScroll: true });
    if (text) problem.append(el("span", { textContent: text }), el<HTMLButtonElement>("button", { type: "button", textContent: "Try again", onclick: run }));
  }

  // ── What the page does meanwhile ──
  // (Before the path is read: a link of ours is no part of a hash route.)
  for (const type of ["popstate", "hashchange"]) window.addEventListener(type, () => void (takeLink() && run()), { signal });
  const stopWatching = watchPath((path) => {
    if (hasStoredNotes(path)) run();
  });
  /** The button goes, and all that is listened to. */
  function stop(): void {
    lifetime.abort();
    stopWatching();
  }

  const lazy: LazyNotesOverlay = {
    host,
    ready,
    isLoaded: () => overlay !== undefined && !unmounted,
    load,
    use(addon) {
      if (unmounted) return () => {};
      if (replayed) return overlay!.use(addon);
      const entry: Queued = { addon, gone: false };
      queue.push(entry);
      return () => {
        if (entry.gone) return;
        entry.gone = true;
        entry.off?.();
      };
    },
    unmount() {
      if (unmounted) return;
      unmounted = true;
      stop();
      host.remove();
      if (page[LAZY] === lazy) page[LAZY] = undefined;
      runtime.destroy?.();
      overlay?.unmount();
    },
    getDocument: () => createNotesDocument({ url: window.location.href, ...(document.title ? { title: document.title } : {}) }),
    getBrief: () => "",
    importNotes(input) {
      const text = typeof input === "string" ? input : JSON.stringify(input);
      const gone: ImportResult = { ok: false, added: 0, message: "Unmounted." };
      if (unmounted) return gone;
      if (overlay) return overlay.importNotes(text);
      return load().then(
        (made) => made.importNotes(text),
        (error: unknown) => {
          if (unmounted) return gone;
          throw error;
        },
      );
    },
  };
  page[LAZY] = lazy;
  document.documentElement.append(host);
  // (An overlay that is on the page already is taken as it is: the button would be a second one.)
  if (linked || hasStoredNotes() || currentOverlay()) run();
  return lazy;
}
