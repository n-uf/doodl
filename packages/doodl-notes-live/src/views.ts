/**
 * What each person has on the screen: told to the others when it changes, compared with theirs, and followed.
 *
 * Two people on one page may see different things: a phone and a wide screen, a section that is open for one of them. Whoever
 * follows someone sees that person's place on their own page: the part in the middle of the window, with the same sections and
 * tabs open. That is all it does. What is opened and closed is up to the overlay (`applySafeDisclosure`), which presses nothing
 * that could do more. The first thing the person does themselves ends it.
 */

import type { AddonHost, ViewportState } from "@n-uf/doodl-notes";
import { elementOf, glide, isSeen, scrollBring } from "./elements";
import type { View } from "./wire";

/** Changes of what is on the screen are looked up this often at most: the overlay goes through the page for it. */
export const VIEW_MS = 250;
/** On a large page it takes longer, and then it is done less often: at most one part in this many of the time. */
const SPARE = 20;
/** After a section was opened the page may take a moment, and what is under it moves. */
const SETTLE_MS = 200;
/** A window that is this many times as wide as the other shows the page in another way. */
const WIDER = 1.25;

export interface ViewWatch {
  /** Look now, or soon. */
  look(): void;
  stop(): void;
}

/** `wanted`: does anybody need it? `tell` hears what is on the screen now, after something changed. */
export function watchView(host: Pick<AddonHost, "getViewportState">, wanted: () => boolean, tell: (state: ViewportState) => void): ViewWatch {
  let timer: number | undefined;
  let wait = VIEW_MS;
  const look = (): void => {
    timer = undefined;
    if (!wanted()) return;
    const start = performance.now();
    const state = host.getViewportState();
    wait = Math.max(VIEW_MS, (performance.now() - start) * SPARE);
    tell(state);
  };
  const soon = (): void => void (timer ??= window.setTimeout(look, wait));
  const passive = { capture: true, passive: true };
  window.addEventListener("scroll", soon, passive);
  window.addEventListener("resize", soon);
  const seen = new MutationObserver(soon);
  seen.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ["open", "aria-expanded", "aria-selected"] });
  return {
    look: soon,
    stop() {
      window.clearTimeout(timer);
      window.removeEventListener("scroll", soon, passive);
      window.removeEventListener("resize", soon);
      seen.disconnect();
    },
  };
}

type Sections = readonly { selector: string; open: boolean }[];
const openIn = (sections: Sections): Map<string, boolean> => new Map(sections.map(({ selector, open }) => [selector, open]));

/** How what they see differs from what is seen here, for the person to read. Undefined: not in a way that matters. */
export function differenceOf(name: string, mine: View, theirs: View): string | undefined {
  const said: string[] = [];
  const widths = [mine.width, theirs.width];
  if (Math.max(...widths) / Math.min(...widths) >= WIDER) said.push(`${name}'s window is ${theirs.width} px wide, yours ${mine.width} px.`);
  const here = openIn(mine.disclosures ?? []);
  // (One that is not on this page at all counts when it is open there: a panel that came with a press.)
  const others = (theirs.disclosures ?? []).filter(({ selector, open }) => open !== (here.get(selector) ?? false)).length;
  if (others > 0) said.push(`${others === 1 ? "One section or tab is" : `${others} sections or tabs are`} not as here.`);
  return said.join(" ") || undefined;
}

export interface Follower {
  /** They see this now. False: the place is not to be seen on this page. */
  go(view: View): boolean;
  /** Only where they point is known (an older version of this add-on). */
  point(at: { y: number } | undefined): void;
  stop(): void;
}

/** Things a person does with the page. Any of them ends the following. */
const ACTS = ["wheel", "touchmove", "pointerdown", "keydown"] as const;

/** `spares`: is this press one of the controls of the following itself? */
export function createFollower(host: Pick<AddonHost, "getViewportState" | "applySafeDisclosure">, spares: (event: Event) => boolean, ended: () => void): Follower {
  /** What the other had open when this was last looked at: only what they open and close is, not what the person here did. */
  let had = new Map<string, boolean>();
  let known: View["disclosures"];
  let again: number | undefined;
  const act = (event: Event): void => {
    if ((event as KeyboardEvent).repeat || (event.type === "pointerdown" && spares(event))) return;
    ended();
  };
  const passive = { capture: true, passive: true };
  for (const type of ACTS) window.addEventListener(type, act, passive);

  /** Opens and closes what they did. Was there anything to do? */
  function open(sections: Sections): boolean {
    const theirs = openIn(sections);
    const news = sections.filter(({ selector, open }) => had.get(selector) !== open);
    had = theirs;
    if (news.length === 0) return false;
    // (Only what the overlay counts among the sections of this page.)
    const here = openIn(host.getViewportState().disclosures);
    const other = news.filter(({ selector, open }) => here.has(selector) && here.get(selector) !== open);
    return other.filter(({ selector, open }) => host.applySafeDisclosure(selector, open)).length > 0;
  }
  function scroll({ centre, scrollY }: View): boolean {
    const element = centre && elementOf(centre.selector);
    if (centre && !(element && isSeen(element))) return false;
    if (centre && element) {
      const { top, height } = element.getBoundingClientRect();
      if (scrollBring(element, top + centre.y * height - window.innerHeight / 2)) return true;
    }
    if (Math.abs(window.scrollY - scrollY) > 1) window.scrollTo({ top: scrollY, behavior: glide() });
    return true;
  }
  return {
    go(view) {
      window.clearTimeout(again);
      if (view.disclosures && view.disclosures !== known) {
        known = view.disclosures;
        if (open(known)) again = window.setTimeout(() => scroll(view), SETTLE_MS);
      }
      return scroll(view);
    },
    point(at) {
      // (Not after each move: once the pointer comes near the edge.)
      const from = at && at.y - window.innerHeight / 2;
      if (from !== undefined && Math.abs(from) > window.innerHeight * 0.3) window.scrollTo({ top: window.scrollY + from, behavior: glide() });
    },
    stop() {
      window.clearTimeout(again);
      for (const type of ACTS) window.removeEventListener(type, act, passive);
    },
  };
}
