/**
 * Stage 3b acceptance, in real Chromium with real input: the script tag,
 * autosave and restore, "Copy for agent", single-page apps, and the idle cost.
 * See `vitest.e2e.config.ts` for how to run it.
 */
import { chromium } from "playwright";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { buildAgentBrief, parseNotes } from "../format";

interface Tryout {
  url: string;
  close(): Promise<void>;
}

// The same declaration as overlay.e2e.test.ts (both merge into one global).
interface OverlayHandle {
  state: string;
  getDocument(): { notes: Array<Record<string, any>> };
  toggle(): void;
  unmount(): void;
}
declare global {
  interface Window {
    overlay?: OverlayHandle;
    __raf?: number;
    __keyListeners?: () => Record<string, number>;
    __animTicks?: number;
  }
}

let tryout: Tryout;
let browser: Browser;

beforeAll(async () => {
  const mod = await import(new URL("../../scripts/try.mjs", import.meta.url).href);
  tryout = await mod.startTry();
  browser = await chromium.launch({
    headless: true,
    ...(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {}),
  });
});

afterAll(async () => {
  await browser?.close();
  await tryout?.close();
});

/** Counts the page's requestAnimationFrame calls. Runs before any page script. */
const COUNT_RAF = () => {
  window.__raf = 0;
  const native = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback: FrameRequestCallback) => {
    window.__raf = (window.__raf ?? 0) + 1;
    return native(callback);
  };
};

/**
 * The perf tests (titles start with "perf: ") measure time on a page that repaints by itself, and their limits do not hold
 * on a shared CI runner: they run only with `DOODL_PERF=1`, in the scheduled perf job (`.github/workflows/perf.yml`) or
 * locally with `pnpm --filter @n-uf/doodl-notes test:perf`. Without it they are skipped.
 */
const PERF = process.env.DOODL_PERF === "1";

/** Counts the window's live key listeners (keydown, keyup, keypress) by type. */
const COUNT_KEY_LISTENERS = () => {
  const live = new Set<string>();
  const ids = new WeakMap<object, number>();
  let next = 1;
  const key = (type: string, fn: unknown, capture: unknown): string => {
    const target = fn as object;
    if (!ids.has(target)) ids.set(target, next++);
    const useCapture = typeof capture === "boolean" ? capture : Boolean((capture as { capture?: boolean } | undefined)?.capture);
    return `${type}:${ids.get(target)}:${useCapture}`;
  };
  const add = window.addEventListener.bind(window);
  const remove = window.removeEventListener.bind(window);
  const isKey = (type: string) => type === "keydown" || type === "keyup" || type === "keypress";
  window.addEventListener = ((type: string, fn: EventListener, opts?: unknown) => {
    const signal = typeof opts === "object" && opts !== null ? (opts as AddEventListenerOptions).signal : undefined;
    if (isKey(type) && fn && !signal?.aborted) {
      const k = key(type, fn, opts);
      live.add(k);
      if (signal) signal.addEventListener("abort", () => live.delete(k), { once: true });
    }
    return add(type, fn, opts as AddEventListenerOptions);
  }) as typeof window.addEventListener;
  window.removeEventListener = ((type: string, fn: EventListener, opts?: unknown) => {
    if (isKey(type) && fn) live.delete(key(type, fn, opts));
    return remove(type, fn, opts as EventListenerOptions);
  }) as typeof window.removeEventListener;
  window.__keyListeners = () => {
    const counts: Record<string, number> = {};
    for (const entry of live) {
      const type = entry.split(":")[0] as string;
      counts[type] = (counts[type] ?? 0) + 1;
    }
    return counts;
  };
};

