# Page copy: blog/annotate-a-web-page-with-javascript

- url: `/blog/annotate-a-web-page-with-javascript`
- main keyword: annotate web page javascript (supporting, in body and headings: javascript annotation library, draw on a web page javascript, highlight text on a web page javascript)
- plan: `reports/2026-12-04/doodl-site-annotation-demand.md`, section 8, row T1 (topic article, written before any product page)
- jsonld: BreadcrumbList, TechArticle (`dateModified` 2026-12-24), FAQPage
- title: Annotate a web page with JavaScript: keep marks in place [56]
- description: Annotate a web page with JavaScript so marks survive scroll, reflow and edits: text-quote anchors, a canvas overlay, the Highlight API, JSON. [141]
- h1: Annotate a web page with JavaScript

> Demo slot above the fold (optional): the plain-JavaScript test page behind this article, with a paragraph of text, a canvas overlay and a "Save" button. Select text, save, then narrow the window and reload: the highlight comes back on the same words. Show the saved JSON next to it. The snippets below are the demo's code; run each once before publishing.

## Intro

To annotate a web page with JavaScript, you draw over the page and record where each mark belongs. The drawing is the easy part. The page keeps moving under the mark: the reader scrolls, resizes the window, a web font loads, someone edits a paragraph. A mark saved as "x 340, y 120" is wrong after the first of those.

This article compares three anchors, gives two pieces of plain JavaScript (a canvas overlay and a text-quote anchor) and shows where doodl stops. Both pieces ran in headless Chromium, and each is followed by what the test page showed. If you only want to mark up a page and aren't building anything, [a comparison of 4 ways to do it, and what each keeps](/blog/how-to-annotate-a-website) is the shorter read.

## Key takeaways

- A mark needs an anchor, not just a position: a pixel position, an element selector or a quote of the text.
- For text, save the quoted words plus a few characters on each side (the W3C `TextQuoteSelector`). Treat character offsets as hints; the W3C model calls the offset selector "very brittle".
- A canvas overlay follows scroll if marks live in page coordinates or as a `Range`, and you redraw on `scroll`, `resize` and size changes.
- The CSS Custom Highlight API paints a `Range` without touching the DOM, and the browser repaints it after reflow. It styles text only, with a handful of CSS properties. Shapes and freehand need a canvas.
- Save the selectors and the note as JSON, never the rectangles. Rebuild the rectangles on load.
- doodl draws shapes and text highlights on a canvas and saves them as JSON. In 27.1.0 a mark stays at the pixel position where it was drawn; doodl doesn't re-anchor it when the page changes.

## Three ways to say where a mark belongs

| Anchor | What you save | Scroll | Resize and reflow | Text inserted above | The marked text is edited |
|---|---|---|---|---|---|
| Pixel position | `x`, `y`, `width`, `height` | Right if saved in page coordinates and redrawn; drifts if saved in viewport coordinates (not measured) | The mark stays, the text moves away | The mark should stay while the text moves down (not measured) | The mark stays (not measured) |
| Element selector | a CSS selector, plus a box inside the element | Should follow the element (not measured) | Scales with the element | Should follow, unless the selector counts siblings with `nth-child` (not measured) | Stays on the element, but can't say which words (not measured) |
| Text quote | `exact` text, with `prefix` and `suffix` | Follows | Follows | Follows | Lost: nothing matches, or a look-alike elsewhere does |

Cells marked "(not measured)" follow from how the anchor works. The others were checked on the test page described in the next section.

The W3C Web Annotation Data Model, a W3C Recommendation of 23 February 2017, names all three. `CssSelector` holds a CSS selection path to the segment. `TextQuoteSelector` holds `exact`, the selected text, plus a `prefix` and `suffix` taken from immediately before and after it. `TextPositionSelector` holds `start` and `end`, zero-based character positions in the page's text, with `end` excluded. The model calls the position selector "very brittle" against edits and dynamically inserted content (checked: 2026-12-04).

Three details from the model matter for code:

- A record can carry several selectors for the same text, and whoever reads it picks one. A broad selector can also be narrowed with `refinedBy`: a `CssSelector` for a paragraph, refined by a `TextQuoteSelector` for a phrase in it.
- Positions count Unicode code points. JavaScript's `string.length` counts UTF-16 code units. The two differ for characters outside the Basic Multilingual Plane, such as emoji: on the test page, a position after two rocket emoji came out 2 higher in JavaScript units. The code below uses JavaScript units, so convert before you hand positions to a tool that follows the model to the letter.
- If a quote matches more than once, the model says to treat the selection as all of the matches. A note usually belongs in one place, so the code below picks the match whose context fits best.

