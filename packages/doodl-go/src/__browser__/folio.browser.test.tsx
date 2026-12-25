/**
 * Property test 7: the ready-made studio in real Chromium, with a real PDF, the real pdf.js worker and the package's own
 * stylesheets, at the five sizes of the Folio design in both themes. jsdom has no layout, so sizes, overflow, contrast,
 * where the controls are and what a press hits can be checked here only.
 */

/// <reference types="@vitest/browser-playwright" />

import { DoodleGo, STUDIO_BREAKPOINTS, type DoodleGoMode, type DoodleGoProps, type DoodleGoRef } from "@n-uf/doodl-go";
import { pdfMode } from "@n-uf/doodl-go/pdf";
import "@n-uf/doodl-go/pdf.css";
import "@n-uf/doodl-go/styles.css";
import { createRect, createTextMarkup } from "@n-uf/doodl/shapes";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { createRef, type RefObject } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cdp, page, userEvent } from "vitest/browser";
import { makePdf, until } from "./pdf-fixture";

type Theme = "light" | "dark";
interface Size {
  readonly name: string;
  readonly width: number;
  readonly height: number;
  readonly tier: string;
}

const DESKTOP: Size = { name: "1440x900", width: 1440, height: 900, tier: "xl" };
const TABLET: Size = { name: "1024x768", width: 1024, height: 768, tier: "md" };
const CARD: Size = { name: "720x520", width: 720, height: 520, tier: "sm" };
const PHONE: Size = { name: "390x844", width: 390, height: 844, tier: "xs" };
const LAND: Size = { name: "844x390", width: 844, height: 390, tier: "sm" };
const SIZES = [DESKTOP, TABLET, CARD, PHONE, LAND];
const THEMES = ["light", "dark"] as const;
const MODES = ["pdf", "text"] as const;
const PAPER: Readonly<Record<Theme, string>> = { light: "rgb(255, 254, 250)", dark: "rgb(227, 223, 214)" };
const INK = "rgb(30, 29, 27)";

const PDF = pdfMode({ worker: workerSrc });
const FILE = new File([new Uint8Array(makePdf(4))], "four.pdf", { type: "application/pdf" });

let host: HTMLDivElement;
let root: Root | null = null;
let studio: RefObject<DoodleGoRef | null>;
let problems: string[] = [];

const report = (event: ErrorEvent | PromiseRejectionEvent): void => {
  problems.push(`page: ${"message" in event ? event.message : String(event.reason)}`);
};

beforeEach(() => {
  problems = [];
  for (const level of ["error", "warn"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void problems.push(`${level}: ${args.map(String).join(" ")}`));
  }
  window.addEventListener("error", report);
  window.addEventListener("unhandledrejection", report);
  document.body.style.margin = "0";
});

