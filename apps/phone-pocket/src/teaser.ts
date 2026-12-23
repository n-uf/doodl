/**
 * The teaser: a headline, a quiet line, a button that links and one that copies a command. Its words are the site's
 * (stage.ts, `TeaserWords`); where it goes, how large its headline is and what a low room leaves of it is geometry.ts's.
 */

import type { StageLayout, TeaserParts } from "./geometry";
import type { TeaserWords } from "./stage";

export interface Teaser {
  root: HTMLElement;
  /** Its measures, for the layout. They don't depend on how it is laid out now. */
  parts: () => TeaserParts;
  place: (at: NonNullable<StageLayout["teaser"]>) => void;
}

/** How long the button says that the command was copied. */
const COPIED_MS = 1400;
/** The headline is measured at this size (px): its width goes with it, but for a hair a font may change between sizes. */
const MEASURED_AT = 100;

/** Beside the command in its button: the padding, the gap and the icon (stage.css). */
const AROUND = 14 + 8 + 24 + 8;

const COPY = '<rect x="8.5" y="8.5" width="10" height="11" rx="1.5"/><path d="M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H7A1.5 1.5 0 0 0 5.5 6v9A1.5 1.5 0 0 0 7 16.5h1.5"/>';
const CHECK = '<path d="M5.5 12.5l4.2 4.2 8.8-9.4"/>';
const icon = (name: string, shapes: string) =>
  `<svg class="${name}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes}</svg>`;

export function createTeaser(doc: Document, words: TeaserWords, homeUrl: string, announce: (text: string) => void): Teaser {
  const view = doc.defaultView!;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, ...children: (Node | string)[]) => {
    const e = doc.createElement(tag);
    e.className = className;
    e.append(...children);
    return e;
  };
  /** A part that folds away; its space goes with it. */
  const fold = (className: string, child: HTMLElement) => make("div", "pp-fold", make("div", "", make("div", className, child)));

  const lines = typeof words.title === "string" ? [words.title] : words.title;
  const titleLines = () => lines.flatMap((line, i) => (i ? [" ", make("span", "", line)] : [make("span", "", line)]));
  const textParts = () => words.text.map((part) => (typeof part === "string" ? part : make("b", "", part.bold)));

  const title = make("h2", "pp-title", ...titleLines());
  const quiet = fold("pp-quiet", make("p", "", ...textParts()));
  const get = make("a", "pp-get", words.get);
  get.href = homeUrl;
  get.target = "_blank";
  get.rel = "noopener";

  const { install } = words;
  let copy: HTMLElement | null = null;
  if (install) {
    const button = make("button", "pp-install");
    button.type = "button";
    button.setAttribute("aria-label", install.copy);
    // the two faces lie on each other, so the button's size is the larger one's, whichever shows
    const icons = make("span", "pp-icons");
    icons.innerHTML = icon("pp-no", COPY) + icon("pp-yes", CHECK);
    button.append(make("span", "pp-faces", make("code", "", install.command), make("span", "pp-done", install.copied)), icons);
    copy = fold("pp-copy", button);
    let timer = 0;
    button.addEventListener("click", () => {
      void write(view, install.command).then((done) => {
        if (!done) return;
        // once for a run of clicks
        if (!button.hasAttribute("data-copied")) announce(install.copied);
        button.setAttribute("data-copied", "");
        view.clearTimeout(timer);
        timer = view.setTimeout(() => button.removeAttribute("data-copied"), COPIED_MS);
      });
    });
  }
  const root = make("div", "pp-teaser", title, quiet, get, ...(copy ? [copy] : []));

  // The measures are taken from copies out of sight, so a change that is under way does not show in them.
  const wide = make("span", "pp-title", ...titleLines());
  wide.style.fontSize = `${MEASURED_AT}px`;
  const tall = make("p", "", ...textParts());
  const command = make("code", "", install?.command ?? "");
  const ruler = make("div", "pp-ruler", wide, tall, command);
  ruler.setAttribute("aria-hidden", "true");
  root.append(ruler);
  const heights = new Map<number, number>();
  const textHeight = (width: number): number => {
    const w = Math.floor(width);
    let h = heights.get(w);
    if (h === undefined) {
      tall.style.width = `${w}px`;
      h = tall.offsetHeight;
      if (h) heights.set(w, h);
    }
    return h;
  };

  return {
    root,
    parts: () => ({ ratio: Math.ceil(wide.offsetWidth * 1.01) / MEASURED_AT, lines: lines.length, least: install ? command.offsetWidth + 1 + AROUND : 0, textHeight, install: !!install }),
    place({ x, y, w, headline, shown }) {
      // whole px, or the text's own rounding would wrap it differently from the ruler's
      Object.assign(root.style, { width: `${Math.floor(w)}px`, transform: `translate(${Math.round(x)}px, ${Math.round(y)}px)` });
      title.style.fontSize = `${headline}px`;
      quiet.toggleAttribute("data-off", !shown.text);
      copy?.toggleAttribute("data-off", !shown.install);
    },
  };
}

/** Copies `text`; whether it did. Where the page may not use the clipboard, the older way. */
async function write(view: Window, text: string): Promise<boolean> {
  try {
    await view.navigator.clipboard.writeText(text);
    return true;
  } catch {
    const doc = view.document;
    const field = doc.createElement("textarea");
    field.value = text;
    field.style.cssText = "position:fixed;opacity:0";
    const focused = doc.activeElement as HTMLElement | null;
    doc.body.append(field);
    field.select();
    let done = false;
    try {
      done = doc.execCommand("copy");
    } catch {
      // not allowed either
    }
    field.remove();
    focused?.focus?.({ preventScroll: true });
    return done;
  }
}