You don't have to use the W3C format. Its names are a good vocabulary, though, and JSON shaped like it is easier to hand to another tool later.

## What breaks, and when

Each line below was checked on a test page in headless Chromium 159 on 4 December 2026, except the last one.

- **Scroll.** A mark kept in page coordinates (viewport position plus `scrollX` and `scrollY`) and redrawn on every `scroll` stayed on target. So did a `Range` asked for its rectangles on each draw, inside a nested scroll container too. Scroll events from nested containers don't bubble, so listen in the capture phase.
- **Resize and reflow.** Narrowing the test article from 640 to 320 px moved the centre of a phrase from (724, 140) to (348, 302) in the viewport. A pixel mark stayed painted at the old spot. A mark built from a `Range` moved with the phrase.
- **Content inserted above.** After a 101-character paragraph went in at the top, a saved `TextPositionSelector` pointed at the wrong characters (261 became 362). The quote still found its text. Of two near-identical phrases it picked the right one, because more of its saved context matched.
- **The marked text is edited.** After "within 30 days" became "within 45 days", the quote matched nothing. Show that note as detached rather than drawing it somewhere wrong. If the same phrase appears elsewhere on the page, a quote whose context no longer matches attaches to that copy.
- **Edits next to the quote.** With the words before the quote rewritten, the quote was still found. A whitespace change inside the quote, such as a line break added in the HTML source, lost it. Normalise whitespace on both sides if your markup gets reformatted.
- **Late layout changes.** Fonts, images and inserted nodes reflow the page without a `resize` event. A `ResizeObserver` on `document.documentElement` caught a 150 px block inserted at the top.
- **Re-renders.** When a framework replaces a paragraph's text nodes, a `Range` on the old nodes collapses to nothing (tested by reassigning `innerHTML`). Locate the quote again after a re-render instead of holding ranges for long.
- **Scroll containers.** A canvas over the whole page isn't clipped by a scrolling box inside it. A range scrolled out of view inside a container was still painted on the page below it, so clip to the container's box yourself.
- **Not tested:** text that isn't in the DOM yet (virtualised lists, lazy sections), and text inside shadow roots or cross-origin iframes. A `Range` can't reach into the last two.

## A canvas overlay that follows scroll

This overlay covers the viewport, lets clicks through, and redraws on scroll, resize and size changes. A mark is either a rectangle in page pixels or a `Range`, which it asks for rectangles on every draw.

```js
const canvas = document.createElement("canvas");
Object.assign(canvas.style, {
  position: "fixed", inset: "0", width: "100%", height: "100%", pointerEvents: "none",
});
document.body.append(canvas);
const ctx = canvas.getContext("2d");

const marks = []; // { x, y, w, h } in page pixels, or { range }
let queued = false;

function viewportRects(mark) {
  if (mark.range) return [...mark.range.getClientRects()];
  return [new DOMRect(mark.x - scrollX, mark.y - scrollY, mark.w, mark.h)];
}

function redraw() {
  queued = false;
  const dpr = window.devicePixelRatio || 1;
  const w = Math.round(canvas.clientWidth * dpr);
  const h = Math.round(canvas.clientHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w; // resizing the buffer also clears it
    canvas.height = h;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "rgba(255, 214, 0, 0.45)";
  for (const mark of marks) {
    for (const r of viewportRects(mark)) ctx.fillRect(r.left, r.top, r.width, r.height);
  }
}

function schedule() {
  if (!queued) {
    queued = true;
    requestAnimationFrame(redraw);
  }
}

// capture: true also catches scrolling inside nested scroll containers
addEventListener("scroll", schedule, { capture: true, passive: true });
addEventListener("resize", schedule);
// content that changes height (images, fonts, inserted nodes) reflows without a resize event
new ResizeObserver(schedule).observe(document.documentElement);
document.fonts.ready.then(schedule);
```

Add a mark and call `schedule()`:

```js
marks.push({ x: 100, y: 1000, w: 200, h: 30 }); // 1000 px down the page
schedule();
```

What the test page showed, at device pixel ratios 1 and 2:

