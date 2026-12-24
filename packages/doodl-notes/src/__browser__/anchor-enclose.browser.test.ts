/**
 * Closed shapes anchor to what they enclose, in real Chromium (stage 4).
 *
 * An oval, a box or a pen loop drawn loosely around a button anchors to the button, not to the card it sits in.
 * Open marks, a circle around two buttons and a circle around nothing keep the 80 % rule.
 */

import { createEllipse, createFreehand, createRect } from "@n-uf/doodl/shapes";
import { afterEach, describe, expect, it } from "vitest";
import { createTarget, findAnchorElement } from "../anchor";
import type { NoteTarget } from "../notes";
import { boxOf, loadPage, type LoadedPage } from "./harness";
import baseHtml from "./fixtures/fixture.html?raw";

let page: LoadedPage | undefined;
afterEach(() => {
  page?.cleanup();
  page = undefined;
});

const css = (target: NoteTarget) =>
  target.selectors.find((s) => s.type === "CssSelector") as { type: "CssSelector"; value: string } | undefined;

const PAIR_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box} body{margin:0;font:16px/1.5 system-ui,sans-serif}
  main{padding:40px}
  .card{width:420px;padding:20px;border:1px solid #ccc}
  .row{display:flex;gap:12px}
  .row button{padding:10px 18px;font:inherit}
</style></head><body><main><div class="card"><p>Choose a plan</p>
  <div class="row"><button id="a">Monthly</button><button id="b">Yearly</button></div></div></main></body></html>`;

type Box = { x: number; y: number; width: number; height: number };

/** Shapes drawn loosely around a box (`grow` times its half-size), in viewport px. */
function around(box: Box, grow: number) {
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const rx = (box.width / 2) * grow;
  const ry = (box.height / 2) * grow;
  return {
    oval: createEllipse({ cx, cy, rx, ry }),
    box: createRect({ x: cx - rx, y: cy - ry, width: rx * 2, height: ry * 2 }),
    pen: createFreehand({
      points: Array.from({ length: 41 }, (_, i) => ({
        x: cx + rx * Math.cos((i / 40) * Math.PI * 2),
        y: cy + ry * Math.sin((i / 40) * Math.PI * 2),
      })),
      closed: false,
    }),
  };
}

const viewportBox = (element: Element): Box => {
  const rect = element.getBoundingClientRect();
  return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
};

/** A box `grow` times the size of `box`, around the same centre. */
const grown = (box: Box, grow: number): Box => ({
  x: box.x - (box.width * (grow - 1)) / 2,
  y: box.y - (box.height * (grow - 1)) / 2,
  width: box.width * grow,
  height: box.height * grow,
});

describe("closed shapes anchor to what they enclose", () => {
  for (const width of [1440, 390]) {
    it(`an oval, a box and a pen loop drawn loosely around a button anchor to the button, at ${width} px`, async () => {
      page = await loadPage(baseHtml, width);
      const cta = page.get('[data-testid="pricing-cta"]');
      await page.scrollTo(boxOf(cta).y - 400);
      const loose = around(viewportBox(cta), 2);
      const marks = boxOf(cta);
      const docMarks = grown(marks, 2);
      // The 80 % rule alone would pick the card (the same box, no shapes).
      expect(findAnchorElement(docMarks, { document: page.doc })).not.toBe(cta);
      for (const shape of Object.values(loose)) {
        const options = { document: page.doc, shapes: [shape] };
        expect(findAnchorElement(docMarks, options)).toBe(cta);
        const target = createTarget(docMarks, options);
        expect(target.element?.tag).toBe("a");
        expect(css(target)?.value).toContain("pricing-cta");
        expect(page.doc.querySelectorAll(css(target)!.value)).toHaveLength(1);
        expect(page.doc.querySelector(css(target)!.value)).toBe(cta);
      }
    });
  }

  it("keeps today's anchor for a loose circle around two adjacent buttons", async () => {
    page = await loadPage(PAIR_HTML);
    const row = page.get(".row");
    const rowBox = boxOf(row);
    const marks = grown(rowBox, 1.3);
    for (const shape of Object.values(around(viewportBox(row), 1.3))) {
      const found = findAnchorElement(marks, { document: page.doc, shapes: [shape] });
      expect(found).toBe(findAnchorElement(marks, { document: page.doc }));
      expect(["a", "b"]).not.toContain(found.id);
    }
    // Drawn around both buttons only, centred on the gap between them.
    const a = page.get("#a").getBoundingClientRect();
    const b = page.get("#b").getBoundingClientRect();
    const both = { x: a.left, y: a.top, width: b.right - a.left, height: a.height };
    // (The page is not scrolled, so viewport px are document px.)
    const found = findAnchorElement(grown(both, 1.5), { document: page.doc, shapes: [around(both, 1.5).pen] });
    expect(["a", "b"]).not.toContain(found.id);
  });

  it("keeps today's anchor for a freehand underline, and for open and mixed marks", async () => {
    page = await loadPage(baseHtml);
    const cta = page.get('[data-testid="pricing-cta"]');
    await page.scrollTo(boxOf(cta).y - 400);
    const r = cta.getBoundingClientRect();
    const underline = createFreehand({
      points: [
        { x: r.left, y: r.bottom + 4 },
        { x: r.left + r.width / 2, y: r.bottom + 7 },
        { x: r.right, y: r.bottom + 4 },
      ],
      closed: false,
    });
    const marks = boxOf(cta);
    const lineBox = { x: marks.x, y: marks.y + marks.height, width: marks.width, height: 8 };
    expect(findAnchorElement(lineBox, { document: page.doc, shapes: [underline] })).toBe(findAnchorElement(lineBox, { document: page.doc }));
    // An oval together with an underline is not "all closed": today's rule.
    const loose = around(viewportBox(cta), 2).oval;
    const both = { ...grown(marks, 2), height: marks.height * 2 + 10 };
    expect(findAnchorElement(both, { document: page.doc, shapes: [loose, underline] })).toBe(
      findAnchorElement(both, { document: page.doc }),
    );
  });

  it("keeps today's anchor for a circle around empty space", async () => {
    page = await loadPage(PAIR_HTML);
    const card = page.get(".card").getBoundingClientRect();
    const empty = createEllipse({ cx: card.right + 80, cy: card.top + 60, rx: 40, ry: 30 });
    const box = { x: card.right + 40, y: card.top + 30, width: 80, height: 60 };
    expect(findAnchorElement(box, { document: page.doc, shapes: [empty] })).toBe(findAnchorElement(box, { document: page.doc }));
  });

  const MIXED_HTML = `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box} body{margin:0;font:16px/1.6 system-ui,sans-serif}
    main{padding:40px;width:560px}
    .card{padding:20px;border:1px solid #ccc;margin-bottom:60px}
    button{display:inline-flex;gap:8px;align-items:center;padding:10px 18px;font:inherit}
  </style></head><body><main>
    <p id="para">Before you begin the trial today, read the <a href="#docs" id="link">documentation</a> and then come back to start.</p>
    <div class="card" id="card"><h3 id="title">Pro</h3><button id="buy"><svg width="16" height="16" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="currentColor"/></svg><span>Buy now</span></button></div>
  </main></body></html>`;

  it("keeps today's anchor for a loose mark around a link inside a sentence: the words around it count", async () => {
    page = await loadPage(MIXED_HTML);
    const link = page.get("#link");
    const docMarks = grown(boxOf(link), 2);
    const today = findAnchorElement(docMarks, { document: page.doc });
    expect(today).not.toBe(link);
    for (const shape of Object.values(around(viewportBox(link), 2))) {
      expect(findAnchorElement(docMarks, { document: page.doc, shapes: [shape] })).toBe(today);
    }
    // Even a mark only a little larger than the link takes in the words beside it.
    const snugMarks = grown(boxOf(link), 1.25);
    for (const shape of Object.values(around(viewportBox(link), 1.25))) {
      expect(findAnchorElement(snugMarks, { document: page.doc, shapes: [shape] })).toBe(findAnchorElement(snugMarks, { document: page.doc }));
    }
  });

  it("anchors a loose mark around a button with an icon to the button (its svg and span are parts of it), and one around a card to the card", async () => {
    page = await loadPage(MIXED_HTML);
    const buy = page.get("#buy");
    for (const shape of Object.values(around(viewportBox(buy), 1.8))) {
      expect(findAnchorElement(grown(boxOf(buy), 1.8), { document: page.doc, shapes: [shape] })).toBe(buy);
    }
    const card = page.get("#card");
    for (const shape of Object.values(around(viewportBox(card), 1.1))) {
      expect(findAnchorElement(grown(boxOf(card), 1.1), { document: page.doc, shapes: [shape] })).toBe(card);
    }
  });
});
