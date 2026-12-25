/**
 * The idle loader under anything a page and a person do, in any order: 320 random runs (each from its own seed) against a small
 * model of what should be. After every step the page is what the model says:
 * - no script is asked for while nothing wants the notes, and one at a time when something does;
 * - a `#doodl=` link is off the address before the loader's own script ends, and reaches the overlay;
 * - add-ons are put on in the order they came, without those taken off meanwhile;
 * - a failed load says so (`role="alert"`) and can be tried again;
 * - after `unmount()`, also in the middle of a load, nothing is on the page, and nothing comes.
 */
import { expect, it, vi } from "vitest";
import { serializeNotes } from "../notes";
import { encodeLink } from "../share";
import { saveNotes } from "../storage";
import { pagePath } from "../storage-key";
import { pageWith } from "./fixtures/link-notes";
import { openLoaderPage, turn } from "./loader-page";
import type { LoaderPage } from "./loader-page";
import { random } from "./random";
import type { Random } from "./random";

const RUNS = 320;
const STEPS = 14;
const doc = pageWith(1);
const link = await encodeLink(serializeNotes(doc, 0));
const ROUTES = ["/pricing", "/team", "/pricing#/a", "/pricing#/b", "/pricing#plain"];

interface Model {
  state: "idle" | "loading" | "loaded" | "unmounted";
  /** Script tags so far. */
  scripts: number;
  /** The last load failed, and no other has begun. */
  failed: boolean;
  adding: boolean;
  /** The link's payload the overlay is to get, and the path it was for. */
  fragment?: { payload: string; path: string };
  addonFragment?: string;
  /** Add-ons that are on, or wait, in order; and what they have said since the notes loaded. */
  addons: { name: string; gone: boolean; off: () => void }[];
}

/** What a run did, to see that the runs go through everything. */
const seen = new Map<string, number>();
const saw = (what: string): void => void seen.set(what, (seen.get(what) ?? 0) + 1);