- At scroll 0 the mark, 1000 px down, wasn't drawn. After `scrollTo(0, 800)` it was painted at viewport y 200 to 230, and the old position was empty.
- The canvas buffer matched its CSS size times the pixel ratio: 1800 by 1800 at ratio 2 in a 900 by 900 viewport.
- `document.elementFromPoint` returned the page element under the mark, not the canvas, so clicks reach the page.
- A mark built from a `Range` was repainted in its new place after the inserted block, after the reflow and after a nested container scrolled.

Two trade-offs. The canvas repaints from a `scroll` event, not with the browser's own scrolling, so a fast scroll may show the mark a frame late on some browsers. We didn't measure that. The alternative is a canvas inside a `position: relative` container, sized to the container, which scrolls with the content natively. That avoids the redraw, but browsers cap canvas size, so a very tall page won't fit in one canvas.

To draw on a web page with JavaScript, switch `pointerEvents` to `"auto"` while a drawing tool is active and back afterwards. Otherwise the canvas never receives the pointer events it needs.

## Anchor text with a quote

A `Range` goes in, a pair of selectors comes out. Later the selectors go in and a `Range` comes out, or `null` if the quote is gone. `Range.toString()` gives the text before a point, which is how offsets are counted. A `TreeWalker` over the text nodes turns an offset back into a node and an index.

```js
// Offsets count characters of root.textContent, which is also what a
// TreeWalker over root's text nodes reads, in order.
function textOffset(root, node, offset) {
  const before = document.createRange();
  before.selectNodeContents(root);
  before.setEnd(node, offset);
  return before.toString().length;
}

// Range -> selectors (W3C TextQuoteSelector plus TextPositionSelector)
function describe(root, range, context = 32) {
  const text = root.textContent;
  const start = textOffset(root, range.startContainer, range.startOffset);
  const end = start + range.toString().length;
  return {
    selector: [
      {
        type: "TextQuoteSelector",
        exact: text.slice(start, end),
        prefix: text.slice(Math.max(0, start - context), start),
        suffix: text.slice(end, end + context),
      },
      { type: "TextPositionSelector", start, end },
    ],
  };
}

// character offsets -> Range, walking the text nodes
function rangeFromOffsets(root, start, end) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let pos = 0;
  let started = false;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const len = node.data.length;
    if (!started && start < pos + len) {
      range.setStart(node, start - pos);
      started = true;
    }
    if (started && end <= pos + len) {
      range.setEnd(node, end - pos);
      return range;
    }
    pos += len;
  }
  return null;
}

const tail = (a, b) => { let n = 0; while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++; return n; };
const head = (a, b) => { let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++; return n; };

// selectors -> Range, or null when the quote is no longer on the page
function locate(root, selector) {
  const quote = selector.find((s) => s.type === "TextQuoteSelector");
  const hint = selector.find((s) => s.type === "TextPositionSelector");
  const text = root.textContent;
  let best = null;
  for (let i = text.indexOf(quote.exact); i !== -1; i = text.indexOf(quote.exact, i + 1)) {
    const end = i + quote.exact.length;
    const score =
      tail(text.slice(Math.max(0, i - quote.prefix.length), i), quote.prefix) +
      head(text.slice(end, end + quote.suffix.length), quote.suffix);
    const distance = hint ? Math.abs(i - hint.start) : 0;
    if (!best || score > best.score || (score === best.score && distance < best.distance)) {
      best = { i, score, distance };
    }
  }
  return best && rangeFromOffsets(root, best.i, best.i + quote.exact.length);
}
```

`locate` visits every place the exact text occurs and scores each by how many characters of the saved prefix and suffix match around it. The position only breaks ties. In use:

```js
const root = document.getElementById("article");

// on selection: build the record and store it
const range = getSelection().getRangeAt(0);
const annotation = {
  id: "a1",
  body: "Check the payment term",
  target: { source: location.href, ...describe(root, range) },
};
localStorage.setItem("annotations", JSON.stringify([annotation]));

// on page load: find the text again and draw it
const annotations = JSON.parse(localStorage.getItem("annotations") ?? "[]");
for (const saved of annotations) {
  const found = locate(root, saved.target.selector);
  if (found) marks.push({ range: found });
}
schedule();
```

The record from the test page, as `JSON.stringify` wrote it (the `source` is an example address):