afterEach(async () => {
  root?.unmount();
  root = null;
  host?.remove();
  await frames();
  window.removeEventListener("error", report);
  window.removeEventListener("unhandledrejection", report);
  vi.restoreAllMocks();
  // (no error, no warning, and so no "TextLayer styles not found" of react-pdf either)
  expect(problems).toEqual([]);
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function frames(count = 2): Promise<void> {
  for (let i = 0; i < count; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
}

/** Until what moves has arrived. */
async function settle(): Promise<void> {
  await frames(2);
  const moving = document.getAnimations().filter((one) => one.effect?.getTiming().iterations !== Infinity);
  if (moving.length) {
    await Promise.all(moving.map((one) => one.finished.catch(() => undefined)));
    await frames(2);
  }
}

const all = <T extends Element = HTMLElement>(selector: string): T[] => [...host.querySelectorAll<T>(selector)];
const one = <T extends Element = HTMLElement>(selector: string): T => {
  const found = host.querySelector<T>(selector);
  if (!found) throw new Error(`Nothing for ${selector}`);
  return found;
};
const button = (label: string, inside = ".dg-root"): HTMLButtonElement => one<HTMLButtonElement>(`${inside} button[aria-label="${label}"]`);
const textButton = (text: string, inside = ".dg-root"): HTMLButtonElement => {
  const found = all<HTMLButtonElement>(`${inside} button`).find((each) => each.textContent === text);
  if (!found) throw new Error(`No button "${text}"`);
  return found;
};
const grid = (): HTMLElement => one(".dg-grid");
const desk = (): HTMLElement => one('.dg-scroll[data-dg-open="true"]');
const leader = (): SVGSVGElement => one<SVGSVGElement>(".dg-leader");
const studioApi = (): DoodleGoRef => studio.current!;

let lastViewportWidth = 0;
let lastViewportHeight = 0;

async function resizeTo({ width, height }: { width: number; height: number }, wait = true): Promise<void> {
  if (width !== lastViewportWidth || height !== lastViewportHeight) {
    await page.viewport(width, height);
    lastViewportWidth = width;
    lastViewportHeight = height;
  }
  host.style.cssText = `position:fixed;left:0;top:0;width:${width}px;height:${height}px`;
  if (wait) await settle();
}

interface Mounted extends Partial<DoodleGoProps> {
  readonly size?: Size;
  readonly theme?: Theme;
  readonly mode?: DoodleGoMode;
}

async function mount({ size = DESKTOP, theme = "light", mode = "pdf", ...props }: Mounted = {}): Promise<void> {
  host = document.createElement("div");
  document.body.append(host);
  await resizeTo(size, false);
  studio = createRef<DoodleGoRef>();
  root = createRoot(host);
  flushSync(() => root!.render(<DoodleGo ref={studio} fill title="Lease agreement" defaultMode={mode} defaultTheme={theme} defaultPdfSource={FILE} pdf={PDF} {...props} />));
  if (mode === "pdf") await until(() => host.querySelector('[data-dg-page-number="1"] .textLayer span') && host.querySelector('[data-dg-page-number="1"] [data-doodl-layer] canvas'));
  else await until(() => host.querySelector(".dg-paper [data-doodl-layer], .dg-paper canvas"));
  await settle();
}

// A real mouse (CDP), so that what a press hits is what a person would hit. The test runs in a frame of the page.
function onPage(x: number, y: number): { x: number; y: number } {
  const frame = window.frameElement!.getBoundingClientRect();
  const scale = frame.width / window.innerWidth;
  return { x: frame.left + x * scale, y: frame.top + y * scale };
}

async function mouse(type: "mouseMoved" | "mousePressed" | "mouseReleased", x: number, y: number, isDown: boolean): Promise<void> {
  await cdp().send("Input.dispatchMouseEvent", { type, ...onPage(x, y), button: isDown || type !== "mouseMoved" ? "left" : "none", buttons: isDown ? 1 : 0, clickCount: 1 });
}

async function drag(from: readonly [number, number], to: readonly [number, number]): Promise<void> {
  await mouse("mouseMoved", ...from, false);
  await mouse("mousePressed", ...from, true);
  for (let i = 1; i <= 6; i++) await mouse("mouseMoved", from[0] + ((to[0] - from[0]) * i) / 6, from[1] + ((to[1] - from[1]) * i) / 6, true);
  await mouse("mouseReleased", ...to, false);
  await settle();
}

async function press(element: Element): Promise<void> {
  const box = element.getBoundingClientRect();
  const at = [box.left + box.width / 2, box.top + box.height / 2] as const;
  await mouse("mouseMoved", ...at, false);
  await mouse("mousePressed", ...at, true);
  await mouse("mouseReleased", ...at, false);
  await settle();
}

async function click(element: Element): Promise<void> {
  await userEvent.click(element);
  await settle();
}

async function key(keys: string): Promise<void> {
  await userEvent.keyboard(keys);
  await settle();
}

/** A highlight over the words of page 1 and a rectangle under them, made with the mouse. */
async function markPdf(): Promise<void> {
  const span = one('[data-dg-page-number="1"] .textLayer span').getBoundingClientRect();
  const paper = one('[data-dg-page-number="1"]').getBoundingClientRect();
  const unit = paper.width / 300;
  await click(button("Highlight", ".dg-tools"));
  await drag([span.left + 1, span.top + span.height / 2], [span.right - 1, span.top + span.height / 2]);
  await click(button("Rectangle", ".dg-tools"));
  await drag([paper.left + 28 * unit, paper.top + 125 * unit], [paper.left + 190 * unit, paper.top + 165 * unit]);
  await click(button("Select", ".dg-tools"));
  studioApi().controller.doc.clearSelection({ origin: "user" });
  await settle();
}

async function addRects(pageId: string, count: number, prefix = "r"): Promise<void> {
  studioApi().controller.doc.transact(
    "Add",
    (tx) => {
      for (let i = 0; i < count; i++) tx.add(pageId, createRect({ id: `${prefix}${i}`, x: 20 + (i % 3) * 80, y: 20 + Math.floor(i / 3) * 40, width: 60, height: 24, style: { fill: "none", stroke: "#2b5fa8" } }));
    },
    { origin: "user" }
  );
  await settle();
}

/** What was measured, in the run's output: a test that fails says by how much. */
const note = (what: string, value: unknown): void => console.log(`[pt7] ${what}: ${JSON.stringify(value)}`);

// --- Colour -------------------------------------------------------------------

type Rgba = readonly [number, number, number, number];

/** Any CSS colour (also `color(srgb ...)` of a `color-mix`) as its four numbers. */
function rgba(color: string): Rgba {
  const context = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
  return [r!, g!, b!, a! / 255];
}

const over = ([r, g, b, a]: Rgba, [br, bg, bb]: Rgba): Rgba => [r * a + br * (1 - a), g * a + bg * (1 - a), b * a + bb * (1 - a), 1];

const luminance = ([r, g, b]: Rgba): number => {
  const linear = (value: number): number => (value / 255 <= 0.04045 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
};

const contrast = (first: Rgba, second: Rgba): number => {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a) as [number, number];
  return (light + 0.05) / (dark + 0.05);
};

/** What is behind an element: its own and its ancestors' backgrounds, one over another. */
function backgroundOf(element: Element): Rgba {
  const layers: Rgba[] = [];
  for (let node: Element | null = element; node; node = node.parentElement) {
    const colour = rgba(getComputedStyle(node).backgroundColor);
    if (colour[3] > 0) layers.push(colour);
    if (colour[3] === 1) break;
  }
  return layers.reduceRight<Rgba>((behind, layer) => over(layer, behind), [255, 255, 255, 1]);
}

/** Text that is shown and is under WCAG AA (4.5:1). Controls that are off are not counted, as WCAG has it. */
function faintText(): string[] {
  return all(".dg-root *")
    .filter((element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim()))
    .filter((element) => element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !element.closest('[aria-disabled="true"], .textLayer, svg'))
    .flatMap((element) => {
      const behind = backgroundOf(element);
      const ratio = contrast(over(rgba(getComputedStyle(element).color), behind), behind);
      return ratio < 4.5 ? [`${element.className} "${element.textContent!.trim().slice(0, 30)}" ${ratio.toFixed(2)}`] : [];
    });
}

/** The contrast of letters and their ground as they are on the screen, from a picture of a part of the studio. */
async function paintedContrast(part: DOMRect): Promise<number> {
  const base64 = await page.screenshot({ element: host, base64: true, save: false });
  const image = new Image();
  image.src = `data:image/png;base64,${base64}`;
  await image.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(image, 0, 0);
  const whole = host.getBoundingClientRect();
  const scale = image.width / whole.width;
  const { data } = context.getImageData(Math.ceil((part.left - whole.left) * scale), Math.ceil((part.top - whole.top) * scale), Math.floor(part.width * scale), Math.floor(part.height * scale));
  const pixels: Rgba[] = [];
  for (let i = 0; i < data.length; i += 4) pixels.push([data[i]!, data[i + 1]!, data[i + 2]!, 1]);
  pixels.sort((a, b) => luminance(a) - luminance(b));
  // (the darkest twentieth is in the letters, and the ground is the larger part of what is lighter)
  const [ink, ground] = [pixels[Math.floor(pixels.length * 0.05)]!, pixels[Math.floor(pixels.length * 0.7)]!];
  note("letters and ground", { ink: ink.slice(0, 3), ground: ground.slice(0, 3) });
  return contrast(ink, ground);
}

// --- Geometry -----------------------------------------------------------------

type Boxes = Map<Element, { readonly name: string; readonly box: readonly number[] }>;

function boxes(selector: string): Boxes {
  return new Map(
    all(selector).flatMap((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return width ? [[element, { name: element.getAttribute("aria-label") ?? element.textContent ?? "", box: [x, y, width, height] }] as const] : [];
    })
  );
}

/** The controls that are still there and are now elsewhere, or of another size. */
function moved(before: Boxes, after: Boxes): string[] {
  return [...before].flatMap(([element, { name, box }]) => {
    const now = after.get(element)?.box;
    return now && box.some((value, i) => Math.abs(value - now[i]!) > 0.5) ? [`${name}: ${box.map(Math.round).join()} -> ${now.map(Math.round).join()}`] : [];
  });
}

const FIXED = ".dg-bar button, .dg-bar input, .dg-tools button";
/** With the margins' own controls, which move only when the margins do. */
const STILL = `${FIXED}, .dg-tab, .dg-tabs > button`;

/** The controls of a part that are not wholly on the screen. */
function offScreen(part: ".dg-bar" | ".dg-strip"): string[] {
  const shell = one(".dg-shell").getBoundingClientRect();
  return all(`${part} button, ${part} input, ${part} select`)
    .filter((element) => element.checkVisibility({ visibilityProperty: true }) && element.getBoundingClientRect().width > 0)
    .filter((element) => {
      const { left, right } = element.getBoundingClientRect();
      return left < shell.left - 0.5 || right > shell.right + 0.5;
    })
    .map((element) => element.getAttribute("aria-label") ?? element.textContent ?? "");
}

// ---------------------------------------------------------------------------
// The five sizes
// ---------------------------------------------------------------------------

describe.each(SIZES)("at $name", (size) => {
  const isCompact = size.width < STUDIO_BREAKPOINTS.width.md;
  const isPhone = size.width < STUDIO_BREAKPOINTS.width.sm;
  const isShort = !isPhone && size.height < STUDIO_BREAKPOINTS.height.short;

  describe.each(THEMES)("%s", (theme) => {
    it.each(MODES)("%s: the step of the script is that of the styles, and nothing is wider than the studio", async (mode) => {
      await mount({ size, theme, mode });
      const shell = one(".dg-shell");
      expect([shell.clientWidth, shell.clientHeight]).toEqual([size.width, size.height]);

      const { width } = STUDIO_BREAKPOINTS;
      const step = size.width >= width.xl ? "xl" : size.width >= width.lg ? "lg" : size.width >= width.md ? "md" : size.width >= width.sm ? "sm" : "xs";
      expect([shell.dataset.dgTier, step]).toEqual([size.tier, size.tier]);
      expect(getComputedStyle(one(".dg-margins")).position === "absolute").toBe(isCompact);
      expect(grid().dataset.dgMargins).toBe(isCompact ? "closed" : "open");
      expect(getComputedStyle(one(".dg-peek")).display).toBe(isPhone ? "flex" : "none");
      const columns = getComputedStyle(one(".dg-tools")).gridTemplateColumns.split(" ").length;
      if (isPhone) expect(columns).toBe(8);
      if (isShort) expect(columns).toBe(3);

      const studioRoot = one(".dg-root");
      expect(studioRoot.scrollWidth).toBeLessThanOrEqual(studioRoot.clientWidth);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(window.innerWidth);
      expect(desk().scrollWidth).toBeLessThanOrEqual(desk().clientWidth);

      expect(studioRoot.dataset.dgTheme).toBe(theme);
      const paper = one('.dg-scroll[data-dg-open="true"] .dg-paper');
      expect(getComputedStyle(paper).backgroundColor).toBe(PAPER[theme]);
      expect(getComputedStyle(paper).filter).toBe("none");
      expect(faintText()).toEqual([]);
    });
  });

  // (`overflow: clip` alone does not do that: Chromium counts what is cut off; highlight has the most controls to set)
  it("keeps grid, bar, property strip and open margins inside the shell", async () => {
    await mount({ size });
    note(`grid ${size.name} scrollWidth/clientWidth`, [grid().scrollWidth, grid().clientWidth]);
    expect(grid().scrollWidth).toBeLessThanOrEqual(grid().clientWidth);

    note(`bar ${size.name} off screen`, offScreen(".dg-bar"));
    expect(offScreen(".dg-bar")).toEqual([]);

    studioApi().controller.doc.transact("Add", (tx) => tx.add("1", createTextMarkup({ id: "hl", kind: "highlight", rects: [{ x: 30, y: 78, width: 170, height: 28 }], text: "Hello text layer" })), { origin: "user" });
    studioApi().locate("hl");
    await settle();
    expect(one(".dg-context-name").textContent).toBe("1 mark");
    note(`strip ${size.name} off screen`, offScreen(".dg-strip"));
    expect(offScreen(".dg-strip")).toEqual([]);

    for (const mode of MODES) {
      studioApi().controller.setMode(mode);
      studioApi().controller.setMarginsOpen(true);
      await settle();
      expect(grid().scrollWidth).toBeLessThanOrEqual(grid().clientWidth);
    }
  });

  it("no control moves for a tool, a fit, a theme or the margins", async () => {
    await mount({ size });
    const still = boxes(STILL);
    expect(still.size).toBeGreaterThan(20);
    for (const tool of all<HTMLButtonElement>(".dg-tools button[aria-keyshortcuts], .dg-tools button[aria-pressed]")) {
      tool.click();
      await frames();
      expect(moved(still, boxes(STILL))).toEqual([]);
    }
    const fits = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const fit = one<HTMLButtonElement>(".dg-bar .dg-fit");
      fit.click();
      await settle();
      fits.add(fit.textContent!);
      expect(moved(still, boxes(STILL))).toEqual([]);
    }
    expect(fits.size).toBe(3);
    for (let i = 0; i < 3; i++) {
      one<HTMLButtonElement>('.dg-bar button[aria-label^="Theme:"]').click();
      await settle();
      expect(moved(still, boxes(STILL))).toEqual([]);
    }
    const fixed = boxes(FIXED);
    for (let i = 0; i < 2; i++) {
      one<HTMLButtonElement>('.dg-bar button[aria-label^="Margins,"]').click();
      await settle();
      expect(moved(fixed, boxes(FIXED))).toEqual([]);
    }
  });

  // (a title that is cut to give the PDF's controls room would move the switch beside it)
  it("the mode switch and the first tool stay where they are when the mode changes", async () => {
    await mount({ size });
    const selector = '.dg-bar [aria-label="Mode"] button, .dg-tools button[aria-label="Select"]';
    const before = boxes(selector);
    for (const mode of ["Text", "PDF"]) {
      textButton(mode, ".dg-bar").click();
      await settle();
      note(`mode ${mode} at ${size.name} moved`, moved(before, boxes(selector)));
      expect(moved(before, boxes(selector))).toEqual([]);
    }
  });
});

describe("the steps", () => {
  it("are at the same sizes in the script and in the styles", async () => {
    await mount({ mode: "text" });
    const cases = [
      [1320, 900, "xl"],
      [1319, 900, "lg"],
      [1180, 900, "lg"],
      [1179, 900, "md"],
      [860, 900, "md"],
      [859, 900, "sm"],
      [560, 900, "sm"],
      [559, 900, "xs"],
      [700, 440, "sm"],
      [700, 439, "sm"],
    ] as const;
    for (const [width, height, tier] of cases) {
      await resizeTo({ width, height });
      const display = (selector: string): string => getComputedStyle(one(selector)).display;
      expect({
        width,
        height,
        tier: one(".dg-shell").dataset.dgTier,
        isOverlay: getComputedStyle(one(".dg-margins")).position === "absolute",
        hasPeek: display(".dg-peek") === "flex",
        hasClear: textButton("Clear", ".dg-bar").offsetWidth > 0,
        hasMore: button("More", ".dg-bar").offsetWidth > 0,
        isThreeColumns: display(".dg-tools") === "grid" && getComputedStyle(one(".dg-tools")).gridTemplateColumns.split(" ").length === 3,
      }).toEqual({
        width,
        height,
        tier,
        isOverlay: width < 860,
        hasPeek: width < 560,
        hasClear: width >= 1180,
        hasMore: width < 1180,
        isThreeColumns: width >= 560 && height < 440,
      });
    }
  });
});

// ---------------------------------------------------------------------------
// A PDF of four pages
// ---------------------------------------------------------------------------

describe.each(THEMES)("a PDF of four pages, %s", (theme) => {
  it("is paged through, viewed one page at a time and searched", async () => {
    await mount({ theme });
    const pageField = one<HTMLInputElement>(".dg-bar .dg-page-input");
    expect(one(".dg-page-count").textContent).toBe("of 4");
    expect(all("[data-dg-page-number]")).toHaveLength(4);

    await click(button("Next page", ".dg-bar"));
    await until(() => pageField.value === "2");
    await click(button("Single page", ".dg-bar"));
    expect(all("[data-dg-page-number]").map((paper) => paper.dataset.dgPageNumber)).toEqual(["2"]);
    await click(button("Scroll pages", ".dg-bar"));
    expect(all("[data-dg-page-number]")).toHaveLength(4);
    await click(button("Previous page", ".dg-bar"));
    await until(() => pageField.value === "1");

    await click(button("Find", ".dg-bar"));
    await userEvent.fill(one<HTMLInputElement>(".dg-find-input"), "Hello text layer");
    await until(() => one(".dg-find-count").textContent === "1/1");
    await key("{Escape}");
    expect(one(".dg-find").dataset.dgOpen).toBe("false");
  });

  it("takes a highlight and a rectangle, lists them, and joins the selected one to its card", async () => {
    await mount({ theme });
    await markPdf();
    const cards = all(".dg-card");
    expect(cards).toHaveLength(2);
    const quote = one(".dg-card .dg-quote-chip");
    expect(quote.textContent).toBe("Hello text layer");
    if (theme === "dark") {
      expect(getComputedStyle(quote).backgroundColor).toBe(PAPER.dark);
      expect(getComputedStyle(quote).color).toBe(INK);
      expect(contrast(rgba(INK), rgba(PAPER.dark))).toBeGreaterThanOrEqual(7);
    }
    expect(faintText()).toEqual([]);

    await click(button("Locate", ".dg-card"));
    await until(() => leader().dataset.dgOpen === "true");
    const path = one<SVGPathElement>(".dg-leader path").getAttribute("d")!;
    const numbers = path.match(/-?[\d.]+/g)!.map(Number);
    expect(numbers.every(Number.isFinite)).toBe(true);
    const shell = one(".dg-shell").getBoundingClientRect();
    const [startX, startY] = numbers as [number, number];
    const endX = numbers.at(-1)!;
    expect(startX).toBeGreaterThan(0);
    expect(startY).toBeLessThan(shell.height);
    expect(Math.abs(endX - (cards[0]!.getBoundingClientRect().left - shell.left))).toBeLessThanOrEqual(1);

    // The mark leaves the desk: the line goes, and comes back with it.
    desk().scrollTop = desk().scrollHeight;
    await until(() => leader().dataset.dgOpen === "false");
    desk().scrollTop = 0;
    await until(() => leader().dataset.dgOpen === "true");

    // The card leaves the list: the same.
    await addRects("3", 18);
    const stream = one(".dg-stream");
    stream.scrollTop = stream.scrollHeight;
    await until(() => leader().dataset.dgOpen === "false");
    stream.scrollTop = 0;
    await until(() => leader().dataset.dgOpen === "true");
  });
});

// (the highlight's own `multiply` stays inside its canvas: the layer has to be multiplied too)
describe.each(MODES)("highlighted words in the %s mode", (mode) => {
  it("keep a contrast of 4.5:1", async () => {
    await mount({ mode });
    let words: DOMRect;
    if (mode === "pdf") {
      await markPdf();
      words = one('[data-dg-page-number="1"] .textLayer span').getBoundingClientRect();
    } else {
      const range = document.createRange();
      const text = one(".dg-paper .dg-prose").firstChild!;
      range.setStart(text, 0);
      range.setEnd(text, 30);
      words = range.getBoundingClientRect();
      const before = await paintedContrast(words);
      expect(before).toBeGreaterThanOrEqual(4.5);
      await click(button("Highlight", ".dg-tools"));
      await drag([words.left + 1, words.top + words.height / 2], [words.right - 1, words.top + words.height / 2]);
      await click(button("Select", ".dg-tools"));
    }
    studioApi().controller.doc.clearSelection({ origin: "user" });
    await settle();
    expect(all('.dg-card [data-dg-mark="text-highlight"]')).toHaveLength(1);
    const ratio = await paintedContrast(words);
    note(`highlighted words, ${mode}`, ratio);
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
});

describe.each(THEMES)("marks of the studio, %s", (theme) => {
  // (in the dark too it crosses paper that stays light)
  it("the leader line is seen on the paper (3:1)", async () => {
    await mount({ theme });
    const ratio = contrast(rgba(getComputedStyle(leader()).stroke), rgba(PAPER[theme]));
    note(`leader on paper, ${theme}`, [getComputedStyle(leader()).stroke, ratio]);
    expect(ratio).toBeGreaterThanOrEqual(3);
  });

  it("the inks of the tool icons are seen on the rail, unpressed and pressed (3:1)", async () => {
    await mount({ theme });
    const ground = backgroundOf(one(".dg-tools"));
    const faint = all<SVGElement>('.dg-tools button[aria-pressed="false"] .dg-tool-ink').flatMap((ink) => {
      const ratio = contrast(over(rgba(getComputedStyle(ink).stroke), ground), ground);
      return ratio < 3 ? [`${ink.closest("button")!.getAttribute("aria-label")} ${ratio.toFixed(2)}`] : [];
    });
    for (const label of ["Pencil", "Ellipse"]) {
      const btn = button(label, ".dg-tools");
      await click(btn);
      const ink = one<SVGElement>(`.dg-tools button[aria-label="${label}"] .dg-tool-ink`);
      const pressedGround = backgroundOf(btn);
      const ratio = contrast(over(rgba(getComputedStyle(ink).stroke), pressedGround), pressedGround);
      if (ratio < 3) faint.push(`${label} pressed ${ratio.toFixed(2)}`);
    }
    note(`faint tool inks, ${theme}`, faint);
    expect(faint).toEqual([]);
  });
});

// ("Open PDF" and "Find" are there in the PDF mode alone)
describe("the mode switch", () => {
  it("leaves Undo and Redo where they are", async () => {
    await mount();
    const selector = '.dg-bar button[aria-label="Undo"], .dg-bar button[aria-label="Redo"]';
    const before = boxes(selector);
    textButton("Text", ".dg-bar").click();
    await settle();
    note("undo and redo moved", moved(before, boxes(selector)));
    expect(moved(before, boxes(selector))).toEqual([]);
  });

  it("leaves what is at the end of a wide bar where it is", async () => {
    await mount();
    const selector = '.dg-bar button[aria-label^="Theme:"], .dg-bar button[aria-label^="Margins,"], .dg-bar button[aria-haspopup="menu"]';
    const before = boxes(selector);
    expect(before.size).toBe(3);
    for (const mode of ["Text", "PDF"]) {
      textButton(mode, ".dg-bar").click();
      await settle();
      expect(moved(before, boxes(selector))).toEqual([]);
    }
  });

  it("keeps bar and strip on screen and controls still across mode switches at intermediate widths", async () => {
    await mount({ size: { name: "1200x768", width: 1200, height: 768, tier: "lg" } });
    studioApi().controller.doc.transact("Add", (tx) => tx.add("1", createTextMarkup({ id: "hl", kind: "highlight", rects: [{ x: 30, y: 78, width: 170, height: 28 }], text: "Hello text layer" })), { origin: "user" });
    studioApi().locate("hl");
    await settle();
    const stable = '.dg-bar [aria-label="Mode"] button, .dg-bar button[aria-label="Undo"], .dg-bar button[aria-label="Redo"], .dg-bar button[aria-label^="Margins,"]';
    for (const width of [880, 920, 1200]) {
      await resizeTo({ width, height: 768 });
      expect(grid().scrollWidth, `grid@${width}`).toBeLessThanOrEqual(grid().clientWidth);
      expect(one(".dg-bar").scrollWidth, `bar@${width}`).toBeLessThanOrEqual(one(".dg-bar").clientWidth);
      expect(offScreen(".dg-bar"), `bar offScreen@${width}`).toEqual([]);
      expect(offScreen(".dg-strip"), `strip offScreen@${width}`).toEqual([]);
      const before = boxes(stable);
      for (const mode of ["Text", "PDF"]) {
        textButton(mode, ".dg-bar").click();
        if (mode === "PDF") await until(() => host.querySelector('.dg-bar button[aria-label="Find"]'));
        await settle();
        expect(moved(before, boxes(stable)), `mode ${mode}@${width}`).toEqual([]);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// The text mode, the keys and the focus
// ---------------------------------------------------------------------------

describe("the text mode", () => {
  const press1 = vi.fn();
  const content = (
    <p style={{ margin: 0 }}>
      <button type="button" data-testid="own" style={{ width: 160, height: 40 }} onClick={press1}>
        A button of the host
      </button>
    </p>
  );
  beforeEach(() => press1.mockClear());

  it("lets a press reach the host's button under the drawing, with the select tool alone", async () => {
    await mount({ mode: "text", textContent: content, textPointerPassThrough: "select-idle" });
    const own = one('[data-testid="own"]');
    await press(own);
    expect(press1).toHaveBeenCalledTimes(1);
    await click(button("Rectangle", ".dg-tools"));
    await press(own);
    expect(press1).toHaveBeenCalledTimes(1);
    await click(button("Select", ".dg-tools"));
    await press(own);
    expect(press1).toHaveBeenCalledTimes(2);
  });

  it('keeps the press with "never"', async () => {
    await mount({ mode: "text", textContent: content, textPointerPassThrough: "never" });
    await press(one('[data-testid="own"]'));
    expect(press1).not.toHaveBeenCalled();
  });

  it("makes the sheet 40px wider and narrower by the arrow keys on its corner", async () => {
    await mount({ mode: "text" });
    const sheet = one(".dg-paper.dg-sheet");
    const { offsetWidth } = sheet;
    one<HTMLButtonElement>('.dg-corner[data-dg-corner="se"]').focus();
    await key("{ArrowRight}");
    expect(sheet.offsetWidth).toBe(offsetWidth + 40);
    await key("{ArrowLeft}");
    expect(sheet.offsetWidth).toBe(offsetWidth);
  });
});

describe("the list of marks", () => {
  it("keeps the focus when the Delete key takes a mark: the next card, then the search", async () => {
    await mount({ mode: "text" });
    await addRects("main", 2);
    const [first, second] = all(".dg-card");
    first!.focus();
    await key("{Delete}");
    expect(all(".dg-card")).toHaveLength(1);
    expect(document.activeElement).toBe(second);
    await key("{Delete}");
    expect(all(".dg-card")).toHaveLength(0);
    expect(document.activeElement).toBe(one('input[aria-label="Search marks"]'));
  });
});

describe("Escape", () => {
  it("closes what is on top first: a menu, then the find bar", async () => {
    await mount();
    await click(button("Find", ".dg-bar"));
    await click(textButton("Export", ".dg-bar"));
    const menu = one('[role="menu"][aria-label="Export"]');
    expect([menu.dataset.dgOpen, one(".dg-find").dataset.dgOpen]).toEqual(["true", "true"]);
    await key("{Escape}");
    expect([menu.dataset.dgOpen, one(".dg-find").dataset.dgOpen]).toEqual(["false", "true"]);
    expect(document.activeElement).toBe(textButton("Export", ".dg-bar"));
    await key("{Escape}");
    expect(one(".dg-find").dataset.dgOpen).toBe("false");
    expect(document.activeElement).not.toBe(document.body);
  });

  it("closes the find bar before the margins that lie over a card", async () => {
    await mount({ size: CARD });
    studioApi().focus("find");
    await settle();
    studioApi().focus("margins");
    await settle();
    expect([one(".dg-find").dataset.dgOpen, grid().dataset.dgMargins]).toEqual(["true", "open"]);
    await key("{Escape}");
    expect([one(".dg-find").dataset.dgOpen, grid().dataset.dgMargins]).toEqual(["false", "open"]);
    await key("{Escape}");
    expect(grid().dataset.dgMargins).toBe("closed");
    expect(document.activeElement).not.toBe(document.body);
    // (the margins came in from beside the grid, with the focus going into them on their way)
    expect(grid().scrollLeft).toBe(0);
  });

  it("closes the sheet of a phone, which its line about the current note opens", async () => {
    await mount({ size: PHONE });
    await addRects("1", 1);
    await click(one(".dg-peek-note"));
    expect(grid().dataset.dgMargins).toBe("open");
    await key("{Escape}");
    expect(grid().dataset.dgMargins).toBe("closed");
  });
});