async function run(r: Random, page: LoaderPage, trail: string[]): Promise<void> {
  const { win } = page;
  const stored = new Set(ROUTES.filter(() => r.chance(0.2)).map((route) => pagePath(new URL(route, "https://example.com"))));
  for (const path of stored) saveNotes(path, doc);
  const here = (): string => pagePath(win.location);
  const log: string[] = [];
  const m: Model = { state: "idle", scripts: 0, failed: false, adding: false, addons: [] };
  const wake = (): void => {
    if (m.state !== "idle") return;
    Object.assign(m, { state: "loading", scripts: m.scripts + 1, failed: false });
  };
  /** The page has another address. Another path with notes wakes the loader; the same path does not (a load of it that failed is for the person to try again). */
  let last: string | undefined;
  const arrive = (): void => {
    const changed = here() !== last;
    last = here();
    if (m.state === "loaded" || m.state === "unmounted") return;
    if (changed && stored.has(last)) wake();
  };
  /** The address has this link at its end. The loader has seen it: what is left of it? */
  const linkSeen = (kind: string, before: string): void => {
    if (kind === "notes") {
      expect(win.location.hash).toBe(before);
      m.fragment = { payload: link, path: here() };
    } else if (kind === "live") {
      expect(win.location.hash).toBe(`${before}#doodl-live=room`);
      m.addonFragment = "room";
    } else return;
    wake();
  };
  const LINKS: Record<string, string> = { none: "", notes: `#doodl=${link}`, live: "#doodl-live=room" };

  const kind = r.pick(["none", "none", "none", "notes", "live"]);
  const route = r.pick(["", "#/a"]);
  win.history.replaceState(null, "", `/pricing${route}${LINKS[kind]}`);
  trail.push(`start ${route}${kind} stored=${[...stored]}`);
  const notes = page.start();
  // (Before anything else on the page has a turn.)
  linkSeen(kind, route);
  arrive();
  let ready = 0;
  void notes.ready.then(() => ready++);
  const promises = new Set<Promise<unknown>>();

  const check = async (): Promise<void> => {
    await turn();
    expect(page.scripts()).toHaveLength(m.scripts);
    expect(page.asked).toHaveLength(m.scripts);
    expect(page.doc.querySelectorAll("doodl-notes")).toHaveLength(m.state === "unmounted" ? 0 : 1);
    expect(notes.isLoaded()).toBe(m.state === "loaded");
    if (m.state === "idle" || m.state === "loading") {
      expect(page.pill().hasAttribute("aria-busy")).toBe(m.state === "loading");
      expect(page.alert().childElementCount > 0).toBe(m.failed);
      expect(notes.getDocument().notes).toEqual([]);
      expect([log, page.handed, ready]).toEqual([[], [], 0]);
    }
    if (m.state === "loaded") {
      expect(notes.host.shadowRoot!.querySelector(".dock")).not.toBeNull();
      expect(page.handed).toHaveLength(1);
      expect(ready).toBe(1);
      expect(notes.getDocument().notes).toHaveLength(stored.has(here()) ? 1 : 0);
      // (The overlay asks for no script of its own.)
      expect(page.doc.scripts).toHaveLength(2);
    }
  };

  const steps: Record<string, () => void | Promise<void>> = {
    click() {
      if (m.state === "loaded" || m.state === "unmounted") return;
      (m.failed && r.chance(0.5) ? page.alert().querySelector("button")! : page.pill()).click();
      wake();
    },
    key() {
      if (m.state === "loaded") return;
      const inField = r.chance(0.3);
      const taken = page.toggleKey(inField ? page.get("#field") : undefined);
      expect(taken).toBe(!inField && m.state !== "unmounted");
      if (!taken) return;
      wake();
      m.adding = !m.adding;
    },
    async load() {
      const [one, two] = [notes.load(), notes.load()];
      if (m.state === "unmounted") return expect(one).rejects.toThrow("unmounted");
      if (m.state !== "loaded") expect(one).toBe(two);
      for (const promise of [one, two]) promises.add(promise);
      wake();
    },
    use() {
      const name = `a${m.addons.length}`;
      const off = notes.use({ name, setup: () => (log.push(`+${name}`), () => void log.push(`-${name}`)) });
      m.addons.push({ name, gone: m.state === "unmounted", off });
      if (m.state === "loaded") expect(log.pop()).toBe(`+${name}`);
      else expect(log).toEqual([]);
    },
    dispose() {
      if (m.addons.length === 0) return;
      const addon = r.pick(m.addons);
      addon.off();
      if (m.state === "loaded" && !addon.gone) expect(log.pop()).toBe(`-${addon.name}`);
      addon.gone = true;
      expect(log).toEqual([]);
    },
    navigate() {
      win.history.pushState(null, "", r.pick(ROUTES));
      win.dispatchEvent(new win.PopStateEvent("popstate"));
      arrive();
    },
    follow() {
      if (m.state === "loaded") return;
      const next = r.pick(["none", "notes", "live"]);
      const before = r.pick(["", "#/a", "#/b"]);
      win.history.pushState(null, "", `/pricing${before}${LINKS[next]}`);
      win.dispatchEvent(new win.HashChangeEvent("hashchange"));
      if (m.state === "unmounted") return;
      linkSeen(next, before);
      arrive();
    },
    async serve() {
      if (m.scripts === 0 || (m.state !== "loading" && m.state !== "unmounted")) return;
      saw(m.state === "loading" ? "loaded" : "served after unmount");
      const before = page.handed.length;
      await page.serve();
      if (m.state === "unmounted") return expect(page.handed).toHaveLength(before);
      m.state = "loaded";
      const [handed] = page.handed;
      const fragment = m.fragment?.path === here() ? m.fragment.payload : undefined;
      if (fragment) saw("link handed over");
      expect(handed!.fragment).toBe(fragment);
      expect(handed!.addonFragment?.payload).toBe(m.addonFragment);
      // The order they came in, without those that went.
      expect(log.splice(0)).toEqual(m.addons.filter(({ gone }) => !gone).map(({ name }) => `+${name}`));
      if (m.addons.some(({ gone }) => gone)) saw("add-on taken off before");
      expect(notes.adding).toBe(m.adding);
      if (m.adding) notes.stopDrawing();
      const overlay = await notes.ready;
      for (const promise of promises) expect(await promise.catch(() => overlay)).toBe(overlay);
    },
    async fail() {
      if (m.state !== "loading") return;
      saw("failed");
      if (m.scripts > 1) saw("tried again");
      await page.refuse();
      Object.assign(m, { state: "idle", failed: true, adding: false });
      for (const promise of promises) await expect(promise).rejects.toThrow("could not be loaded");
      promises.clear();
    },
    unmount() {
      if (r.chance(0.6)) return;
      saw(`unmounted while ${m.state}`);
      notes.unmount();
      const on = m.addons.filter(({ gone }) => !gone).map(({ name }) => `-${name}`);
      expect(log.splice(0).sort()).toEqual(m.state === "loaded" ? on.sort() : []);
      for (const addon of m.addons) addon.gone = true;
      m.state = "unmounted";
    },
  };

  await check();
  for (let step = 0; step < STEPS; step++) {
    const name = r.pick(Object.keys(steps));
    trail.push(`${name} (${m.state})`);
    await steps[name]!();
    await check();
  }
}

it(`does what the model says in ${RUNS} random runs`, async () => {
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown): void => void unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  try {
    for (let seed = 0; seed < RUNS; seed++) {
      const page = openLoaderPage({ html: '<input id="field">' });
      const trail: string[] = [];
      try {
        await run(random(seed), page, trail);
      } catch (cause) {
        throw new Error(`seed ${seed}: ${trail.join(" > ")}\n${String(cause)}`, { cause });
      } finally {
        page.notes()?.unmount();
        page.close();
      }
    }
    await turn();
    expect(unhandled).toEqual([]);
  } finally {
    process.off("unhandledRejection", onUnhandled);
    error.mockRestore();
  }
  // (Every road was gone down, and not once only.)
  for (const what of ["loaded", "failed", "tried again", "link handed over", "add-on taken off before", "served after unmount", "unmounted while idle", "unmounted while loading", "unmounted while loaded"]) {
    expect(seen.get(what) ?? 0, what).toBeGreaterThan(5);
  }
}, 120_000);