```json
{
  "id": "a1",
  "body": "Check the payment term",
  "target": {
    "source": "https://example.com/contract",
    "selector": [
      {
        "type": "TextQuoteSelector",
        "exact": "within 30 days",
        "prefix": "lier shall deliver the software ",
        "suffix": " of signing, and the client shal"
      },
      { "type": "TextPositionSelector", "start": 104, "end": 118 }
    ]
  }
}
```

What the test page showed:

- A selection made through the real `Selection` API, stored in `localStorage` and restored after a reload, came back on the same words.
- A quote that crosses an element boundary ("the notice period is 60 days", with `<b>` around two of the words) came back as one `Range` whose start and end sit in different nodes.
- Two paragraphs contained "the contract". The note on the second still resolved to the second after a new paragraph with the same phrase was inserted above, because its prefix ("Under ") matched.
- Edited text returned `null`. Text near the quote could be rewritten without losing it; a line break added inside the quote lost it.

Known limits: offsets are in UTF-16 units (see above), whitespace inside the quote must match exactly, and an orphaned quote can re-attach to a look-alike. Fuzzy matching would help with the last two, at the cost of more code than fits here.

## Canvas or the CSS Custom Highlight API

To highlight text on a web page with JavaScript, you may not need a canvas. The CSS Custom Highlight API styles any `Range` from CSS without adding elements to the page. MDN lays it out in steps: create `Range` objects in JavaScript, pass them to `new Highlight(...)`, register the highlight with `CSS.highlights.set(name, highlight)` and style it with the `::highlight(name)` pseudo-element (checked: 2026-12-04).

```css
::highlight(annotation) { background-color: #ffe066; color: #000; }
```

```js
const ranges = annotations
  .map((a) => locate(root, a.target.selector))
  .filter(Boolean);
CSS.highlights.set("annotation", new Highlight(...ranges));
```

A `Range` is live: when the DOM changes before it, it moves with its text. On the test page a paragraph inserted above the highlighted phrase pushed it down 45 px; the `Range` still read "within 30 days", and the highlight went with it.

| | Canvas overlay | CSS Custom Highlight API |
|---|---|---|
| Draws | Anything: rectangles, freehand, text | Text ranges only |
| Styling | Anything canvas can draw | `color`, `background-color`, `text-decoration` and related properties, `text-shadow`, and `-webkit-text-stroke-color`, `-webkit-text-fill-color`, `-webkit-text-stroke-width`. `background-image` is ignored. |
| Changes the DOM | No | No |
| Follows reflow | Only if you redraw from `Range` rectangles, as above | Yes, the browser repaints it |
| Browser support | Every browser with canvas | Chrome and Edge 105, Safari 17.2, Firefox 140. Firefox applies `text-decoration` from 146 and `text-shadow` from 149 (MDN compatibility data) |
| Meaning for assistive tech | None | None: MDN suggests `<mark>` where meaning matters |
| Checked | n/a | 2026-12-04 |

MDN lists the API as Baseline, newly available. Check the support row against your own browser list before you depend on it, and keep the canvas as a fallback.

## Save annotations as JSON

Save what you need to find the mark again, not what it looked like last time:

- one record per note: `id`, `body`, the page address and a `selector` list, as in the example above;
- for text, the quote selector. Leave the rectangles out: they are derived, and wrong after the next reflow;
- a `version` number around the list, so you can migrate old records later.

A drawing has no text to quote. Anchor it to an element instead, and save its coordinates as fractions of that element's box, so it scales with the element. These two functions convert:

```js
function toElementSpace(element, r) {
  const b = element.getBoundingClientRect();
  return { x: (r.left - b.left) / b.width, y: (r.top - b.top) / b.height, w: r.width / b.width, h: r.height / b.height };
}

function fromElementSpace(element, box) {
  const b = element.getBoundingClientRect();
  return new DOMRect(b.left + box.x * b.width, b.top + box.y * b.height, box.w * b.width, box.h * b.height);
}
```

In `viewportRects`, add one line before the page-pixel case: `if (mark.element) return [fromElementSpace(mark.element, mark.box)];`. The saved record then holds a `CssSelector` and the box:

```json
{
  "id": "a2",
  "body": "Wrong total",
  "target": {
    "source": "https://example.com/report",
    "selector": [{ "type": "CssSelector", "value": "#figure" }],
    "box": { "x": 0.25, "y": 0.2, "w": 0.3, "h": 0.5 }
  }
}
```

