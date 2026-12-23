/**
 * The phone's address and the browser's history. One opening and closing leaves no step behind: a phone taken out here
 * (`pushState`) is put back by going back, so Forward takes it out again and Back never does. A visitor who landed on its
 * address has nothing to go back to: leaving replaces the address with the page's own.
 *
 * Going back ends later (`popstate`), and the visitor may have taken it out again by then: `wanted` has the last word.
 * Pages followed inside the frame are steps of the same history, so the step to go back to is found by its key (the
 * Navigation API); a browser without that goes back only while no step was added, else the address is replaced.
 *
 * After a reload the step to go back to may be another document, which takes as long as it takes to load. The
 * Navigation API says when a step back was refused, so nothing is timed there. A browser without it can't tell a slow
 * one from a refused one, so it goes back only within one page load, and replaces the address otherwise.
 *
 * WebKit 26 has the Navigation API but leaves `pushState` out of it: the current entry stays the one the page was loaded
 * with, which may be another page's, or is none after Forward. There our step has no key, and the way without the API is
 * taken.
 */

/** What this needs of a window; a test has its own. */
export interface AddressWindow {
  history: Pick<History, "state" | "length" | "pushState" | "replaceState" | "back">;
  location: AddressLocation;
  navigation?: {
    currentEntry: { key: string } | null;
    entries: () => { key: string }[];
    traverseTo: (key: string) => { committed: Promise<unknown>; finished: Promise<unknown> };
  };
  setTimeout: (run: () => void, ms: number) => number;
  clearTimeout: (id: number) => void;
  addEventListener: (type: "pagehide" | "pageshow", run: (e: { persisted: boolean }) => void) => void;
  removeEventListener: (type: "pagehide" | "pageshow", run: (e: { persisted: boolean }) => void) => void;
}
export type AddressLocation = Pick<Location, "pathname" | "search" | "hash">;

/** The site's address for "the phone is out": a path of its own, or a fragment of the page's. */
export interface PhonePlace {
  /** For `pushState`. */
  url: string;
  is: (location: AddressLocation) => boolean;
  /** Where a visitor who landed on it goes when the phone is put back. */
  home: (location: AddressLocation) => string;
}

/** The note on the history entry we made: the address and the entry it was opened from. It outlives a reload. */
interface Mark {
  home: string;
  /** The key of that entry, only where the Navigation API knows the steps of `pushState`. */
  entry?: string;
  /** The page load that made it. */
  load: string;
}
const MARK = "phoneView";
const THIS_LOAD = `${Date.now()}-${Math.random()}`;

/** Without the Navigation API: a step back that never came. The address is put right without it. */
const PATIENCE_MS = 800;

export interface PhoneAddress {
  open: () => void;
  leave: () => void;
  /** On `popstate`: whether the phone is to be out now. */
  popped: () => boolean;
  /** The page is taken down: nothing changes the address any more. */
  destroy: () => void;
}

export function createPhoneAddress(win: AddressWindow, place: PhonePlace, load = THIS_LOAD): PhoneAddress {
  const { history, location } = win;
  const here = () => place.is(location);
  let wanted = here();
  /** A step back is under way; each has a number, so an old one's refusal says nothing of a new one. */
  let leaving = 0;
  let count = 0;
  let timer: number | undefined;
  let over = false;
  /** The number of steps when the phone's own step was last reached. */
  let steps = history.length;

  const markOf = (): Mark | undefined => (history.state as Record<string, Mark | undefined> | null)?.[MARK];
  /** Where it was last taken out from: in WebKit a link followed in the framed page takes the mark off our step. */
  let home = markOf()?.home ?? place.home(location);

  const push = () => {
    home = location.pathname + location.search + location.hash;
    const mark: Mark = { home, load };
    const entry = win.navigation?.currentEntry?.key;
    history.pushState({ [MARK]: { ...mark, entry } }, "", place.url);
    // not moved: the entry is not surely the one we came from, and by a wrong key a reload would lead us elsewhere
    if (entry && win.navigation?.currentEntry?.key === entry) history.replaceState({ [MARK]: mark }, "", place.url);
    steps = history.length;
  };

  /**
   * Starts the way back to the step the phone was taken out from; false when that step can't be reached for sure.
   * `refused` is called when it did not come to pass.
   */
  const goBack = (mark: Mark, refused: () => void): boolean => {
    const { navigation } = win;
    if (navigation && mark.entry) {
      if (!navigation.entries().some((e) => e.key === mark.entry)) return false;
      const { committed, finished } = navigation.traverseTo(mark.entry);
      committed.catch(refused);
      finished.catch(() => {});
      return true;
    }
    if (mark.load !== load || history.length !== steps) return false;
    history.back();
    timer = win.setTimeout(refused, PATIENCE_MS);
    return true;
  };
  const settled = () => {
    leaving = 0;
    if (timer !== undefined) win.clearTimeout(timer);
    timer = undefined;
  };

  // The page may be left and come back as it was, from the browser's cache: the other page is a step after ours by then,
  // and no step inside the phone.
  let atOurs = false;
  const onHide = () => {
    atOurs = here() && history.length === steps;
  };
  const onShow = (e: { persisted: boolean }) => {
    if (e.persisted && atOurs && here()) steps = history.length;
  };
  win.addEventListener("pagehide", onHide);
  win.addEventListener("pageshow", onShow);

  return {
    open() {
      wanted = true;
      if (!leaving && !here()) push();
    },

    leave() {
      wanted = false;
      if (leaving || !here()) return;
      const mark = markOf();
      const replace = () => history.replaceState(null, "", mark?.home ?? home);
      const mine = ++count;
      leaving = mine;
      const refused = () => {
        if (over || leaving !== mine) return;
        settled();
        if (!wanted && here()) replace();
      };
      if (mark && goBack(mark, refused)) return;
      settled();
      replace();
    },

    popped() {
      if (!leaving) wanted = here();
      else {
        settled();
        // taken out again before the step back had ended
        if (wanted && !here()) push();
      }
      if (here()) steps = history.length;
      return wanted;
    },

    destroy() {
      over = true;
      settled();
      win.removeEventListener("pagehide", onHide);
      win.removeEventListener("pageshow", onShow);
    },
  };
}
