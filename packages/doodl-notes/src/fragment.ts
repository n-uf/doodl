/**
 * The part of the page's address that is a link of ours: `#doodl=<payload>` (shared notes, see `share.ts`) and
 * `#doodl-<add-on>=<payload>` (an add-on's). Reading it needs nothing of the notes, so the idle loader
 * (`lazy-core.ts`) does it with the same code as the overlay.
 */

export const LINK_KEY = "#doodl=";

/** The end of the address that may be an add-on's link, `#doodl-<name>=<payload>` (see `readAddonFragment`). */
export const ADDON_FRAGMENT = /#doodl-([a-z][a-z0-9-]*)=([^#]+)$/;

/**
 * Take our fragment off the page's address and return its payload (undefined when there is none). Only `#doodl=…`
 * is removed, with `history.replaceState` and the current state: the path, the query and what comes before it in the
 * fragment (a hash route, `#/pricing`) stay. `history` is not patched.
 */
export function takeFragment(key = LINK_KEY): string | undefined {
  const { href, hash } = window.location;
  const at = hash.lastIndexOf(key);
  if (at < 0) return undefined;
  try {
    // The current state is kept, except Next's `__NA` mark: Next's replaceState passes a state with it straight
    // through (it is Next's own call) and never learns of the new address, so a refresh, a revalidation or HMR puts
    // the old one (with our fragment) back. Without the mark Next adopts the address and keeps its own state.
    let state = window.history.state;
    if (state?.__NA) {
      state = { ...state };
      delete state.__NA;
    }
    window.history.replaceState(state, "", href.slice(0, href.length - hash.length) + hash.slice(0, at));
  } catch {
    // A sandboxed page may not change its address: the notes are still shown.
  }
  return hash.slice(at + key.length);
}

/**
 * A link made by an add-on: its name and its payload, read and left where they are. A site may have a fragment of its own
 * that looks like this, so only the add-on it names takes it off the address, when it is put on.
 */
export function readAddonFragment(): { name: string; payload: string } | undefined {
  const [, name, payload] = ADDON_FRAGMENT.exec(window.location.hash) ?? [];
  return name && payload ? { name, payload } : undefined;
}

/** Is there a link of either kind in the address now? (Nothing is taken off it.) */
export const hasNotesFragment = (): boolean => window.location.hash.includes(LINK_KEY) || readAddonFragment() !== undefined;