`box` is this article's own field, not part of the W3C model. On load, `document.querySelector(annotation.target.selector[0].value)` gives the element back. On the test page, a figure 60% as wide as the article shrank when the article went from 640 to 320 px, and the mark shrank with it, still painted on the same part of the figure.

Use a selector you control, such as an `id` or a `data-` attribute. Selectors built from generated class names or `nth-child` positions break when the markup changes. The W3C note on `CssSelector` asks for commonly supported CSS that selects the element, not styling or transformations.

## Where doodl fits

doodl is a JavaScript annotation library for the drawing half of this job. `@n-uf/doodl` draws rectangles, ellipses, polygons, lines, arrows, freehand strokes and text on a canvas you lay over your content, and saves the marks as JSON with `serializeState`. It also marks text on plain HTML: tie the element that holds the text to the canvas with `bindTextLayer`, select words with a mouse or a pen, and the mark stores its rectangles and the words under them. A finger scrolls the page, unless you ask for marking by touch. In React, `<DoodlCanvas withTextLayer textLayerContent={...} />` from `@n-uf/doodl-react` builds the same two layers; [Highlight text on a plain HTML page](/docs/react-pdf-highlight-text) shows how.

Here it is without React, with a text element and a canvas over it:

```html
<div id="memo" style="position: relative; width: 640px; height: 120px">
  <div id="text" style="position: absolute; inset: 0; z-index: 1; user-select: text">
    <p>The supplier shall deliver the software within 30 days of signing.</p>
  </div>
  <canvas id="marks" style="position: absolute; inset: 0; z-index: 10; pointer-events: none"></canvas>
</div>
```

```ts
import { createDoodl } from "@n-uf/doodl";
import { textMarkupShape } from "@n-uf/doodl/shapes";
import { parseState, serializeState } from "@n-uf/doodl/state";
import { bindTextLayer, textEraseTool, textMarkupTool } from "@n-uf/doodl/text-layer";

const canvas = document.querySelector<HTMLCanvasElement>("#marks")!;
const text = document.querySelector<HTMLElement>("#text")!;

export const memo = createDoodl(canvas, {
  shapes: [textMarkupShape],
  tools: [textMarkupTool(), textEraseTool()],
  tool: "text-highlight",
});
memo.view.resize({ width: 640, height: 120 });
// { touch: true } as a third argument: a finger marks too
export const textLayer = bindTextLayer(memo.view, text);
// to take it all down: textLayer.destroy() and memo.destroy()

// after the user selects text with a mouse or a pen
export const save = (): string => JSON.stringify(serializeState(memo.doc));

// later, on a page with the same markup: the saved marks in place of what is there
export function restore(json: string): void {
  const { doc } = memo;
  const { state } = parseState(json, doc.schema);
  doc.transact(
    "Load",
    (tx) => {
      for (const { id } of doc.getPageSnapshot("main")) tx.remove(id);
      for (const page of state.pages) for (const shape of page.shapes) tx.add("main", shape);
    },
    { origin: "sync" }, // a load, not a change by the user: no step of undo
  );
}
```

This ran against 27.1.0 in headless Chrome 159 on 24 December 2026, with real mouse input: a drag across "within 30 days" made one highlight whose `text` was exactly those words, and after a reload the saved JSON put the mark back.

What doodl doesn't do: it keeps each mark at the canvas coordinates it was saved with. When the test page's text was narrowed, in a run of 4 December 2026 with an earlier release, the words moved about 291 px (horizontal plus vertical shift) and the saved rectangles stayed put. doodl 27.1.0 doesn't follow reflow by itself either. Its API and saved JSON are not final, and it is source-available under PolyForm Perimeter 1.0.1, not open source.

To keep a text mark on its words, do the anchoring yourself with the code above and hand doodl the new rectangles. A mark's `text` holds the same words as a quote's `exact`; the shape has no prefix or suffix, so keep those in its `meta`, a field for your own data that is saved with it. With the `Range` that `locate` found:

```ts
import type { DoodlInstance } from "@n-uf/doodl";
import type { TextMarkupShape } from "@n-uf/doodl/shapes";
import { mergeHighlightRects } from "@n-uf/doodl/text-layer";

export function reanchor({ doc, view }: DoodlInstance<TextMarkupShape>, id: string, range: Range): void {
  const rects = [...range.getClientRects()].map(({ left, top, right, bottom }) => {
    const from = view.toPage({ x: left, y: top });
    const to = view.toPage({ x: right, y: bottom });
    return { ...from, width: to.x - from.x, height: to.y - from.y };
  });
  // "sync": the mark follows the page, which is no step of undo
  doc.transact("Re-anchor", (tx) => tx.update(id, { rects: mergeHighlightRects(rects) }), { origin: "sync" });
}
```

