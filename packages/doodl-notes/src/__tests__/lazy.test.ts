/**
 * The idle loader, on a page in jsdom: what wakes it, what it hands to the overlay, and what it takes with it. (Random orders
 * of all this are in `lazy-property.test.ts`, the addresses and the browser's checks in `runtime-url-property.test.ts`.)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AddonHost } from "../addons";
import { hasNotesFragment } from "../fragment";
import { mountLazy } from "../lazy";
import { LAZY_CSS } from "../lazy-css";
import { parseNotes, serializeNotes } from "../notes";
import { mount } from "../overlay";
import { SETTINGS_KEY } from "../settings";
import { encodeLink } from "../share";
import { loadNotes, saveNotes } from "../storage";
import { STORAGE_PREFIX, UNREADABLE_PREFIX, hasStoredNotes, storageKey } from "../storage-key";
import { pageWith } from "./fixtures/link-notes";
import { openLoaderPage, turn } from "./loader-page";
import type { LoaderPage } from "./loader-page";

const link = await encodeLink(serializeNotes(pageWith(2), 0));

let page: LoaderPage;
let errors: ReturnType<typeof vi.spyOn>;
const open = (options?: Parameters<typeof openLoaderPage>[0]): LoaderPage => (page = openLoaderPage(options));
beforeEach(() => void (errors = vi.spyOn(console, "error").mockImplementation(() => {})));
afterEach(() => {
  if (page.win.doodlNotes) page.notes().unmount();
  page.close();
  errors.mockRestore();
});
const hosts = (): number => page.doc.querySelectorAll("doodl-notes").length;
const dock = (): Element | null => page.notes().host.shadowRoot!.querySelector(".dock");

describe("a page with nothing to show", () => {
  it("gets one button, asks for no script, and has a handle that answers", () => {
    open().start();
    expect(hosts()).toBe(1);
    expect(page.pill().textContent).toBe("Notes");
    expect(page.asked).toEqual([]);
    const notes = page.notes();
    expect(notes.isLoaded()).toBe(false);
    expect(notes.getBrief()).toBe("");
    const doc = notes.getDocument();
    expect(doc.notes).toEqual([]);
    expect(parseNotes(serializeNotes(doc))).toMatchObject({ page: { url: "https://example.com/pricing" }, notes: [] });
  });

  it("leaves nothing behind when it is unmounted, and does nothing after", async () => {
    open().start();
    const notes = page.notes();
    notes.unmount();
    notes.unmount();
    expect(hosts()).toBe(0);
    expect(page.toggleKey()).toBe(false);
    await expect(notes.load()).rejects.toThrow("unmounted");
    expect(notes.importNotes("{}")).toEqual({ ok: false, added: 0, message: "Unmounted." });
    notes.use({ name: "late", setup: () => expect.unreachable() })();
    expect(page.asked).toEqual([]);
  });

  it("is one per page: a second tag leaves the first, and `mountLazy` returns it", () => {
    open().start();
    const first = page.notes();
    expect(page.start()).toBe(first);
    expect(mountLazy()).toBe(first);
    expect(hosts()).toBe(1);
  });
});

describe("what loads the notes", () => {
  it("a press on the button: the bar takes its place, and the focus", async () => {
    open().start();
    page.pill().focus();
    page.pill().click();
    page.pill().click();
    expect(page.pill().getAttribute("aria-busy")).toBe("true");
    expect(page.scripts()).toHaveLength(1);
    await page.serve();
    expect(hosts()).toBe(1);
    expect(dock()).not.toBeNull();
    expect(page.notes().isLoaded()).toBe(true);
    expect(page.notes().adding).toBe(false);
    expect(page.notes().host.shadowRoot!.activeElement?.className).toContain("launcher");
  });

  it("the toggle key, which starts adding as it does with the overlay there; not from a field, and not when it is off", async () => {
    open({ html: '<input id="field"><div id="own" role="textbox" tabindex="0"></div>' }).start();
    expect(page.toggleKey(page.get("#field"))).toBe(false);
    expect(page.toggleKey(page.get("#own"))).toBe(false);
    expect(page.toggleKey(undefined, { shiftKey: false })).toBe(false);
    expect(page.toggleKey(undefined, { repeat: true })).toBe(false);
    expect(page.asked).toEqual([]);
    expect(page.toggleKey()).toBe(true);
    await page.serve();
    expect(page.notes().adding).toBe(true);
  });

  it("no key, with `data-keys` or `data-key` off or the person's own switch", () => {
    for (const [attributes, stored] of [[{ "data-keys": "off" }, {}], [{ "data-key": "none" }, {}], [{}, { keys: false }]] as const) {
      open({ attributes });
      page.win.localStorage.setItem(SETTINGS_KEY, JSON.stringify(stored));
      page.start();
      expect(page.toggleKey()).toBe(false);
      expect(page.pill().title).toBe("Notes");
      page.notes().unmount();
      page.close();
    }
    open({ attributes: { "data-key": "Ctrl+." } }).start();
    expect(page.toggleKey()).toBe(false);
    expect(page.toggleKey(undefined, { key: ".", code: "Period", altKey: false, shiftKey: false, ctrlKey: true })).toBe(true);
  });

  it("notes in storage, at the start or on a route the app goes to without an event", async () => {
    open();
    saveNotes("/team", pageWith(1));
    page.start();
    expect(page.asked).toEqual([]);
    page.win.history.pushState(null, "", "/team");
    await page.settle(700);
    expect(page.scripts()).toHaveLength(1);
    await page.serve();
    expect(page.notes().getDocument().notes).toHaveLength(1);
    page.notes().unmount();

    expect(page.start()).toBe(page.notes());
    expect(page.scripts()).toHaveLength(2);
  });

  it("`importNotes`, which answers with a promise then, and at once when the notes are there", async () => {
    open().start();
    const doc = pageWith(2);
    const result = page.notes().importNotes(doc);
    expect(result).toBeInstanceOf(Promise);
    await page.serve();
    expect(await result).toMatchObject({ ok: true, added: 2 });
    expect(page.notes().importNotes(serializeNotes(doc))).toMatchObject({ ok: true, added: 0 });
    expect(page.notes().getDocument().notes).toHaveLength(2);
    expect(page.notes().getBrief()).toContain("Note 1 of 2");
  });

  it("not a mouse over the button, or the focus on it: those ask for the file ahead, once", async () => {
    open({ attributes: { nonce: "n0" } }).start("sha384-abc");
    const enter = (pointerType: string): boolean => page.pill().dispatchEvent(new page.win.PointerEvent("pointerenter", { pointerType }));
    enter("touch");
    expect(page.asked).toEqual([]);
    enter("mouse");
    enter("mouse");
    page.pill().focus();
    expect(page.asked).toHaveLength(1);
    const [preload] = page.asked as HTMLLinkElement[];
    expect([preload!.localName, preload!.rel, preload!.getAttribute("as"), preload!.href]).toEqual(["link", "preload", "script", "https://example.com/js/doodl-notes.js"]);
    expect([preload!.getAttribute("integrity"), preload!.getAttribute("nonce")]).toEqual(["sha384-abc", "n0"]);
    expect(page.notes().isLoaded()).toBe(false);
    page.notes().unmount();
    expect(preload!.isConnected).toBe(false);
  });
});

describe("a link in the address", () => {
  it("with notes is taken off it before the next script runs, and its notes are shown", async () => {
    open({ hash: `#/plans#doodl=${link}` }).start();
    expect(page.win.location.hash).toBe("#/plans");
    expect(page.scripts()).toHaveLength(1);
    await page.serve();
    expect(page.handed[0]).toMatchObject({ fragment: link });
    await vi.waitFor(() => expect(page.notes().host.shadowRoot!.querySelector(".shared")!.textContent).toBe("Shared notes (2), read-only."));
    // (Shown, and not the person's own.)
    expect(page.notes().getDocument().notes).toEqual([]);
  });

  it("is dropped when the app goes to another route while the notes load, as the overlay does", async () => {
    open({ hash: `#doodl=${link}` }).start();
    page.win.history.pushState(null, "", "/elsewhere");
    await page.serve();
    expect(page.handed[0]!.fragment).toBeUndefined();
  });

  it("of an add-on loads the notes and stays until the add-on has it, also when a router took it off", async () => {
    open({ hash: "#doodl-live=room" }).start();
    let host!: AddonHost;
    page.notes().use({ name: "live", setup: (given) => void (host = given) });
    expect(page.win.location.hash).toBe("#doodl-live=room");
    page.win.history.replaceState(null, "", "/pricing");
    await page.serve();
    expect(host.linkPayload).toBe("room");
  });

  it("pasted into the open page loads them too", async () => {
    open().start();
    page.win.location.hash = `#doodl=${link}`;
    await vi.waitFor(() => expect(page.scripts()).toHaveLength(1));
    expect(hasNotesFragment()).toBe(false);
    await page.serve();
    expect(page.handed[0]).toMatchObject({ fragment: link });
  });
});

describe("the handle", () => {
  it("is the same object before and after, with all of the overlay's in it", async () => {
    open().start();
    const notes = page.notes();
    const { ready, load, isLoaded } = notes;
    expect(notes.toggle).toBeUndefined();
    void notes.load();
    await page.serve();
    expect(page.notes()).toBe(notes);
    expect([notes.ready, notes.load, notes.isLoaded]).toEqual([ready, load, isLoaded]);
    const overlay = await ready;
    expect(await load()).toBe(overlay);
    for (const name of Object.keys(overlay)) expect(notes, name).toHaveProperty(name);
    expect(notes.host).toBe(overlay.host);
    notes.startDrawing();
    expect([notes.state, notes.adding]).toEqual(["drawing", true]);
    notes.unmount();
    expect(hosts()).toBe(0);
    expect(page.scripts()[0]!.isConnected).toBe(false);
  });

  it("puts a refused add-on in the console and goes on with the others", async () => {
    open().start();
    const names: string[] = [];
    const addon = (name: string) => ({ name, setup: () => void names.push(name) });
    page.notes().use(addon("Not A Name"));
    page.notes().use(addon("good"));
    page.pill().click();
    await page.serve();
    expect(names).toEqual(["good"]);
    expect(errors).toHaveBeenCalledOnce();
  });

  it("adds an add-on's own add-on at the end", async () => {
    open().start();
    const names: string[] = [];
    page.notes().use({ name: "one", setup: () => (names.push("one"), void page.notes().use({ name: "three", setup: () => void names.push("three") })) });
    page.notes().use({ name: "two", setup: () => void names.push("two") });
    page.pill().click();
    await page.serve();
    expect(names).toEqual(["one", "two", "three"]);
  });

  it("takes an overlay that is on the page already as it is", async () => {
    open();
    const overlay = mount();
    page.start();
    await page.serve();
    expect(page.notes().host).toBe(overlay.host);
    expect(hosts()).toBe(1);
  });
});

describe("when loading fails", () => {
  it("says so where it is read out, keeps the button, and tries again", async () => {
    open().start();
    const loading = page.notes().load();
    const refused = expect(loading).rejects.toThrow("could not be loaded");
    await page.refuse();
    await refused;
    expect(page.pill().hasAttribute("aria-busy")).toBe(false);
    expect(page.alert().textContent).toContain("The notes could not be loaded.");
    expect(page.scripts()[0]!.isConnected).toBe(false);
    const again = page.alert().querySelector("button")!;
    again.focus();
    again.click();
    expect(page.alert().childElementCount).toBe(0);
    expect(page.notes().host.shadowRoot!.activeElement).toBe(page.pill());
    expect(page.scripts()).toHaveLength(2);
    await page.serve();
    expect(page.notes().isLoaded()).toBe(true);
  });

  it("because the file is another one, it says that, and mounts nothing", async () => {
    open().start();
    const refused = expect(page.notes().load()).rejects.toThrow("not the doodl-notes.js this loader needs");
    page.scripts()[0]!.dispatchEvent(new page.win.Event("load"));
    await refused;
    expect(page.notes().isLoaded()).toBe(false);
  });

  it("because the page is gone from it, it says nothing", async () => {
    open().start();
    const loading = page.notes().load();
    page.notes().unmount();
    await page.serve();
    await expect(loading).rejects.toThrow("unmounted");
    expect(page.handed).toEqual([]);
    expect(hosts()).toBe(0);
    expect(errors).not.toHaveBeenCalled();
  });
});

describe("the button", () => {
  it("stands where the person put the bar, in the look they chose, and not at all without a launcher", () => {
    open({ attributes: { "data-position": "top-left", "data-theme": "light" } });
    page.win.localStorage.setItem(SETTINGS_KEY, JSON.stringify({ dark: true, dock: { corner: "bottom-left", dx: 40, dy: 24 } }));
    page.start();
    const corner = page.pill().parentElement!;
    expect(corner.className).toBe("corner bottom left");
    expect([corner.style.getPropertyValue("--dx"), corner.style.getPropertyValue("--dy")]).toEqual(["40px", "24px"]);
    expect(page.notes().host.getAttribute("data-doodl-theme")).toBe("dark");
    page.notes().unmount();
    page.win.localStorage.clear();
    const bare = mountLazy({ launcher: false, position: "right" });
    expect(bare.host.shadowRoot!.querySelector<HTMLElement>(".pill")!.hidden).toBe(true);
    expect(bare.host.shadowRoot!.querySelector(".corner")!.className).toBe("corner bottom right mid");
    bare.unmount();
  });

  it("has the overlay's own tokens, light and dark, and its place on the page", () => {
    open();
    const overlay = readFileSync(join(__dirname, "../overlay.css"), "utf8");
    const declarations = (css: string, selector: string): Map<string, string> => {
      const from = css.indexOf(`${selector}{`) >= 0 ? css.indexOf(`${selector}{`) : css.indexOf(`${selector} {`);
      const body = css.slice(css.indexOf("{", from) + 1, css.indexOf("}", from));
      return new Map(body.split(";").map((line) => line.split(/:(.*)/s).map((part) => part?.replace(/\s*!important/, "").replace(/, /g, ",").trim()) as [string, string]).filter(([name]) => name));
    };
    for (const selector of [":host", ':host([data-doodl-theme="dark"])']) {
      const mine = declarations(LAZY_CSS, selector);
      const theirs = declarations(overlay.replace(/\/\*[\s\S]*?\*\//g, ""), selector);
      expect(mine.size, selector).toBeGreaterThan(5);
      for (const [name, value] of mine) expect(value, `${selector} ${name}`).toBe(theirs.get(name));
    }
    // (And none is used that is not set.)
    for (const [, name] of LAZY_CSS.matchAll(/var\((--[\w-]+)/g)) expect(LAZY_CSS.includes(`${name}:`) || ["--dx", "--dy"].includes(name!), name).toBe(true);
  });

  it("puts the page's nonce on its style element where there are no constructed style sheets", () => {
    open({ attributes: { nonce: "abc" } });
    Object.defineProperty(page.win, "CSSStyleSheet", { value: undefined });
    page.start();
    expect(page.notes().host.shadowRoot!.querySelector("style")!.getAttribute("nonce")).toBe("abc");
  });
});

describe("hasStoredNotes", () => {
  it("is true for what the overlay would show or tell of, and only that", () => {
    open();
    const store = page.win.localStorage;
    const texts: Record<string, string | undefined> = {
      none: undefined,
      notes: serializeNotes(pageWith(1)),
      deleted: serializeNotes({ ...pageWith(1), notes: [] }),
      broken: "{",
      other: '{"a":1}',
      nothing: "null",
      number: "5",
    };
    for (const [name, text] of Object.entries(texts)) {
      if (text !== undefined) store.setItem(storageKey(`/${name}`), text);
      const loaded = loadNotes(`/${name}`);
      expect(hasStoredNotes(`/${name}`), name).toBe(loaded.kind === "unreadable" || (loaded.kind === "ok" && loaded.document.notes.length > 0));
    }
    expect(UNREADABLE_PREFIX.startsWith(STORAGE_PREFIX)).toBe(false);
    // (This page's own path, unless one is named.)
    expect(hasStoredNotes()).toBe(false);
    saveNotes("/pricing", pageWith(1));
    expect(hasStoredNotes()).toBe(true);
    Object.defineProperty(page.win, "localStorage", { get: () => { throw new Error("blocked"); } });
    expect(hasStoredNotes()).toBe(false);
  });
});

it("mountLazy loads the same overlay with `import()`", async () => {
  open();
  const notes = mountLazy();
  expect(notes.isLoaded()).toBe(false);
  const overlay = await notes.load();
  expect(notes.host).toBe(overlay.host);
  expect(hosts()).toBe(1);
  expect(page.asked).toEqual([]);
  notes.unmount();
  await turn();
  expect(hosts()).toBe(0);
});
