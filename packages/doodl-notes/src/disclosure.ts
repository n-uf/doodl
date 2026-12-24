/**
 * Opening what is closed on the page.
 *
 * - For a note that is inside a closed section (`openAround`): only what HTML itself opens, `<details>` and
 *   `hidden="until-found"`, the way the browser does it when it finds text there. Nothing is pressed: what a button of the
 *   page would do is not known.
 * - For an add-on that follows another person (`applySafeDisclosure`): also a button that says it opens something
 *   (`aria-expanded`), and a tab. Those are pressed, so what could do anything else is left out: a link, a field, a button
 *   that sends a form, one that opens a menu or a dialog.
 */

import { summaryOf } from "./visibility";

/** Opens the sections around an element, the outermost first. False: there was nothing to open. */
export function openAround(element: Element): boolean {
  const closed: Element[] = [];
  for (let at: Element | null = element; at; at = at.parentElement) {
    const isDetails = at.localName === "details" && !at.hasAttribute("open");
    // (What is on the summary is not inside, unless it is the note on the whole of it that is asked for.)
    if (isDetails ? at === element || !summaryOf(at)?.contains(element) : at.getAttribute("hidden") === "until-found") closed.unshift(at);
  }
  for (const at of closed) {
    if (at.localName === "details") (at as HTMLDetailsElement).open = true;
    else {
      // (What the browser does when it finds text in it: the page hears of it, and may open more.)
      at.dispatchEvent(new Event("beforematch", { bubbles: true }));
      at.removeAttribute("hidden");
    }
  }
  return closed.length > 0;
}

/** What an add-on may be told of, and open and close. */
const DISCLOSURES = "details,[aria-expanded],[role=tab]";

/** Is it open? Undefined for what is no disclosure. */
function isOpen(element: Element): boolean | undefined {
  if (element.localName === "details") return element.hasAttribute("open");
  const state = element.getAttribute(element.getAttribute("role") === "tab" ? "aria-selected" : "aria-expanded");
  return state === "true" ? true : state === "false" ? false : undefined;
}

/** Can it be pressed with nothing done but opening or closing? */
function isSafe(element: Element): boolean {
  if (element.matches("input,select,textarea,:disabled,[aria-disabled=true],[contenteditable]:not([contenteditable=false])")) return false;
  // (A link goes somewhere, and these open what lies over the page and takes the focus.)
  if (element.closest("a[href],area[href],[inert]") || element.matches("[aria-haspopup]:not([aria-haspopup=false]),[popovertarget],[commandfor],[role=combobox]")) return false;
  const { form, type, click } = element as HTMLButtonElement;
  // (What is drawn in an `<svg>` has no `click` to call.)
  return typeof click === "function" && !(element.localName === "button" && form && type !== "button");
}

/** The disclosures of the page (at most `max`), with how each is now. */
export function disclosuresOf(doc: Document, max: number): { element: Element; open: boolean }[] {
  const found: { element: Element; open: boolean }[] = [];
  for (const element of doc.querySelectorAll(DISCLOSURES)) {
    const open = isOpen(element);
    if (open === undefined || !(element.localName === "details" || isSafe(element))) continue;
    found.push({ element, open });
    if (found.length >= max) break;
  }
  return found;
}

/** Opens or closes one disclosure, if that is all it does. False: it is none, or it is not known to be safe, and nothing was done. (A page may take a moment to follow the press.) */
export function setDisclosure(element: Element, open: boolean): boolean {
  const now = isOpen(element);
  if (now === undefined) return false;
  if (now === open) return true;
  if (element.localName === "details") {
    (element as HTMLDetailsElement).open = open;
    return true;
  }
  // (A tab is closed by choosing another one.)
  if (!isSafe(element) || (!open && element.getAttribute("role") === "tab")) return false;
  (element as HTMLElement).click();
  return true;
}
