/**
 * The phone view's address and the browser's history. One opening and closing leaves no step behind: a view opened
 * here (`pushState`) is left by going back, so Forward opens it again and Back never does. A visitor who landed on
 * `/phone` has nothing to go back to: leaving replaces the address with the home page's.
 *
 * Going back ends later (`popstate`), and the visitor may have opened the view again by then: `wanted` has the last
 * word. Pages followed inside the framed copy are steps of the same history, so the step to go back to is found by its
 * key (the Navigation API); a browser without that goes back only while no step was added, else the address is replaced.
 */

import { PHONE_VIEW_PATH, isPhoneViewPath } from "./phone-view";

/** What this needs of a window; a test has its own. */
export interface AddressWindow {
  history: Pick<History, "state" | "length" | "pushState" | "replaceState" | "back">;
  location: Pick<Location, "pathname" | "search" | "hash">;
  navigation?: {
    currentEntry: { key: string } | null;
    entries: () => { key: string }[];
    traverseTo: (key: string) => { committed: Promise<unknown>; finished: Promise<unknown> };
  };
  setTimeout: (run: () => void, ms: number) => number;
  clearTimeout: (id: number) => void;
}

/** The note on the history entry we made: the address and the entry it was opened from. It outlives a reload. */
interface Mark {
  home: string;
  key?: string;
}
const MARK = "phoneView";

/** A step back that never came (the browser refused it): the address is put right without it. */
const PATIENCE_MS = 800;

export interface PhoneAddress {
  open: () => void;
  leave: () => void;
  /** On `popstate`: whether the view is to be on now. */
  popped: () => boolean;
}

export function createPhoneAddress(win: AddressWindow): PhoneAddress {
  const { history, location } = win;
  const here = () => isPhoneViewPath(location.pathname);
  let wanted = here();
  let leaving: number | null = null;
  /** The number of steps when the view's own step was last reached. */
  let steps = history.length;

  const push = () => {
    const mark: Mark = { home: location.pathname + location.search + location.hash, key: win.navigation?.currentEntry?.key };
    history.pushState({ [MARK]: mark }, "", PHONE_VIEW_PATH);
    steps = history.length;
  };
  const markOf = (): Mark | undefined => (history.state as Record<string, Mark | undefined> | null)?.[MARK];

  /** Starts the way back to the step the view was opened from; false when that step can't be reached for sure. */
  const goBack = ({ key }: Mark): boolean => {
    const { navigation } = win;
    if (navigation) {
      if (!key || !navigation.entries().some((e) => e.key === key)) return false;
      const { committed, finished } = navigation.traverseTo(key);
      // a refusal is the timer's business
      committed.catch(() => {});
      finished.catch(() => {});
      return true;
    }
    if (history.length !== steps) return false;
    history.back();
    return true;
  };

  return {
    open() {
      wanted = true;
      if (leaving === null && !here()) push();
    },

    leave() {
      wanted = false;
      if (leaving !== null || !here()) return;
      const mark = markOf();
      const replace = () => history.replaceState(null, "", mark?.home ?? "/");
      if (!mark || !goBack(mark)) return replace();
      leaving = win.setTimeout(() => {
        leaving = null;
        if (!wanted && here()) replace();
      }, PATIENCE_MS);
    },

    popped() {
      if (leaving === null) wanted = here();
      else {
        win.clearTimeout(leaving);
        leaving = null;
        // opened again before the step back had ended
        if (wanted && !here()) push();
      }
      if (here()) steps = history.length;
      return wanted;
    },
  };
}
