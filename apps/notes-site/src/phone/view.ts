/**
 * The phone taken out of its place (phone-pocket's stage) over the dimmed page, with its address. Loaded on the first
 * click, or at once at the phone's own address. Everything is made inside the component's own element.
 *
 * Attributes of that element: `data-on` while the phone is out (NotesPhone.astro dims the page by it).
 */
import { createPhoneAddress, type AddressWindow, type PhonePlace } from "phone-pocket";
import { createPhoneStage } from "phone-pocket/stage";
import { FRAME_NAME } from "./framed.mjs";
import { PHONE_HASH } from "./place";
import { FRAME_TITLE, LINK_WORDS, PHONE_LABEL, STAGE_WORDS } from "./words";

// Change to https://phone-sim.n-uf.com/ once that site answers.
const PHONE_SIM_URL = import.meta.env.PUBLIC_PHONE_SIM_URL || "https://github.com/n-uf/phone-sim";

/** px between the small phone's place and the room of the large one. */
const BESIDE = 24;

const PLACE: PhonePlace = {
  url: PHONE_HASH,
  is: ({ hash }) => hash === PHONE_HASH,
  home: ({ pathname, search }) => pathname + search,
};

/** Calls `done` once a note's pin was tapped in the framed page. (The pins are buttons in the notes' own shadow root.) */
function listenForPin(win: Window, done: () => void): () => void {
  const onClick = (e: MouseEvent) => {
    if (e.composedPath().some((node) => (node as Element).localName === "button" && (node as Element).classList.contains("badge"))) done();
  };
  win.addEventListener("click", onClick, true);
  return () => win.removeEventListener("click", onClick, true);
}

/** The page behind stays where it is, and as wide as it is when its scrollbar goes. */
function holdPage(held: boolean): void {
  const { style, clientWidth } = document.documentElement;
  const bar = window.innerWidth - clientWidth;
  style.overflow = held ? "hidden" : "";
  style.paddingInlineEnd = held && bar > 0 ? `${bar}px` : "";
}

/**
 * All of the page but `root` is out of reach, for the pointer, the keyboard and a screen reader: what stands beside it, and
 * beside each element it is in. Returns the end of it, which leaves alone what was out of reach before.
 */
function holdRest(root: HTMLElement): () => void {
  const held: HTMLElement[] = [];
  for (let at = root; at !== document.body && at.parentElement; at = at.parentElement) {
    for (const other of at.parentElement.children) {
      if (other === at || !(other instanceof HTMLElement) || other.inert) continue;
      other.inert = true;
      held.push(other);
    }
  }
  return () => {
    for (const element of held) element.inert = false;
  };
}

export interface NotesPhone {
  toggle: () => void;
}

export function createNotesPhone(root: HTMLElement, small: HTMLAnchorElement, wide: MediaQueryList): NotesPhone {
  const dim = document.createElement("div");
  dim.className = "notes-phone-dim";
  const host = document.createElement("div");
  host.className = "notes-phone-room";
  host.setAttribute("role", "region");
  host.setAttribute("aria-label", PHONE_LABEL);
  host.inert = true; // while there is no phone in it, nobody is told of it
  root.append(dim, host);

  const stage = createPhoneStage({
    host,
    small: () => small,
    words: STAGE_WORDS,
    homeUrl: PHONE_SIM_URL,
    frame: { src: small.href, name: FRAME_NAME, title: FRAME_TITLE, ready: "load" },
    firstGesture: listenForPin,
    // (the notes mark each Escape that closes something of theirs, so the stage needs no `busy`)
    onEscape: () => leave(true),
  });
  const address = createPhoneAddress(window as unknown as AddressWindow, PLACE);
  let on = false;

  /** The phone's room is the larger side of the window beside the small one, whose place stays in sight. */
  function fit(): void {
    const box = small.getBoundingClientRect();
    if (!box.width) return;
    const width = document.documentElement.clientWidth;
    const atLeft = box.left >= width - box.right;
    host.style.left = atLeft ? "0" : `${box.right + BESIDE}px`;
    host.style.right = atLeft ? `${width - box.left + BESIDE}px` : "0";
  }

  let releaseRest = (): void => {};

  /** The focus goes to the small phone's place, which stays in reach: it puts the phone back, and the phone comes after it. */
  function focusPlace(): void {
    window.focus(); // the focus may be in the frame
    small.focus({ preventScroll: true });
  }

  function show(next: boolean): void {
    if (next === on) return;
    on = next;
    const inside = host.contains(document.activeElement);
    root.toggleAttribute("data-on", on);
    small.setAttribute("aria-label", on ? LINK_WORDS.back : LINK_WORDS.open);
    small.setAttribute("aria-expanded", String(on));
    host.inert = !on;
    holdPage(on);
    if (on) {
      releaseRest = holdRest(root);
      fit();
      stage.open();
      // it came out by its address, a reload or Forward, or by a click that does not focus a link in this browser
      if (document.activeElement !== small) focusPlace();
    } else {
      releaseRest();
      stage.close();
      // put back by Back or a narrower window: a focus that was in the phone goes to its place
      if (inside) focusPlace();
    }
  }

  function leave(refocus = false): void {
    if (!on) return;
    address.leave();
    show(false);
    if (refocus) focusPlace();
  }

  dim.addEventListener("click", () => leave(true));
  window.addEventListener("resize", () => on && fit());
  window.addEventListener("popstate", () => show(address.popped() && wide.matches));
  wide.addEventListener("change", () => {
    if (!wide.matches) leave();
  });
  // (in the frame Escape is the stage's to hear)
  window.addEventListener("keydown", (e) => {
    if (!on || e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
    e.preventDefault();
    leave(true);
  });

  if (PLACE.is(window.location) && wide.matches) show(true);
  return {
    toggle() {
      if (on) return leave(true);
      address.open();
      show(true);
    },
  };
}
