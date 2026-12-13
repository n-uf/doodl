// Two tabs of one page in one browser, one of them in a live session, over relays on this machine: the three cases of
// review r11. Notes drawn in the tab that is not in the session reach the others; coming back to the session does not
// say that the person changed its notes on their own; and the session's notes are still on the page when everyone has
// gone. (The tabs merge what they save: doodl-notes, "Several tabs on one page".)
//
//   pnpm --filter @n-uf/doodl-notes-live build
//   pnpm --filter @n-uf/doodl-notes-live exec node scripts/two-tabs.mjs
import { chromium } from "playwright";
import { startRelay } from "./relay.mjs";
import { startLiveTry } from "./try.mjs";

const relays = await Promise.all([20, 60, 100].map((delay) => startRelay({ delay })));
const site = await startLiveTry({ port: 5338, relays: relays.map(({ url }) => url) });
const launch = () => chromium.launch(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {});
const browsers = [await launch(), await launch()];
const errors = [];
let failed = 0;

async function context(browser) {
  const made = await browser.newContext({ viewport: { width: 1100, height: 800 } });
  await made.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(site.url).origin });
  // Everything the page says, in order, from the start: a message can be gone before it is looked at.
  await made.addInitScript(() => {
    window.__said = [];
    const listen = () => {
      const root = window.doodlNotes?.host.shadowRoot;
      if (!root) return void setTimeout(listen, 20);
      new MutationObserver(() => {
        const text = root.querySelector(".toast:not([hidden]) .msg")?.textContent;
        if (text && window.__said.at(-1) !== text) window.__said.push(text);
      }).observe(root, { subtree: true, childList: true, characterData: true, attributes: true });
    };
    listen();
  });
  return made;
}
async function open(where, url) {
  const page = await where.newPage();
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  await page.goto(url);
  await ready(page);
  return page;
}
const ready = (page) => page.waitForFunction(() => window.doodlNotes?.host.shadowRoot.querySelector(".dock .addon"));
const inside = (page, selector) => page.locator(`doodl-notes ${selector}`);
const comments = (page) => page.evaluate(() => window.doodlNotes.getDocument().notes.map(({ comment }) => comment).sort().join("|"));
const said = (page) => page.evaluate(() => window.__said);
/** Everyone in the list, as "name (note)". */
const people = (page) =>
  page.evaluate(() =>
    [...window.doodlNotes.host.shadowRoot.querySelectorAll(".live-people > li")]
      .map((row) => `${row.querySelector("input")?.value ?? row.querySelector(".live-name").textContent} (${row.querySelector(".live-note").textContent})`)
      .join(", "),
  );
async function box(page, [x1, y1, x2, y2], text) {
  if (await inside(page, ".launcher").isVisible()) await inside(page, ".launcher").click();
  await inside(page, '.dock [data-tool="rect"]').click();
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2);
  await page.mouse.move(x2, y2);
  await page.mouse.up();
  await inside(page, ".comment textarea").waitFor();
  await page.keyboard.type(text, { delay: 15 });
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
}
async function step(name, check, ms = 10000) {
  const from = Date.now();
  let last;
  while (Date.now() - from < ms) {
    last = await check().catch((error) => String(error));
    if (last === true) return console.log(`ok    ${name} (${Date.now() - from} ms)`);
    await new Promise((done) => setTimeout(done, 100));
  }
  failed++;
  console.log(`FAIL  ${name}: ${JSON.stringify(last)}`);
}
const has = (page, wanted) => async () => (await comments(page)) === wanted || comments(page);

try {
  const anns = await context(browsers[0]);
  const a = await open(anns, site.url);
  await inside(a, '.addon[data-addon="live"]').click();
  await inside(a, ".live input").fill("Ann");
  await inside(a, ".live-yes").click();
  await inside(a, ".live-people").waitFor();
  await a.waitForTimeout(300);
  const link = await a.evaluate(() => navigator.clipboard.readText());
  const bob = await open(await context(browsers[1]), link);
  await inside(bob, ".live input").fill("Bob");
  await inside(bob, ".live-yes").click();
  await step("Bob is in", async () => (await a.evaluate(() => window.doodlNotes.host.shadowRoot.querySelectorAll(".live-people > li").length)) === 2, 20000);
  // Ann's second tab of the page, not in the session.
  const b = await open(anns, site.url);

  await box(bob, [80, 300, 200, 360], "bob 1");
  await step("Bob's note reaches Ann's tab in the session", has(a, "bob 1"));
  await step("and her other tab, from the saved copy", has(b, "bob 1"));

  await box(b, [300, 300, 420, 360], "from B");
  await step("a note drawn in the tab that is not in the session reaches her session tab", has(a, "bob 1|from B"));
  await step("and Bob (r11: it was lost without a word)", has(bob, "bob 1|from B"));

  await box(a, [520, 300, 640, 360], "ann in A");
  await step("a note from the session tab reaches Bob", has(bob, "ann in A|bob 1|from B"));
  await step("and her other tab, which keeps its own", has(b, "ann in A|bob 1|from B"));

  // Bob changes a note her other tab has; that tab saves after that (r11: it wrote its old copy back over his change).
  await b.reload();
  await ready(b);
  await bob.evaluate(() => {
    const { host, getDocument } = window.doodlNotes;
    host.shadowRoot.querySelector(`.badge[aria-label="Open note ${getDocument().notes.length}"]`).click();
  });
  await inside(bob, ".card .text").click();
  await inside(bob, ".card textarea").fill("ann in A, by Bob");
  await bob.keyboard.press("Escape");
  await bob.keyboard.press("Escape");
  await step("Bob's change reaches her session tab", has(a, "ann in A, by Bob|bob 1|from B"));
  await box(b, [80, 450, 200, 510], "B again");
  await step("and what her other tab draws then reaches Bob, his change kept", has(bob, "B again|ann in A, by Bob|bob 1|from B"));

  await a.reload();
  await ready(a);
  if (!(await inside(a, ".live-people").isVisible())) await inside(a, '.addon[data-addon="live"]').click();
  await step("her session tab comes back into the session by itself", async () => (await people(a)) === "Ann (You, host), Bob ()" || people(a), 20000);
  await step("with all the notes", has(a, "B again|ann in A, by Bob|bob 1|from B"));
  await a.waitForTimeout(3000);
  await step("and is not told that she changed the session's notes meanwhile (r11: a false message)", async () => !(await said(a)).some((text) => /on your own|meanwhile/.test(text)) || said(a), 1000);
  await step("Bob still has the same four", has(bob, "B again|ann in A, by Bob|bob 1|from B"), 1000);

  // Everyone else goes, and the tab that was never in the session saves last (r11: the session's notes were lost).
  await bob.context().close();
  await a.close();
  await box(b, [300, 450, 420, 510], "B last");
  await b.reload();
  await ready(b);
  await step("when everyone else has gone, the session's notes are still on the page", has(b, "B again|B last|ann in A, by Bob|bob 1|from B"));
} catch (error) {
  failed++;
  console.log("FAIL ", error.message);
} finally {
  const ours = [...new Set(errors)].filter((text) => !text.includes("WebSocket connection to"));
  console.log(ours.length ? `console errors:\n  ${ours.join("\n  ")}` : "no console errors of ours");
  await Promise.all(browsers.map((browser) => browser.close()));
  await site.close();
  await Promise.all(relays.map((relay) => relay.close()));
  process.exit(failed ? 1 : 0);
}