for (const dpr of [1, 2]) {
  describe(`stage 3b at DPR ${dpr}`, () => {
    const contexts: BrowserContext[] = [];
    afterEach(async () => {
      await Promise.all(contexts.splice(0).map((context) => context.close().catch(() => undefined)));
    });

    interface Opened {
      page: Page;
      context: BrowserContext;
      errors: string[];
      requests: string[];
    }

    /** Open a fixture page. `waitOverlay: false` for a page that is not meant to have the overlay yet. */
    async function open(
      path = "",
      options: { size?: { width: number; height: number }; init?: Array<() => void>; context?: BrowserContext; waitOverlay?: boolean } = {},
    ): Promise<Opened> {
      const context =
        options.context ??
        (await browser.newContext({ viewport: options.size ?? { width: 1440, height: 900 }, deviceScaleFactor: dpr }));
      if (!options.context) contexts.push(context);
      const page = await context.newPage();
      const errors: string[] = [];
      const requests: string[] = [];
      page.on("pageerror", (error) => errors.push(String(error)));
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      page.on("request", (request) => requests.push(request.url()));
      await page.addInitScript(COUNT_KEY_LISTENERS);
      await page.addInitScript(COUNT_RAF);
      for (const script of options.init ?? []) await page.addInitScript(script);
      await page.goto(new URL(path, tryout.url).href);
      if (options.waitOverlay !== false && !/nomount/.test(path)) await page.waitForFunction(() => window.overlay !== undefined);
      return { page, context, errors, requests };
    }

    const state = (page: Page) => page.evaluate(() => window.overlay?.state);
    const notes = (page: Page) => page.evaluate(() => window.overlay!.getDocument().notes);
    const testid = (page: Page, id: string) => page.locator(`[data-testid="${id}"]`);
    const stored = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);
    /** The overlay's keys in storage, but the settings (the hint seen, the person's switch for the keys): those are per origin, not per path. */
    const storageKeys = (page: Page) =>
      page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("doodl-notes:") && k !== "doodl-notes:settings").sort());

    async function circle(page: Page, target: Locator, pad = 14): Promise<void> {
      const box = (await target.boundingBox())!;
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      const rx = box.width / 2 + pad;
      const ry = box.height / 2 + pad;
      await page.mouse.move(cx + rx, cy);
      await page.mouse.down();
      for (let i = 1; i <= 40; i++) {
        const angle = (i / 40) * Math.PI * 2;
        await page.mouse.move(cx + rx * Math.cos(angle), cy + ry * Math.sin(angle));
      }
      await page.mouse.up();
      await page.waitForTimeout(50);
    }

    async function startDrawing(page: Page): Promise<void> {
      await page.keyboard.press("Alt+Shift+D");
      await page.waitForFunction(() => window.overlay?.state === "drawing");
    }

    /** Draw around an element and add a note with this comment, with real input. */
    async function addNote(page: Page, target: Locator, comment: string): Promise<void> {
      await target.scrollIntoViewIfNeeded();
      await startDrawing(page);
      await circle(page, target);
      await page.waitForFunction(() => window.overlay?.state === "commenting");
      await page.locator(".comment textarea").type(comment);
      await page.keyboard.press("Control+Enter");
      await endSession(page);
    }

    /** The session goes on after a note (back to drawing, the same tool and colour): Esc ends it. */
    async function endSession(page: Page): Promise<void> {
      await page.waitForFunction(() => window.overlay?.state === "drawing");
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => window.overlay?.state === "idle");
    }

    /** Does the first note canvas of this page cover the middle of the element? */
    async function noteCovers(page: Page, target: Locator, index = 0): Promise<boolean> {
      const note = await page.locator(".note canvas").nth(index).boundingBox();
      const button = await target.boundingBox();
      if (!note || !button) return false;
      const cx = button.x + button.width / 2;
      const cy = button.y + button.height / 2;
      return cx > note.x && cx < note.x + note.width && cy > note.y && cy < note.y + note.height;
    }

    const visibleNotes = (page: Page) => page.locator(".note:not([hidden])").count();

    it("circles the pricing button, comments with Backspace edits, autosaves, and the note is back on the button after a reload", async () => {
      const { page, errors } = await open();
      const cta = testid(page, "pricing-cta");
      await cta.scrollIntoViewIfNeeded();
      await startDrawing(page);
      await circle(page, cta);
      await page.waitForFunction(() => window.overlay?.state === "commenting");
      const field = page.locator(".comment textarea");
      await field.type("Make this bluee");
      await page.keyboard.press("Backspace");
      await page.keyboard.type("!");
      await page.keyboard.press("Backspace");
      await page.keyboard.press("Control+Enter");
      await endSession(page);
      expect(await covers(page, cta)).toBe(true);

      // Autosave: one key per path, 500 ms after the change; the stage 1 JSON, and no status.
      await page.waitForFunction(() => localStorage.getItem("doodl-notes:notes:/") !== null);
      const raw = (await stored(page, "doodl-notes:notes:/"))!;
      expect(raw).not.toMatch(/"status"/);
      const saved = parseNotes(raw);
      expect(saved.notes).toHaveLength(1);
      expect(saved.notes[0]!.comment).toBe("Make this blue");
      expect(saved.page.url).toBe(new URL("/", tryout.url).href);

      await page.reload();
      await page.waitForFunction(() => window.overlay !== undefined);
      await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note:not([hidden])").length === 1);
      expect(await covers(page, cta)).toBe(true);
      expect((await notes(page))[0]!.comment).toBe("Make this blue");
      expect((await notes(page))[0]!.status).toBeUndefined();

      // A note added and the page reloaded within 500 ms is kept too: the page hiding flushes the save.
      await addNote(page, testid(page, "team-cta"), "Talk to us stands out too");
      await page.reload();
      await page.waitForFunction(() => window.overlay !== undefined);
      await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note:not([hidden])").length === 2);
      expect((await notes(page)).map((n) => n.comment)).toEqual(["Make this blue", "Talk to us stands out too"]);

      // Reload keeps still only the one overlay and one toggle listener (no key listeners from autosave).
      expect(await page.evaluate(() => window.__keyListeners!())).toEqual({ keydown: 2 });
      expect(errors).toEqual([]);

      async function covers(p: Page, target: Locator): Promise<boolean> {
        await p.waitForTimeout(200);
        return noteCovers(p, target);
      }
    });

    it('"Copy for agent" copies the stage 1 brief, with statuses computed now; Download saves the brief and the notes file; nothing is sent', async () => {
      const { page, context, errors, requests } = await open();
      await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(tryout.url).origin });
      // No notes yet: nothing to copy.
      expect(await page.locator(".copy").getAttribute("aria-disabled")).toBe("true");
      await addNote(page, testid(page, "pricing-cta"), "Make this button stand out\nsecond line");
      await addNote(page, testid(page, "team-cta"), "Rename to Contact sales");
      expect(await page.locator(".copy").getAttribute("aria-disabled")).toBe("false");

      // The page changes after the notes were made: one anchor is removed, so its status must say so.
      await page.evaluate(() => document.querySelector('[data-testid="team-cta"]')!.remove());
      await page.waitForTimeout(100);

      const before = requests.length;
      await page.locator(".copy").click();
      // The button says it (its icon is a check; no toast for a success), and a screen reader is told.
      await page.locator(".copy[data-copied]").waitFor();
      expect(await page.locator('.sr[role="status"]').textContent()).toBe("Copied the brief for 2 notes");
      expect(await page.locator(".toast:not([hidden])").count()).toBe(0);
      const clip = await page.evaluate(() => navigator.clipboard.readText());

      // The layout of the stage 1 brief, line by line.
      const lines = clip.split("\n");
      const origin = new URL(tryout.url).href;
      expect(lines[0]).toBe("# Review notes: Overlay fixture: Lumen");
      expect(lines[1]).toBe("");
      expect(lines[2]).toBe(`- Page: ${origin}`);
      expect(lines[3]).toMatch(/^- Exported: \d{4}-\d\d-\d\dT[\d:.]+Z$/);
      expect(lines[4]).toBe("- Notes: 2 (1 exact, 1 lost)");
      expect(lines[5]).toBe("");
      expect(lines[6]).toMatch(/^These notes were drawn on the page in the browser by a person reviewing it\./);
      expect(lines[7]).toBe("");
      const headings = lines.filter((line) => /^#{1,2} /.test(line));
      expect(headings).toEqual(["# Review notes: Overlay fixture: Lumen", "## Note 1 of 2: drawing", "## Note 2 of 2: drawing", "## Notes JSON"]);
      const firstNote = lines.slice(lines.indexOf("## Note 1 of 2: drawing"), lines.indexOf("## Note 2 of 2: drawing"));
      expect(firstNote.slice(0, 5)).toEqual(["## Note 1 of 2: drawing", "", "> Make this button stand out", "> second line", ""]);
      const labels = firstNote.filter((line) => line.startsWith("- ")).map((line) => line.slice(2, line.indexOf(":")));
      expect(labels).toEqual([
        "Status",
        "Viewport",
        "Element",
        "Selector",
        "Element path",
        // The circle is anchored to the button it encloses, and the button has a test attribute.
        "Test attributes",
        "Classes",
        "Selected text",
        "Nearby text",
        "Marked",
        "Placement",
        "Box (document px)",
      ]);
      expect(firstNote).toContain("- Status: exact (found by its selector)");
      expect(firstNote.find((line) => line.startsWith("- Marked:"))).toBe("- Marked: freehand line");
      expect(firstNote.find((line) => line.startsWith("- Selected text:"))).toContain("Start free trial");
      expect(clip).toContain("- Status: lost (not found on the page;");

      // The notes JSON under the brief is the notes file, and the brief is exactly what the stage 1 builder makes of it.
      const fence = lines.indexOf("```json");
      expect(fence).toBeGreaterThan(0);
      expect(lines[lines.length - 2]).toBe("```");
      const doc = parseNotes(lines.slice(fence + 1, lines.length - 2).join("\n"));
      expect(doc.notes.map((note) => note.status)).toEqual(["exact", "lost"]);
      // Rebuilt by the stage 1 builder: the same brief. (The parser writes object keys in the format's own order,
      // the overlay in the order it built them, so the attached JSON is compared as data.)
      const rebuilt = buildAgentBrief(doc);
      const heading = "## Notes JSON";
      expect(rebuilt.slice(0, rebuilt.indexOf(heading))).toBe(clip.slice(0, clip.indexOf(heading)));
      const jsonOf = (text: string) => JSON.parse(text.slice(text.indexOf("```json") + 7, text.lastIndexOf("```")));
      expect(jsonOf(rebuilt)).toEqual(jsonOf(clip));

      // Downloads: the same brief as Markdown, and the notes file.
      await page.locator(".handoff").click();
      const [briefDownload] = await Promise.all([page.waitForEvent("download"), page.locator(".download-brief").click()]);
      expect(briefDownload.suggestedFilename()).toBe("127.0.0.1.agent-brief.md");
      const briefText = await (await import("node:fs/promises")).readFile((await briefDownload.path())!, "utf8");
      // The same brief, apart from the time of the export.
      const noTime = (text: string) => text.replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<time>");
      expect(noTime(briefText)).toBe(noTime(clip));
      await page.locator(".handoff").click();
      const [fileDownload] = await Promise.all([page.waitForEvent("download"), page.locator(".download-notes").click()]);
      expect(fileDownload.suggestedFilename()).toMatch(/\.doodl-notes\.json$/);
      const fileText = await (await import("node:fs/promises")).readFile((await fileDownload.path())!, "utf8");
      expect(parseNotes(fileText).notes.map((note) => note.status)).toEqual(["exact", "lost"]);

      // Nothing was sent anywhere by any of it.
      expect(requests.slice(before)).toEqual([]);
      expect(errors).toEqual([]);
    });

    it("keeps each path's notes in a single-page app: swapping on pushState, back and forward, and a note drawn just after a route change", async () => {
      const { page, errors } = await open("spa/pricing");
      const link = (name: string) => page.locator(`a[data-link]`, { hasText: name });
      await addNote(page, testid(page, "pricing-cta"), "Pricing note");
      await page.waitForFunction(() => localStorage.getItem("doodl-notes:notes:/spa/pricing") !== null);
      expect(await visibleNotes(page)).toBe(1);

      // pushState fires no event: the 500 ms check sees the new path, and the notes of /spa/pricing go away.
      await link("About").click();
      await page.waitForFunction(() => location.pathname === "/spa/about");
      await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note").length === 0);
      expect(await notes(page)).toEqual([]);

      // A note drawn right after a route change belongs to the new path (no 500 ms wait).
      await link("Pricing").click();
      await link("About").click();
      await addNote(page, testid(page, "about-cta"), "About note");
      await page.waitForFunction(() => localStorage.getItem("doodl-notes:notes:/spa/about") !== null);
      expect(await storageKeys(page)).toEqual(["doodl-notes:notes:/spa/about", "doodl-notes:notes:/spa/pricing"]);
      expect(parseNotes((await stored(page, "doodl-notes:notes:/spa/pricing"))!).notes.map((n) => n.comment)).toEqual(["Pricing note"]);
      expect(parseNotes((await stored(page, "doodl-notes:notes:/spa/about"))!).notes.map((n) => n.comment)).toEqual(["About note"]);

      // Back (popstate) to /spa/pricing: its note is on its button again.
      await page.goBack();
      await page.waitForFunction(() => location.pathname === "/spa/pricing");
      await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note:not([hidden])").length === 1);
      await page.waitForTimeout(200);
      expect((await notes(page)).map((n) => n.comment)).toEqual(["Pricing note"]);
      expect(await noteCovers(page, testid(page, "pricing-cta"))).toBe(true);

      // Forward again: /spa/about keeps its own.
      await page.goForward();
      await page.waitForFunction(() => location.pathname === "/spa/about");
      await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note:not([hidden])").length === 1);
      await page.waitForTimeout(200);
      expect((await notes(page)).map((n) => n.comment)).toEqual(["About note"]);
      expect(await noteCovers(page, testid(page, "about-cta"))).toBe(true);

      // A hash route is a path of its own; a plain anchor is not.
      await page.locator('button[data-hash="#/one"]').click();
      await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note").length === 0);
      // A plain in-page anchor is not a route: the path is /spa/about again, with its note.
      await page.evaluate(() => {
        location.hash = "#plain";
      });
      await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note:not([hidden])").length === 1);
      expect((await notes(page)).map((n) => n.comment)).toEqual(["About note"]);

      // A reload on a path restores that path's notes, and only those.
      await page.reload();
      await page.waitForFunction(() => window.overlay !== undefined);
      await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note:not([hidden])").length === 1);
      expect((await notes(page)).map((n) => n.comment)).toEqual(["About note"]);
      expect(errors).toEqual([]);
    });

    it("says once, in the overlay, that storage is full; a blocked store does not break mounting", async () => {
      const full = await open("", {
        init: [
          () => {
            Storage.prototype.setItem = function () {
              throw new DOMException("full", "QuotaExceededError");
            };
          },
        ],
      });
      await addNote(full.page, testid(full.page, "pricing-cta"), "Not saved");
      await full.page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".toast:not([hidden])") !== null);
      const message = (await full.page.locator(".toast").textContent())!;
      expect(message).toMatch(/could not be saved/i);
      expect(message).toMatch(/Copy for agent/);
      await full.page.locator(".toast").click();
      await addNote(full.page, testid(full.page, "team-cta"), "Not saved either");
      await full.page.waitForTimeout(800);
      expect(await full.page.locator(".toast:not([hidden])").count()).toBe(0);
      // The notes are still there, in memory, and can still be exported.
      expect(await notes(full.page)).toHaveLength(2);
      expect(full.errors).toEqual([]);

      const blocked = await open("", {
        init: [
          () => {
            Object.defineProperty(window, "localStorage", {
              get() {
                throw new DOMException("blocked", "SecurityError");
              },
            });
          },
        ],
      });
      expect(await state(blocked.page)).toBe("idle");
      await addNote(blocked.page, testid(blocked.page, "pricing-cta"), "Blocked");
      await blocked.page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".toast:not([hidden])") !== null);
      expect(await notes(blocked.page)).toHaveLength(1);
      expect(blocked.errors).toEqual([]);
    });

    it("reads data-key and data-theme from its script tag", async () => {
      const { page, errors } = await open("?nomount");
      await page.evaluate(() => {
        const script = document.createElement("script");
        script.src = "/doodl-notes.js";
        script.dataset.key = "Ctrl+.";
        script.dataset.theme = "dark";
        document.body.append(script);
      });
      await page.waitForFunction(() => (window as any).doodlNotes !== undefined);
      await page.evaluate(() => {
        window.overlay = (window as any).doodlNotes;
      });
      // The host carries a namespaced attribute, never a bare data-theme the page's own rules could match.
      expect(await page.evaluate(() => document.querySelector("doodl-notes")!.getAttribute("data-doodl-theme"))).toBe("dark");
      expect(await page.evaluate(() => document.querySelector("doodl-notes")!.hasAttribute("data-theme"))).toBe(false);
      expect(await page.evaluate(() => getComputedStyle(document.querySelector("doodl-notes")!).getPropertyValue("--doodl-notes-bg").trim())).toBe("#1e2024");
      await page.keyboard.press("Alt+Shift+D");
      expect(await state(page)).toBe("idle");
      await page.keyboard.press("Control+.");
      await page.waitForFunction(() => window.overlay?.state === "drawing");
      await page.keyboard.press("Escape");

      // data-key="off": only the buttons, and no key listener from the overlay at all.
      const off = await open("?nomount");
      await off.page.evaluate(() => {
        const script = document.createElement("script");
        script.src = "/doodl-notes.js";
        script.dataset.key = "off";
        document.body.append(script);
      });
      await off.page.waitForFunction(() => (window as any).doodlNotes !== undefined);
      expect(await off.page.evaluate(() => window.__keyListeners!())).toEqual({ keydown: 1 });
      expect(errors).toEqual([]);
      expect(off.errors).toEqual([]);
    });

    it("moves a note with its anchor when content above it changes only an inline style (the root's size is watched)", async () => {
      const { page, errors } = await open();
      const cta = testid(page, "pricing-cta");
      await addNote(page, cta, "Follow me");
      await page.waitForTimeout(200);
      expect(await noteCovers(page, cta)).toBe(true);
      // A style attribute change only (no class, no node): what a lazy image or a script-opened banner looks like.
      await page.evaluate(() => {
        (document.querySelector("article") as HTMLElement).style.paddingTop = "400px";
      });
      await page.waitForTimeout(400);
      expect(await noteCovers(page, cta)).toBe(true);
      expect(errors).toEqual([]);
    });

    it("follows its anchor when content above it changes by an inline style on a page whose html and body are 100% tall", async () => {
      const { page, errors } = await open("?fill");
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).height)).toBe("900px");
      const cta = testid(page, "pricing-cta");
      await addNote(page, cta, "Follow me");
      await page.waitForTimeout(200);
      expect(await noteCovers(page, cta)).toBe(true);
      // The root does not change size (it is as tall as the window), no node or class changes: only a style attribute.
      await page.evaluate(() => {
        (document.querySelector("article") as HTMLElement).style.paddingTop = "400px";
      });
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).height)).toBe("900px");
      await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelector(".note:not([hidden])") !== null);
      await page.waitForTimeout(700);
      expect(await noteCovers(page, cta)).toBe(true);
      expect(errors).toEqual([]);
    });

    it("mounts one overlay however many times the script, or the script and the library, are included", async () => {
      const { page, errors } = await open("?nomount");
      const before = await page.evaluate(() => window.__keyListeners!());
      await page.addScriptTag({ url: "/doodl-notes.js" });
      await page.evaluate(() => {
        (window as any).__first = (window as any).doodlNotes;
      });
      await page.addScriptTag({ url: "/doodl-notes.js" });
      await page.addScriptTag({ url: "/doodl-notes.js" });
      // The library from another bundle (its own copy of the module) does not mount a second one either.
      await page.addScriptTag({ url: "/overlay.js" });
      const result = await page.evaluate(() => {
        const api = (window as any).doodlNotesApi;
        const again = api.mount();
        return {
          hosts: document.querySelectorAll("doodl-notes").length,
          sameHandle: (window as any).doodlNotes === (window as any).__first,
          sameFromLibrary: again.host === (window as any).__first.host,
        };
      });
      expect(result).toEqual({ hosts: 1, sameHandle: true, sameFromLibrary: true });
      expect(await page.evaluate(() => window.__keyListeners!())).toEqual({ ...before, keydown: (before.keydown ?? 0) + 1 });

      // It works, and saves once.
      await page.evaluate(() => {
        window.overlay = (window as any).doodlNotes;
      });
      await addNote(page, testid(page, "pricing-cta"), "One overlay");
      await page.waitForFunction(() => localStorage.getItem("doodl-notes:notes:/") !== null);
      expect(parseNotes((await stored(page, "doodl-notes:notes:/"))!).notes.map((n) => n.comment)).toEqual(["One overlay"]);

      // Unmounting through the library's copy removes the one overlay, and a new mount works.
      await page.evaluate(() => (window as any).doodlNotesApi.unmount());
      expect(await page.locator("doodl-notes").count()).toBe(0);
      expect(await page.evaluate(() => window.__keyListeners!())).toEqual(before);
      await page.evaluate(() => (window as any).doodlNotesApi.mount());
      expect(await page.locator("doodl-notes").count()).toBe(1);
      expect(errors).toEqual([]);
    });

    it("keeps a comment being typed when the route changes: the note is saved under the path it was drawn on, and the swap follows", async () => {
      const { page, errors } = await open("spa/pricing");
      // The app's own navigation, as a script or a keyboard would trigger it: not a press on the page (while notes are added
      // a press on the page is the overlay's, it adds the note and starts the next mark).
      const goAbout = () => page.locator("a[data-link]", { hasText: "About" }).evaluate((anchor) => (anchor as HTMLElement).click());
      await testid(page, "pricing-cta").scrollIntoViewIfNeeded();
      await startDrawing(page);
      await circle(page, testid(page, "pricing-cta"));
      await page.waitForFunction(() => window.overlay?.state === "commenting");
      await page.locator(".comment textarea").type("Typed while the route changes");

      await goAbout();
      await page.waitForFunction(() => location.pathname === "/spa/about");
      await page.waitForTimeout(900);
      // The comment field is still open, with what was typed.
      expect(await state(page)).toBe("commenting");
      expect(await page.locator(".comment textarea").inputValue()).toBe("Typed while the route changes");
      await page.keyboard.press("Control+Enter");
      await page.waitForFunction(() => window.overlay?.state === "idle");

      // Saved under /spa/pricing, with that page's address; /spa/about has nothing, and is what is shown now.
      await page.waitForFunction(() => localStorage.getItem("doodl-notes:notes:/spa/pricing") !== null);
      const savedDoc = parseNotes((await stored(page, "doodl-notes:notes:/spa/pricing"))!);
      expect(savedDoc.notes.map((n) => n.comment)).toEqual(["Typed while the route changes"]);
      expect(savedDoc.page.url).toBe(new URL("/spa/pricing", tryout.url).href);
      expect(await stored(page, "doodl-notes:notes:/spa/about")).toBeNull();
      await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note").length === 0);
      expect(await notes(page)).toEqual([]);

      // Back: the note is on its button.
      await page.goBack();
      await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note:not([hidden])").length === 1);
      await page.waitForTimeout(200);
      expect(await noteCovers(page, testid(page, "pricing-cta"))).toBe(true);

      // Closing the box with Escape instead: the swap happens when the box closes, and the note (empty) is kept under the
      // page it was drawn on.
      await startDrawing(page);
      await circle(page, testid(page, "pricing-cta"));
      await page.waitForFunction(() => window.overlay?.state === "commenting");
      await goAbout();
      await page.waitForTimeout(900);
      expect(await state(page)).toBe("commenting");
      // (The session ends with the swap.)
      await page.keyboard.press("Escape");
      await page.waitForFunction(() => window.overlay?.state === "idle");
      await page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note").length === 0);
      await page.waitForFunction(() => JSON.parse(localStorage.getItem("doodl-notes:notes:/spa/pricing") ?? "{\"notes\":[]}").notes.length === 2);
      expect(parseNotes((await stored(page, "doodl-notes:notes:/spa/pricing"))!).notes).toHaveLength(2);
      expect(errors).toEqual([]);
    });

    describe("the idle cost", () => {
      interface Idle {
        /** All main-thread task time (Chrome's TaskDuration), which includes the browser's own rendering work. */
        taskMs: number;
        /** Time in JavaScript only (ScriptDuration): what the page's and the overlay's code cost. */
        scriptMs: number;
        raf: number;
      }

      /** Task time on the main thread (Chrome's TaskDuration) and animation frames requested, over `ms`. */
      async function idle(page: Page, ms = 3000): Promise<Idle> {
        const session = await page.context().newCDPSession(page);
        await session.send("Performance.enable");
        const taskSeconds = async () => {
          const { metrics } = await session.send("Performance.getMetrics");
          const get = (name: string) => metrics.find((metric) => metric.name === name)!.value;
          last = { script: get("ScriptDuration"), layout: get("LayoutDuration"), style: get("RecalcStyleDuration") };
          return get("TaskDuration");
        };
        let last = { script: 0, layout: 0, style: 0 };
        const rafBefore = await page.evaluate(() => window.__raf!);
        const before = await taskSeconds();
        const first = last;
        await page.waitForTimeout(ms);
        const after = await taskSeconds();
        const scriptMs = (last.script - first.script) * 1000;
        const rafAfter = await page.evaluate(() => window.__raf!);
        await session.detach();
        return { taskMs: (after - before) * 1000, scriptMs, raf: rafAfter - rafBefore };
      }

      /** Draw one note with real input, then store 20 copies of it (distinct ids) under the page's key, as autosave would. */
      async function seed20(path: string): Promise<{ page: Page; errors: string[]; context: BrowserContext }> {
        const first = await open(path);
        await addNote(first.page, testid(first.page, "pricing-cta"), "Seed");
        await first.page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith("doodl-notes:notes:")));
        await first.page.evaluate(() => {
          const key = Object.keys(localStorage).find((k) => k.startsWith("doodl-notes:notes:"))!;
          const doc = JSON.parse(localStorage.getItem(key)!);
          const one = doc.notes[0];
          doc.notes = Array.from({ length: 20 }, (_, i) => ({ ...one, id: `seed-${i}`, comment: `Seed note ${i + 1}` }));
          // (The first note is gone from the page: the saved copy says so, or the tab would take it for a note a stale read lost.)
          doc.deleted = { ...doc.deleted, [one.id]: Date.now() };
          localStorage.setItem(key, JSON.stringify(doc));
        });
        await first.page.reload();
        await first.page.waitForFunction(() => window.overlay !== undefined);
        await first.page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note:not([hidden])").length === 20);
        // Settle: placement passes, fonts, load.
        await first.page.waitForTimeout(1500);
        return first;
      }

      for (const fixture of ["", "animated.html"]) {
        const animated = fixture !== "";
        // The animated page's pair (DPR 1 and 2) is a perf test: skipped unless DOODL_PERF=1 (see PERF above).
        const run = animated && !PERF ? it.skip : it;
        const title = animated
          ? "perf: costs a page that animates an inline style no frames while idle, one key listener, script time within max(+5 ms, 2x) and task time within 5x of the page without the script; no frames after a draw session"
          : "costs the normal page nothing while idle: no frames, task time within 5 ms of the page without the script, one key listener; no frames after a draw session";
        run(title, async () => {
          // Three 3 s windows on each page; the figures compared are the smallest of the three, so one busy moment
          // on the machine (the runner, another process) does not decide the check.
          const WINDOWS = 3;
          const baseline = await open(`${fixture}?nomount`);
          await baseline.page.waitForTimeout(1500);
          const withoutRuns: Idle[] = [];
          for (let i = 0; i < WINDOWS; i++) withoutRuns.push(await idle(baseline.page));
          const baselineKeys = await baseline.page.evaluate(() => window.__keyListeners!());
          if (animated) expect(await baseline.page.evaluate(() => window.__animTicks!)).toBeGreaterThan(100);

          const seeded = await seed20(fixture);
          const { page, errors } = seeded;
          const withRuns: Idle[] = [];
          for (let i = 0; i < WINDOWS; i++) withRuns.push(await idle(page));
          if (animated) expect(await page.evaluate(() => window.__animTicks!)).toBeGreaterThan(200);

          const smallest = (runs: Idle[], pick: (run: Idle) => number) => Math.min(...runs.map(pick));
          const withScript = {
            taskMs: smallest(withRuns, (run) => run.taskMs),
            scriptMs: smallest(withRuns, (run) => run.scriptMs),
            raf: Math.max(...withRuns.map((run) => run.raf)),
          };
          const without = {
            taskMs: smallest(withoutRuns, (run) => run.taskMs),
            scriptMs: smallest(withoutRuns, (run) => run.scriptMs),
          };

          // No frame in any window.
          expect(withRuns.map((run) => run.raf)).toEqual(Array(WINDOWS).fill(0));
          if (!animated) {
            expect(withScript.taskMs - without.taskMs).toBeLessThanOrEqual(5);
          } else {
            // The page repaints every 16 ms by itself, so the browser's own rendering of 20 more canvases shows in
            // the task time (tens of ms over 3 s, and it varies). The real guards are the ones above and below: no
            // frame requested in any window (a placement every frame would show as one) and one key listener. The
            // time figures only catch a gross regression and are sized to hold on a slow, shared runner: script
            // time within max(without + 5 ms, 2x without), task time within 5x, each the smallest of three windows.
            expect(withScript.scriptMs).toBeLessThanOrEqual(Math.max(without.scriptMs + 5, without.scriptMs * 2));
            expect(withScript.taskMs).toBeLessThanOrEqual(without.taskMs * 5);
          }
          const keys = await page.evaluate(() => window.__keyListeners!());
          // The toggle, and nothing else.
          expect(keys).toEqual({ ...baselineKeys, keydown: (baselineKeys.keydown ?? 0) + 1 });
          const fixed = (runs: Idle[], pick: (run: Idle) => number) => runs.map((run) => pick(run).toFixed(2)).join("/");
          console.info(
            `idle ${fixture || "index"} dpr${dpr}: task ms without ${fixed(withoutRuns, (r) => r.taskMs)}, with ${fixed(withRuns, (r) => r.taskMs)}; script ms without ${fixed(withoutRuns, (r) => r.scriptMs)}, with ${fixed(withRuns, (r) => r.scriptMs)}; rAF ${withScript.raf}; keys ${JSON.stringify(keys)}`,
          );

          // A draw session that is left with Escape: frames stop again.
          await startDrawing(page);
          await page.waitForTimeout(300);
          await page.keyboard.press("Escape");
          expect(await state(page)).toBe("idle");
          await page.waitForTimeout(800);
          expect((await idle(page, 1500)).raf).toBe(0);

          // A draw session that ends in a note: frames stop again, with 21 notes.
          await addNote(page, testid(page, "team-cta"), "One more");
          await page.waitForTimeout(1000);
          const after = await idle(page, 1500);
          expect(after.raf).toBe(0);
          expect(await visibleNotes(page)).toBe(21);
          expect(await page.evaluate(() => window.__keyListeners!())).toEqual(keys);
          expect(errors).toEqual([]);
          expect(baseline.errors).toEqual([]);
        }, 180_000);
      }

      it("requests no frame on an animated page that has a lost note next to a normal one", async () => {
        const first = await open("animated.html");
        await addNote(first.page, testid(first.page, "pricing-cta"), "Found");
        await first.page.waitForFunction(() => localStorage.getItem("doodl-notes:notes:/animated.html") !== null);
        // A second note whose anchor is not on the page (an id that does not exist): it resolves as lost.
        await first.page.evaluate(() => {
          const key = "doodl-notes:notes:/animated.html";
          const doc = JSON.parse(localStorage.getItem(key)!);
          const lost = JSON.parse(JSON.stringify(doc.notes[0]));
          lost.id = "lost-1";
          lost.comment = "Lost";
          lost.target.selectors = [{ type: "CssSelector", value: "#does-not-exist" }];
          doc.notes.push(lost);
          localStorage.setItem(key, JSON.stringify(doc));
        });
        await first.page.reload();
        await first.page.waitForFunction(() => window.overlay !== undefined);
        await first.page.waitForFunction(() => document.querySelector("doodl-notes")!.shadowRoot!.querySelectorAll(".note").length === 2);
        await first.page.waitForTimeout(1500);
        // Within the 2 s grace period the missing anchor is still looked for: the note is not shown (or listed) yet.
        expect(await first.page.locator(".note:not([hidden])").count()).toBe(1);
        expect(await first.page.locator(".note[hidden]").count()).toBe(1);
        expect(await first.page.evaluate(() => window.__animTicks!)).toBeGreaterThan(50);
        // After it, the lost note is drawn dashed where it was recorded, and listed.
        await first.page.waitForFunction(() => document.querySelectorAll("doodl-notes")[0]!.shadowRoot!.querySelectorAll(".note.lost:not([hidden])").length === 1);
        await first.page.locator(".notes-list .warn").waitFor();
        expect(await first.page.locator(".notes-list").getAttribute("aria-label")).toBe("2 notes, 1 not found");
        await first.page.waitForTimeout(500);

        // Over the idle window: no frame, though the page changes inline styles all the time.
        const window1 = await idle(first.page);
        expect(window1.raf).toBe(0);
        expect((await idle(first.page, 1500)).raf).toBe(0);
        // The note that was found is still on its button.
        expect(await noteCovers(first.page, testid(first.page, "pricing-cta"))).toBe(true);
        expect(first.errors).toEqual([]);
      }, 60_000);
    });
  });
}
