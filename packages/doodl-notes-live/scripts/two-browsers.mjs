// Two separate browsers in one live session, over the public relays, with real input. Prints ok/FAIL per step and how
// long each took. Needs the network, so it is run by hand and not in CI.
//
//   pnpm --filter @n-uf/doodl-notes-live exec node scripts/two-browsers.mjs [shots-folder]
import { chromium } from "playwright";
import { startLiveTry } from "./try.mjs";

const shots = process.argv[2];
const site = await startLiveTry({ port: 5332 });
// (As in the e2e tests of doodl-notes: DOODL_CHROMIUM is an executable to use instead of Playwright's own.)
const launch = () => chromium.launch(process.env.DOODL_CHROMIUM ? { executablePath: process.env.DOODL_CHROMIUM } : {});
const browsers = [await launch(), await launch()];
let failed = 0;
const errors = [];
async function open(browser, url) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  await context.addInitScript(() => localStorage.setItem("doodl-notes:settings", localStorage.getItem("doodl-notes:settings") ?? '{"hint":true}'));
  const page = await context.newPage();
  page.on("pageerror", (error) => errors.push(String(error)));
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  await page.goto(url);
  await page.waitForFunction(() => window.doodlNotes?.host.shadowRoot.querySelector(".dock"));
  return page;
}
const notes = (page) => page.evaluate(() => window.doodlNotes.getDocument().notes.map(({ comment, color, pin }) => ({ comment, color, pin })));
const comments = async (page) => (await notes(page)).map((note) => note.comment).join("|");
const toast = (page) => page.evaluate(() => window.doodlNotes.host.shadowRoot.querySelector(".toast:not([hidden]) .msg")?.textContent ?? "");
async function step(name, check, ms = 5000) {
  const from = Date.now();
  let last;
  while (Date.now() - from < ms) {
    last = await check().catch((error) => String(error));
    if (last === true) return console.log(`ok    ${name} (${Date.now() - from} ms)`);
    await new Promise((done) => setTimeout(done, 25));
  }
  failed++;
  console.log(`FAIL  ${name}: ${JSON.stringify(last)}`);
}
async function box(page, [x1, y1, x2, y2], text) {
  const dock = page.locator("doodl-notes .dock");
  if (await page.locator("doodl-notes .launcher").isVisible()) await page.locator("doodl-notes .launcher").click();
  await dock.locator('[data-tool="rect"]').click();
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2);
  await page.mouse.move(x2, y2);
  await page.mouse.up();
  await page.locator("doodl-notes .comment textarea").waitFor();
  await page.keyboard.type(text, { delay: 15 });
}
const rest = async (page) => {
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
};

try {
  const a = await open(browsers[0], site.url);
  await box(a, [80, 250, 300, 330], "from A before");
  await rest(a);

  // B has a note of its own before it joins: it must stay B's.
  const b = await open(browsers[1], site.url);
  await box(b, [350, 400, 500, 460], "private to B");
  await rest(b);
  await b.waitForTimeout(700);

  await a.locator("doodl-notes .handoff").click();
  await a.locator("doodl-notes .menu .addon", { hasText: "Start live session" }).click();
  const link = await a.evaluate(async () => {
    const { room } = JSON.parse(sessionStorage.getItem("doodl-notes:live"));
    return `${location.href}#doodl-live=${room}`;
  });
  const loaded = await a.evaluate(() => performance.getEntriesByType("resource").filter((entry) => /room-/.test(entry.name)).length);
  console.log(`      connection code loaded only now: ${loaded === 1}; message: ${await toast(a)}`);

  await b.goto("about:blank");
  await b.goto(link);
  await b.waitForFunction(() => window.doodlNotes);
  console.log(`      the link's fragment is off the address: ${!(await b.evaluate(() => location.href)).includes("doodl")}`);
  await step("B connects and gets A's note", async () => (await comments(b)) === "from A before|private to B" || comments(b), 60000);
  await step("the dock says Live 2 in both", async () => (await Promise.all([a, b].map((page) => page.locator("doodl-notes .chip").textContent()))).join() === "Live 2,Live 2");
  await step("B's own note is not sent to A", async () => (await comments(a)) === "from A before" || comments(a));

  await box(b, [80, 420, 260, 500], "typed by B");
  await step("A sees what B types", async () => (await comments(a)).endsWith("typed by B") || comments(a));
  if (shots) {
    await a.screenshot({ path: `${shots}/a.png` });
    await b.screenshot({ path: `${shots}/b.png` });
  }
  await rest(b);

  // A undoes its own add: B's note stays.
  await a.locator("doodl-notes .dock .undo:visible").click();
  await step("A undoes its own note; B's note stays, in both", async () => ((await comments(a)) === "typed by B" && (await comments(b)) === "private to B|typed by B") || `${await comments(a)} / ${await comments(b)}`);
  await a.locator("doodl-notes .dock .redo:visible").click();
  await step("and redoes it", async () => (await comments(b)) === "from A before|private to B|typed by B" || comments(b));

  // Both edit the same note at once.
  const edit = async (page, text) => {
    // (By its number: the pins are not in the order of the notes after an undo.)
    await page.evaluate(() => {
      const { host, getDocument } = window.doodlNotes;
      host.shadowRoot.querySelector(`.badge[aria-label="Open note ${getDocument().notes.length}"]`).click();
    });
    await page.locator("doodl-notes .card .text").click();
    await page.locator("doodl-notes .card textarea").fill(text);
  };
  await Promise.all([edit(a, "A says"), edit(b, "B says")]);
  await step("the same note changed in both at once ends the same", async () => {
    const [x, y] = [(await notes(a)).at(-1).comment, (await notes(b)).at(-1).comment];
    return (x === y && /says$/.test(x)) || `${await comments(a)} / ${await comments(b)}`;
  });
  await rest(a);
  await rest(b);

  // A reload goes back in, and takes what it missed.
  await a.goto("about:blank");
  await step("B sees that A is gone", async () => (await b.locator("doodl-notes .chip").textContent()) === "Live", 60000);
  await box(b, [350, 250, 480, 320], "while A was away");
  await rest(b);
  await a.goto(site.url);
  await step("A is back after a reload and has what it missed", async () => (await comments(a)).endsWith("while A was away") || comments(a), 60000);

  await b.evaluate(() => window.doodlNotes.host.shadowRoot.querySelector(".handoff").click());
  await b.locator("doodl-notes .menu .addon", { hasText: "Leave" }).click();
  const before = await comments(a);
  await box(b, [520, 250, 650, 320], "after leaving");
  await b.waitForTimeout(1500);
  await step("after B leaves, nothing of B reaches A, and B keeps the notes", async () => ((await comments(a)) === before && (await notes(b)).length === 5) || `${await comments(a)} / ${await comments(b)}`);
} catch (error) {
  failed++;
  console.log("FAIL ", error.message);
} finally {
  console.log(errors.length ? `console errors:\n  ${[...new Set(errors)].join("\n  ")}` : "no console errors");
  await Promise.all(browsers.map((browser) => browser.close()));
  await site.close();
  process.exit(failed ? 1 : 0);
}
