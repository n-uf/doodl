/**
 * The overlay's own settings, kept per origin (`localStorage` already is) under one key: `keys` (the person's switch
 * for the keyboard shortcuts, on unless it was turned off) and `hint` (the first-contact hint was seen). Every access
 * is in a try/catch: storage can be blocked, and the overlay works without it.
 */

export const SETTINGS_KEY = "doodl-notes:settings";

export interface Settings {
  /** False when the person turned the keyboard shortcuts off. */
  keys?: boolean;
  /** True once the first-contact hint was dismissed or the person started adding a note. */
  hint?: boolean;
}

export function loadSettings(win: Window): Settings {
  try {
    const parsed: unknown = JSON.parse(win.localStorage.getItem(SETTINGS_KEY) ?? "{}");
    if (typeof parsed !== "object" || parsed === null) return {};
    const { keys, hint } = parsed as Record<string, unknown>;
    return { ...(typeof keys === "boolean" ? { keys } : {}), ...(typeof hint === "boolean" ? { hint } : {}) };
  } catch {
    return {};
  }
}

/** Write `patch` over what is stored. Returns false when storage is blocked or full. */
export function saveSettings(win: Window, patch: Settings): boolean {
  try {
    win.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...loadSettings(win), ...patch }));
    return true;
  } catch {
    return false;
  }
}
