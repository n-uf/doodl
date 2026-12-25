/**
 * A page in jsdom (see `page.ts`) with the tag of `doodl-notes.loader.js` on it. jsdom loads no script, so a test answers for
 * the network: `serve` runs the tag the loader has put on the page as `doodl-notes.js` would (it leaves the real `mount` on
 * it), and `refuse` fails it.
 */
import { HANDOFF, MANUAL } from "../handoff";
import type { Handoff, WithHandoff } from "../handoff";
import type { LazyNotesOverlay } from "../lazy-core";
import { startLoader } from "../loader";
import { mount } from "../overlay";
import type { MountOptions, NotesOverlay } from "../overlay";
import { openPage } from "./page";
import type { Page } from "./page";

export type Handle = LazyNotesOverlay & NotesOverlay;

export interface LoaderPage extends Page {
  /** The loader's own tag. */
  self: HTMLScriptElement;
  /** `window.doodlNotes`. */
  notes(): Handle;
  /** Run the loader, as its tag does. */
  start(baked?: string): Handle;
  /** Every element for a script that the loader put on the page, in order: script tags and preloads. */
  readonly asked: readonly HTMLElement[];
  /** The script tags among them. */
  scripts(): HTMLScriptElement[];
  /** What the loader handed to `mount`, one for each time that ran. */
  readonly handed: readonly (Handoff & { options: MountOptions })[];
  serve(): Promise<void>;
  refuse(): Promise<void>;
  pill(): HTMLButtonElement;
  alert(): HTMLElement;
  /** Press the toggle key with the focus on this element; true when the loader took it. */
  toggleKey(target?: Element, init?: KeyboardEventInit): boolean;
}

/** (The page's own `HTMLScriptElement.src` is resolved by jsdom, as in a browser.) */
export function openLoaderPage({ html = "", hash = "", src = "https://example.com/js/doodl-notes.loader.js", attributes = {} as Record<string, string> } = {}): LoaderPage {
  const page = openPage(html);
  const { win, doc } = page;
  if (hash) win.history.replaceState(null, "", hash);
  const self = doc.createElement("script");
  if (src) self.src = src;
  for (const [name, value] of Object.entries(attributes)) self.setAttribute(name, value);
  doc.head.append(self);

  const asked: HTMLElement[] = [];
  const append = doc.head.append.bind(doc.head);
  doc.head.append = (...nodes) => {
    asked.push(...(nodes as HTMLElement[]));
    append(...nodes);
  };
  const handed: (Handoff & { options: MountOptions })[] = [];
  const recording = (options: MountOptions = {}): NotesOverlay => {
    handed.push({ ...(options as WithHandoff)[HANDOFF], options });
    return mount(options);
  };
  const notes = (): Handle => win.doodlNotes as Handle;
  const scripts = (): HTMLScriptElement[] => asked.filter((each): each is HTMLScriptElement => each.localName === "script");
  const shadow = (): ShadowRoot => notes().host.shadowRoot!;
  const answer = async (type: "load" | "error"): Promise<void> => {
    scripts().at(-1)!.dispatchEvent(new win.Event(type));
    await turn();
  };
  return {
    ...page,
    self,
    notes,
    start(baked = "") {
      startLoader(self, baked);
      return notes();
    },
    asked,
    scripts,
    handed,
    serve() {
      const tag = scripts().at(-1)!;
      if (!tag.hasAttribute(MANUAL)) throw new Error("doodl-notes.js would mount by itself");
      Object.assign(tag, { [HANDOFF]: recording });
      return answer("load");
    },
    refuse: () => answer("error"),
    pill: () => shadow().querySelector<HTMLButtonElement>(".pill")!,
    alert: () => shadow().querySelector<HTMLElement>("[role=alert]")!,
    toggleKey(target = doc.body, init = {}) {
      const event = new win.KeyboardEvent("keydown", { key: "D", code: "KeyD", altKey: true, shiftKey: true, bubbles: true, composed: true, cancelable: true, ...init });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    },
  };
}

/** Let what waits on a promise run. */
export const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