In the same browser run this put the mark back on its words after the text had shifted, with the view at scale 1 and at 1.5.

A mark the user made also has an `anchor`, the character offsets of its words in the text element. They have the weakness of every position selector: they hold after a reflow, and break when text is inserted before them.

For the saved format field by field, see [Save a canvas drawing as JSON](/docs/drawing-json-format).

## Sources and what was run

| Fact | Source | Checked |
|---|---|---|
| Selector names and fields, "very brittle" note, code points, multiple matches, `refinedBy`, status and date of the Recommendation | W3C, Web Annotation Data Model, `https://www.w3.org/TR/annotation-model/` (Recommendation, 23 February 2017) | 2026-12-04 |
| Steps of the API, `<mark>` for assistive tech, Baseline status | MDN, CSS Custom Highlight API, `https://developer.mozilla.org/en-US/docs/Web/API/CSS_Custom_Highlight_API` | 2026-12-04 |
| Allowed properties, `background-image` ignored | MDN, `::highlight()`, `https://developer.mozilla.org/en-US/docs/Web/CSS/::highlight` | 2026-12-04 |
| Chrome and Edge 105, Firefox 140, Safari 17.2 | MDN browser compatibility data, `api/Highlight.json` in `mdn/browser-compat-data` | 2026-12-04 |
| Firefox `text-decoration` from 146, `text-shadow` from 149 | MDN browser compatibility data, `css/selectors/highlight.json` in `mdn/browser-compat-data` | 2026-12-04 |
| doodl API, text highlight on plain HTML, JSON with `serializeState` | `@n-uf/doodl` and `@n-uf/doodl-react` 27.1.0: README, CHANGELOG and `.d.ts` | 2026-12-24 |

The plain JavaScript on this page ran in headless Chromium 159 on a small HTML fixture, the overlay at device pixel ratios 1 and 2. Both doodl examples ran in headless Chrome 159 on 24 December 2026 against 27.1.0, with real mouse input, and type-check in strict mode against the published package.

## FAQ

**Q: How do I annotate a web page with JavaScript?**
A (56 words): Draw shapes and freehand lines on a canvas laid over the page, or build Range objects and paint them with the CSS Custom Highlight API for text. Then save the note and where it belongs, as a quote of the text or an element selector, in JSON, and redraw the marks on every scroll and resize.

**Q: How do I keep a highlight attached when the page changes?**
A (52 words): Save the marked text with some characters before and after it, as a W3C TextQuoteSelector. When the page loads, search the text for that quote and rebuild the Range from it. A pixel position or a character offset alone breaks as soon as the text reflows or something is inserted above it.

**Q: Which browsers support the CSS Custom Highlight API?**
A (50 words): Chrome and Edge 105, Safari 17.2 and Firefox 140, according to MDN's compatibility data read on 4 December 2026. Firefox applies text-decoration only from 146 and text-shadow from 149. MDN lists the API as Baseline, newly available. It paints text ranges only, so shapes and freehand still need a canvas.

**Q: How should I save web page annotations as JSON?**
A (56 words): Store one record per note: an id, the note's body, the page URL, and a selector list. For text use a quote selector with exact, prefix and suffix. For drawings use a CSS selector for an element plus coordinates as fractions of its box. Wrap the records with a version number so you can migrate them.

**Q: Is there a JavaScript annotation library for drawing on a page?**
A (59 words): Yes. doodl draws rectangles, ellipses, polygons, arrows, freehand lines and highlights on a canvas you lay over your content, and saves the marks as JSON. A mouse, a finger or a pen draws. In 27.1.0 it keeps marks at the pixel positions where they were drawn, and doesn't re-anchor them when the page reflows. Its API is not final.

## CTA

Install the core and try the text highlight on your own page. Pin the version: the API and the saved JSON are not final. The [doodl documentation](/docs) has the rest.

```bash
pnpm add @n-uf/doodl@27.1.1
```

## Related

- [Highlight text on a plain HTML page and in a PDF](/docs/react-pdf-highlight-text)
- [Save a canvas drawing as JSON](/docs/drawing-json-format)
- [doodl documentation](/docs)

updated: 2026-12-24
