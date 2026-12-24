/**
 * The html blocks of the two READMEs (doodl-notes, doodl-notes-live), each pasted as it is into the head of an empty page and
 * loaded in real Chromium: what a reader copies has to work. The files come from the demo's build, at the addresses the
 * block names: the page's own, or a CDN's on another origin, as a CDN serves them. Nothing goes to the network.
 */
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { chromium } from "playwright";
import type { Browser, Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildDemo } from "../../scripts/build.mjs";
import { codeBlocks } from "../../../../scripts/readme-check.mjs";

const SITE = "https://site.example";
const CDN = "https://unpkg.com";

const readme = async (name: string) => codeBlocks(await readFile(join(import.meta.dirname, `../../../${name}/README.md`), "utf8"));
const [notes, live] = await Promise.all([readme("doodl-notes"), readme("doodl-notes-live")]);
const html = [...notes.map((block) => ({ ...block, of: "doodl-notes" })), ...live.map((block) => ({ ...block, of: "doodl-notes-live" }))].filter(({ lang }) => lang === "html");

let dist: string;
let browser: Browser;
beforeAll(async () => {
  dist = await buildDemo();
  browser = await chromium.launch({ headless: true, ...(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {}) });
});
afterAll(() => browser?.close());

/** A page with `block` in its head. `sockets` has every relay that was asked for, `files` every script. */
async function open(block: string, headers: Record<string, string> = {}) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  const page = await context.newPage();
  const errors: string[] = [];
  const files: string[] = [];
  const sockets: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => void (["error", "warning"].includes(message.type()) && errors.push(message.text())));
  // (Taken, and never answered: a session that waits for someone.)
  await page.routeWebSocket(/.*/, (socket) => void sockets.push(new URL(socket.url()).origin));
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === SITE && url.pathname === "/") {
      return route.fulfill({ contentType: "text/html", headers, body: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>A page</title>\n${block}\n</head><body><h1>Pricing</h1></body></html>` });
    }
    // (The site's own files are at its root, a CDN's in the package's folder.)
    const known = url.origin === SITE ? /^\/[\w-]+\.js$/ : /^\/@n-uf\/doodl-notes(-live)?\/dist\/[\w-]+\.js$/;
    if (![SITE, CDN].includes(url.origin) || !known.test(url.pathname)) return route.abort();
    files.push(url.href);
    return route.fulfill({ contentType: "text/javascript", headers: { "access-control-allow-origin": "*" }, body: await readFile(join(dist, basename(url.pathname))) });
  });
  await page.goto(`${SITE}/`);
  await page.waitForFunction(() => window.doodlNotes?.host?.isConnected);
  return { page, errors, files, sockets, close: () => context.close() };
}

const button = (page: Page, name: RegExp) => page.getByRole("button", { name });
async function startSession(page: Page) {
  await button(page, /together, live/).click();
  await button(page, /Start and copy link/).click();
  await button(page, /^Copy link$|^Link copied$/).waitFor();
}

describe("the READMEs' html", () => {
  it("is found", () => {
    expect(html.filter(({ of }) => of === "doodl-notes").length).toBeGreaterThanOrEqual(4);
    expect(html.filter(({ of }) => of === "doodl-notes-live").length).toBeGreaterThanOrEqual(3);
  });

  it.each(html.map(({ of, line, code }) => [`${of}, line ${line}`, code] as const))("%s: puts the notes on the page, with what it adds", async (_name, code) => {
    const { page, errors, files, close } = await open(code);
    await button(page, /^Add note/).waitFor();
    for (const [file, name] of [["doodl-notes-live.js", /together, live/], ["doodl-notes-anywhere.js", /Use on another site/]] as const) {
      if (code.includes(file)) await button(page, name).waitFor();
      else expect(await button(page, name).count()).toBe(0);
    }
    // Every file the block names was loaded, once.
    expect(files.length).toBe([...code.matchAll(/src="/g)].length);
    expect(new Set(files).size).toBe(files.length);

    const key = /data-key="([^"]+)"/.exec(code)?.[1];
    if (key) expect(await button(page, /^Add note/).getAttribute("title")).toContain(key);
    const at = /data-position="([a-z]+)-([a-z]+)"/.exec(code);
    if (at) {
      const box = (await page.locator("doodl-notes .dock").boundingBox())!;
      expect(at[1] === "top" ? box.y : 800 - box.y - box.height).toBe(16);
      expect(at[2] === "left" ? box.x : 1200 - box.x - box.width).toBe(16);
    }
    expect(errors).toEqual([]);
    await close();
  });

  it("from a CDN, a session finds its room file beside the script, on the CDN", async () => {
    const block = html.find(({ of, code }) => of === "doodl-notes-live" && code.includes(CDN))!;
    const { page, files, sockets, close } = await open(block.code);
    await startSession(page);
    await expect.poll(() => files.at(-1)).toMatch(/^https:\/\/unpkg\.com\/@n-uf\/doodl-notes-live\/dist\/doodl-notes-room-\w+\.js$/);
    // "Nostr relays, twelve public ones"
    await expect.poll(() => new Set(sockets).size).toBe(12);
    await close();
  });

  it("the Content-Security-Policy of the live README is enough for its own relays", async () => {
    const policy = /^Content-Security-Policy: (.*)$/m.exec(live.find(({ lang }) => lang === "txt")!.code)![1]!;
    const block = html.find(({ code }) => code.includes("data-relays"))!;
    const relays = /data-relays="([^"]+)"/.exec(block.code)![1]!.split(",");
    const { page, errors, sockets, close } = await open(block.code, { "content-security-policy": policy });
    await startSession(page);
    await expect.poll(() => [...new Set(sockets)].sort()).toEqual([...relays].sort());
    expect(errors).toEqual([]);
    await close();
  });

  it("doodl-notes needs its script allowed, and nothing else but `data:` for its cursors", async () => {
    const block = html.find(({ code }) => code.includes(CDN) && !code.includes("anywhere"))!;
    const { page, errors, close } = await open(block.code, { "content-security-policy": `default-src 'none'; script-src ${CDN}; img-src data:` });
    await button(page, /^Add note/).click();
    await page.mouse.move(300, 300);
    await page.mouse.down();
    await page.mouse.move(500, 400, { steps: 5 });
    await page.mouse.up();
    await page.waitForFunction(() => window.doodlNotes?.getDocument().notes.length === 1);
    // (Its styles are there: the bar is where it belongs.)
    expect(await page.locator("doodl-notes .dock").evaluate((dock) => getComputedStyle(dock).position)).toBe("fixed");
    expect(errors).toEqual([]);
    await close();
  });
});
