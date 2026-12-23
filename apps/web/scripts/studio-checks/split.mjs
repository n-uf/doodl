// The sidebar's split between the list of marks and the text of the selected one, with 10 shapes of different text
// lengths: the selected row must stay inside the list.

import { collectErrors, themedContext } from "./lib.mjs";

const SHAPES = 10;

/**
 * The document's text blocks a shape may be drawn over: headings, paragraphs and list items that hold no other such
 * block, so no two overlap and a drag never starts on an earlier shape.
 */
const LEAVES = "#memo h1, #memo h2, #memo h3, #memo p, #memo li";

/**
 * Draws rectangles over one block after another until the sidebar lists SHAPES of them, and returns how many it lists.
 * A drag that draws nothing is passed over and the next block is tried.
 */
async function drawShapes(page, height) {
  const rows = page.locator("#mlist .xr");
  const blocks = await page.evaluate((leaves) => {
    const all = [...document.querySelectorAll(leaves)];
    return all
      .map((element, index) => ({ element, index }))
      .filter(
        ({ element }) =>
          !element.querySelector("h1, h2, h3, p, li") &&
          element.textContent.trim().length > 12 &&
          element.checkVisibility({ visibilityProperty: true }),
      )
      .map(({ index }) => index);
  }, LEAVES);
  await page.keyboard.press("r");
  for (const index of blocks) {
    const count = await rows.count();
    if (count >= SHAPES) break;
    const t = await page.evaluate(
      ([leaves, at]) => {
        const element = document.querySelectorAll(leaves)[at];
        element.scrollIntoView({ block: "center" });
        const r = element.getBoundingClientRect();
        return [r.x, r.y, r.right, r.bottom];
      },
      [LEAVES, index],
    );
    await page.waitForTimeout(120);
    const top = Math.max(20, t[1] - 2);
    const bottom = Math.min(height - 30, t[3] + 2);
    await page.mouse.move(t[0] - 3, top);
    await page.mouse.down();
    await page.mouse.move(t[0] + 60, top + 16, { steps: 3 });
    await page.mouse.move(t[2] - 2, bottom, { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(600);
  return rows.count();
}

async function atSize({ browser, url, out, ok }, width, height) {
  const context = await themedContext(browser, "light", { viewport: { width, height } });
  const page = await context.newPage();
  const errors = collectErrors(page);
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const name = `split-${width}x${height}`;
  const count = await drawShapes(page, height);
  // Without the ten shapes the layout can't be judged: this is a failure of the drawing, not of the split.
  if (count !== SHAPES) {
    await page.screenshot({ path: `${out}/split-${height}-drawing.png` });
    ok(`${name} drawing: ${SHAPES} shapes drawn`, false, `the sidebar lists ${count}; the layout was not judged`);
    await context.close();
    return;
  }
  ok(`${name} drawing: ${SHAPES} shapes drawn`, true);

  const rows = page.locator("#mlist .xr");
  const seen = [];
  const cut = [];
  for (let i = 0; i < count; i++) {
    await rows.nth(i).locator(".xid").click();
    await page.waitForTimeout(650);
    const split = await page.evaluate((index) => {
      const list = document.querySelector("#mlist").getBoundingClientRect();
      const text = document.querySelector("#sbtext").getBoundingClientRect();
      const row = document.querySelectorAll("#mlist .xr")[index].getBoundingClientRect();
      return {
        heights: `${Math.round(list.height)}/${Math.round(text.height)}`,
        inside: row.top >= list.top - 1 && row.bottom <= list.bottom + 1,
      };
    }, i);
    seen.push(split.heights);
    if (!split.inside) cut.push(i + 1);
    if (i === 1) await page.screenshot({ path: `${out}/split-${height}.png` });
  }
  console.log(`  ${name}: list/text px per selected shape:`, seen.join("  "));
  ok(`${name} selected row never cut`, cut.length === 0, cut.join(" "));
  ok(`${name} no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
  await context.close();
}

export default async function split(run) {
  for (const [width, height] of [[1512, 1070], [1440, 900], [1280, 640]]) await atSize(run, width, height);
}
