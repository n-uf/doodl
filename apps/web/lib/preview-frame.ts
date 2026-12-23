/**
 * The framed copy of the site: the home page inside the phone view's frame (components/studio/phone-stage.tsx). It has
 * the same origin as the desktop page around it, so it must not write what that page remembers: its writes stay in
 * memory for the visit. It loads no analytics, never shows the small phone and follows the desktop's theme and colour.
 */

/** The frame's name: a window keeps it while the visitor follows links inside the frame. */
export const PREVIEW_FRAME_NAME = "doodl-phone-preview";
/** What the frame loads. */
export const PREVIEW_FRAME_SRC = "/?preview=phone";

/**
 * A framed copy is a frame with our name or our marker, in a page of our own. Any site that may embed this one can give
 * its frame the name or the marker, and there they mean nothing; nor does a hand-typed `?preview=phone` at top level.
 */
export function isPreviewFrame(win: { inOwnPage: boolean; name: string; search: string }): boolean {
  return win.inOwnPage && (win.name === PREVIEW_FRAME_NAME || new URLSearchParams(win.search).get("preview") === "phone");
}

/** The page around this one has the same origin. A window tells its frame element to nobody else (null, or it throws). */
export function hasOwnParent(win: { readonly frameElement: unknown }): boolean {
  try {
    return win.frameElement != null;
  } catch {
    return false;
  }
}

export function inPreviewFrame(): boolean {
  if (typeof window === "undefined") return false;
  return isPreviewFrame({ inOwnPage: hasOwnParent(window), name: window.name, search: window.location.search });
}

export type StudioStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Reads fall through to `base` until this visit has written or removed the key; `base` is never written. */
export function visitStorage(base: () => StudioStorage): StudioStorage {
  const own = new Map<string, string | null>();
  return {
    getItem: (key) => (own.has(key) ? (own.get(key) ?? null) : base().getItem(key)),
    setItem: (key, value) => {
      own.set(key, String(value));
    },
    removeItem: (key) => {
      own.set(key, null);
    },
  };
}

let visit: StudioStorage | null = null;

/** Where the site keeps its preferences, layout and drawings. Call it inside the same `try` as the read or write. */
export function studioStorage(): StudioStorage {
  if (!inPreviewFrame()) return window.localStorage;
  visit ??= visitStorage(() => window.localStorage);
  return visit;
}

export interface Look {
  theme?: "light" | "dark";
  space?: "dusk" | "ocean" | "sage";
}

/** The theme and colour among the named attributes of a studio root; anything else is left out. */
export function lookFrom(source: { getAttribute: (name: string) => string | null }, names: readonly (string | null)[]): Look {
  const look: Look = {};
  if (names.includes("data-theme")) {
    const theme = source.getAttribute("data-theme");
    if (theme === "light" || theme === "dark") look.theme = theme;
  }
  if (names.includes("data-space")) {
    const space = source.getAttribute("data-space");
    if (space === "dusk" || space === "ocean" || space === "sage") look.space = space;
  }
  return look;
}

/**
 * In the framed copy: take the desktop studio's current theme and colour, then each change of them (the copy's own
 * choice holds until the desktop's changes), paint the frame's status bar in the copy's own sky (`--pv-sky`,
 * phone-view.css), and tell the frame it may show the page. Elsewhere it does nothing.
 */
export function followDesktopLook(apply: (look: Look) => void): () => void {
  if (!inPreviewFrame()) return () => {};
  // a sideways drag in the frame never goes back a page
  document.documentElement.style.overscrollBehaviorX = "none";
  const studio = document.getElementById("studio");
  studio?.setAttribute("data-phone-preview", "");
  const attributes = { attributes: true, attributeFilter: ["data-theme", "data-space"] };
  const paintFrame = () => {
    const sky = studio ? getComputedStyle(studio).getPropertyValue("--pv-sky") : "";
    if (sky) window.frameElement?.parentElement?.style.setProperty("--phone-sim-bg", sky);
    alignSky();
  };
  // The page's sky is the screen's, seen through the page's own box: how large the screen is and where the page lies in
  // it (phone-view.css). Both change when the phone turns or becomes another one, and the page is resized then.
  const alignSky = () => {
    const frame = window.frameElement as HTMLElement | null;
    const screen = frame?.parentElement;
    if (!studio || !frame || !screen) return;
    for (const [name, px] of [["w", screen.clientWidth], ["h", screen.clientHeight], ["x", frame.offsetLeft], ["y", frame.offsetTop]] as const) {
      studio.style.setProperty(`--pv-${name}`, `${px}px`);
    }
  };
  window.addEventListener("resize", alignSky);
  const own = new MutationObserver(paintFrame);
  if (studio) own.observe(studio, attributes);
  let desktop: MutationObserver | null = null;
  try {
    const source = window.parent.document.getElementById("studio");
    if (source) {
      apply(lookFrom(source, ["data-theme", "data-space"]));
      desktop = new MutationObserver((records) => apply(lookFrom(source, records.map((r) => r.attributeName))));
      desktop.observe(source, attributes);
    }
  } catch {
    /* a frame on another origin: the copy keeps the stored look */
  }
  // after the look has been drawn, so the frame never shows the other theme first
  const ready = window.setTimeout(() => {
    paintFrame();
    window.frameElement?.setAttribute("data-ready", "");
  }, 60);
  const stop = () => {
    window.removeEventListener("resize", alignSky);
    own.disconnect();
    desktop?.disconnect();
  };
  window.addEventListener("pagehide", stop);
  return () => {
    window.clearTimeout(ready);
    window.removeEventListener("pagehide", stop);
    stop();
  };
}
