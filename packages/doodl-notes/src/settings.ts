/**
 * The overlay's own settings, kept per origin (`localStorage` already is) under one key: `keys` (the person's switch
 * for the keyboard shortcuts, on unless it was turned off), `hint` (the first-contact hint was seen), `dock` (where
 * the person put the dock, and `up` when they stood it upright at a side edge), `min` (the idle dock is folded to a strip
 * at the side edge, present only while it is) and `text` (the dock's "Show note text", off unless it was turned on) and `dark` (the person's choice of dark or light, absent while the notes follow the system). Every access is in a try/catch: storage can be blocked, and the overlay works without it.
 * Each value is checked on reading, and one that is not what it should be is left out. A key this version does not know
 * (the `tips` of an earlier "Show shortcut keys" switch) is ignored on reading and dropped on the next write.
 */

export const SETTINGS_KEY = "doodl-notes:settings";

/** The corners the dock sits in (and, with `left` and `right`, the values of `data-position` and the `position` option). */
export const CORNERS = ["bottom-right", "bottom-left", "top-right", "top-left"] as const;
export type Corner = (typeof CORNERS)[number];

/** Where the dock is: the nearest corner, and how far the bar is from that corner's two edges (px). */
export interface DockSpot {
  corner: Corner;
  dx: number;
  dy: number;
  /** True when the person stood the bar up at a side edge (it lies flat again when it does not fit the window); absent for flat, and for a place stored before the bar could stand. */
  up?: true;
  /** Only in a site's side start (`homeSpot`): while the bar stands it is in the middle of the window's height, whatever `dy` says (`dy` is for when it lies). Never stored. */
  mid?: true;
}

/** A corner name as a value of the stored place: anything else is not one. */
export const asCorner = (value: unknown): Corner | undefined => CORNERS.find((corner) => corner === value);

/**
 * The site's default place, by `data-position` or the `position` option: a corner, where the bar lies, or `left` or
 * `right`, where it stands at that side (and lies in that side's bottom corner while the window has no room for that).
 * Anything else is the bottom right corner.
 */
export function homeSpot(position: unknown): DockSpot {
  const side = position === "left" || position === "right";
  const corner = asCorner(side ? `bottom-${position}` : position) ?? "bottom-right";
  return { corner, dx: 16, dy: 16, ...(side ? { up: true as const, mid: true as const } : {}) };
}

export interface Settings {
  /** False when the person turned the keyboard shortcuts off. */
  keys?: boolean;
  /** True while the person has the idle dock minimized to a strip at the side edge; absent otherwise (set to undefined to bring the dock back). */
  min?: true;
  /** True once the first-contact hint was dismissed or the person started adding a note. */
  hint?: boolean;
  /** Where the person put the dock; absent for the site's default place. */
  dock?: DockSpot;
  /** True when the person turned "Show note text" on (the notes' comments shown on the page); off unless it was. */
  text?: boolean;
  /** The person's choice of the overlay's look: true dark, false light; absent while the notes follow the system (or the site's `theme`). */
  dark?: boolean;
}

function readSpot(value: unknown): DockSpot | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { corner, dx, dy, up } = value as Record<string, unknown>;
  const c = asCorner(corner);
  const sane = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 100_000;
  return c && sane(dx) && sane(dy) ? { corner: c, dx, dy, ...(up === true ? { up: true as const } : {}) } : undefined;
}

export function loadSettings(win: Window): Settings {
  try {
    const parsed: unknown = JSON.parse(win.localStorage.getItem(SETTINGS_KEY) ?? "{}");
    if (typeof parsed !== "object" || parsed === null) return {};
    const { keys, min, hint, dock, text, dark } = parsed as Record<string, unknown>;
    const spot = readSpot(dock);
    return {
      ...(typeof keys === "boolean" ? { keys } : {}),
      ...(min === true ? { min: true as const } : {}),
      ...(typeof hint === "boolean" ? { hint } : {}),
      ...(spot ? { dock: spot } : {}),
      ...(typeof text === "boolean" ? { text } : {}),
      ...(typeof dark === "boolean" ? { dark } : {}),
    };
  } catch {
    return {};
  }
}

/** Write `patch` over what is stored (a key set to `undefined` is removed). Returns false when storage is blocked or full. */
export function saveSettings(win: Window, patch: Settings): boolean {
  try {
    win.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...loadSettings(win), ...patch }));
    return true;
  } catch {
    return false;
  }
}
