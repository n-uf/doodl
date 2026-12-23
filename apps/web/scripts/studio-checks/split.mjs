// The sidebar's split between the list of marks and the text of the selected one, with 10 shapes of different text
// lengths: the selected row must stay inside the list.

import { collectErrors } from "./lib.mjs";

const SHAPES = 10;
/** Which of the document's text blocks each shape is drawn over. */
const BLOCKS = [0, 1, 4, 5, 6, 7, 2, 8, 10, 12];

async function atSize({ browser, url, out, ok }, width, height) {
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = collectErrors(page);
  await page.goto(url, { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  await page.keyboard.press("r");
  for (let i = 0; i < SHAPES; i++) {
    const t = await page.evaluate((index) => {
      const element = [...document.querySelectorAll("#memo h1, #memo p, #memo li, #memo h2, #memo section, #memo ul")].filter(
        (x) => x.textContent.trim().length > 12,
      )[index];
      element.scrollIntoView({ block: "center" });
      const r = element.getBoundingClientRect();
      return [r.x, r.y, r.right, r.bottom];
    }, BLOCKS[i]);
    await page.waitForTimeout(120);
    await page.mouse.move(t[0] - 6 + i, Math.max(20, t[1] - 4));
    await page.mouse.down();
    await page.mouse.move(t[0] + 60, t[1] + 12, { steps: 3 });
    await page.mouse.move(t[2] - 4 * i, Math.min(height - 30, t[3] + 4), { steps: 4 });
    await page.mouse.up();
    await page.waitForTimeout(150);
  }
  await page.waitForTimeout(600);

  const rows = page.locator("#mlist .xr");
  const count = await rows.count();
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
  const name = `split-${width}x${height}`;
  console.log(`  ${name}: list/text px per selected shape:`, seen.join("  "));
  ok(`${name} ${SHAPES} shapes listed`, count === SHAPES, `${count}`);
  ok(`${name} selected row never cut`, cut.length === 0, cut.join(" "));
  ok(`${name} no page errors`, errors.length === 0, errors.slice(0, 2).join(" | "));
  await page.close();
}

export default async function split(run) {
  for (const [width, height] of [[1512, 1070], [1440, 900], [1280, 640]]) await atSize(run, width, height);
}
