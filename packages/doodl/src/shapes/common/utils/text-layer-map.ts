/**
 * Text layer map
 *
 * One reading of a PDF text layer, shared by both directions:
 * - text-intersection.ts (bounds -> text: what text is under this mark?)
 * - text-bounds-finder.ts (text -> bounds: where does this text appear?)
 *
 * A text layer is a list of runs (PDF.js spans). The map joins their text into
 * one string and remembers, for every character of that string, the run and
 * the character it came from. Between two runs the map decides, by one rule
 * ({@link needsSeparator}), whether a space is inserted:
 *
 * - runs of one span, or touching, or overlapping by rounding: no separator
 *   ("Smi" + "th" is "Smith", PDF.js splits one word over several spans);
 * - a visible gap, measured in font heights (so it does not depend on zoom):
 *   a space ("John" + "Smith" is "John Smith");
 * - another line (or a rotated run): a space;
 * - the text on either side of the join already has whitespace there, or the
 *   previous run ends in a soft hyphen: nothing is added.
 *
 * The rule needs only two things per run: its text and its box. A box is read
 * lazily, so a layer whose runs are never compared costs no layout.
 *
 * Two builders feed the map:
 * - {@link mapTextLayer}: the runs of a DOM text layer in document order, boxes
 *   from the spans (the finder; cheap, no per-character measuring);
 * - {@link buildCharTextMap}: measured characters in reading order (line by
 *   line, rotated runs as one run in text order), for extraction.
 *
 * The core is pure and works on plain boxes, so it is tested in node.
 */

import type { Bounds } from "../../../types/geometry";

// =============================================================================
// THE ONE SEPARATOR RULE
// =============================================================================

/**
 * Horizontal gap between two runs, as a fraction of the previous run's height
 * (a proxy for the font size), above which they are two words. A space glyph
 * is about 0.22 font heights wide, so 0.15 sits between "no gap" and "a space".
 */
export const WORD_GAP_RATIO = 0.15;

/**
 * Two runs that overlap by more than this many heights (the smaller of the two)
 * are not one word: a stretched span running over its neighbour. A rounding
 * overlap is about a pixel.
 */
export const WORD_OVERLAP_RATIO = 0.2;

/** Vertical offset of two runs' tops, as a fraction of the previous run's height, above which they are on different lines. */
const LINE_OFFSET_RATIO = 0.5;

const SOFT_HYPHEN = "­";
/** Whitespace other than U+FEFF (a BOM is not whitespace for this decision), at the end / start of a string. */
const SPACE_AT_END_RE = /[^\S\u{feff}]$/u;
const SPACE_AT_START_RE = /^[^\S\u{feff}]/u;

/** A box in any one coordinate space (screen pixels for a DOM layer). */
export interface MapBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * One run of text: a text-layer span, or the part of one on one line.
 */
export interface MapRun<K = unknown> {
  /** Identity of the run (a DOM Text node, for a DOM layer). */
  key: K;
  /**
   * Runs of one group are one piece of text: never separated (two text nodes
   * of one span). Defaults to the run itself.
   */
  group?: unknown;
  /** The run's text. */
  text: string;
  /** The run's box, or null when it has none. Called at most once per run. */
  box(): MapBox | null;
  /** The run reads along a slope (vertical, diagonal): it is always a word of its own. */
  rotated?: boolean;
  /** Line number when the builder already grouped runs into lines; runs of different lines are separated. */
  line?: number;
}

/**
 * Should a separator (a space) go between `prev` and `curr`, which follow each
 * other in the map? `prevText` is the text before the join (only its last
 * character is read).
 *
 * Both paths use exactly this rule; see the file header.
 */
export function needsSeparator(
  prev: MapRun,
  curr: MapRun,
  prevLast: string,
  prevBox: () => MapBox | null,
  currBox: () => MapBox | null
): boolean {
  if ((prev.group ?? prev) === (curr.group ?? curr)) return false;
  if (SPACE_AT_END_RE.test(prevLast) || SPACE_AT_START_RE.test(curr.text)) {
    return false; // whitespace is already there
  }
  if (prevLast === SOFT_HYPHEN) return false; // "confi" + SHY, then "dential": one word

  if (prev.rotated || curr.rotated) return true;
  if (
    prev.line !== undefined &&
    curr.line !== undefined &&
    prev.line !== curr.line
  ) {
    return true;
  }

  const a = prevBox();
  const b = currBox();
  if (!a || !b) return false;
  const aHeight = a.bottom - a.top;
  if (Math.abs(b.top - a.top) > aHeight * LINE_OFFSET_RATIO) return true;

  const gap = b.left - a.right;
  if (gap > aHeight * WORD_GAP_RATIO) return true;
  const height = Math.min(aHeight, b.bottom - b.top);
  return gap < -height * WORD_OVERLAP_RATIO;
}

// =============================================================================
// THE MAP
// =============================================================================

/**
 * The text of a list of runs, with an index map back to the runs.
 *
 * `text[i]` (a UTF-16 unit) came from character `charOf[i]` of run `runOf[i]`;
 * a separator the map inserted has `runOf[i] === -1`.
 */
export interface TextMap<K = unknown> {
  runs: MapRun<K>[];
  text: string;
  runOf: number[];
  charOf: number[];
}

/**
 * Join the runs, in the order given, into one text, inserting a space where
 * {@link needsSeparator} says the runs are apart. Empty runs are skipped.
 * Linear in the size of the text.
 */
export function buildTextMap<K>(runs: MapRun<K>[]): TextMap<K> {
  const parts: string[] = [];
  const runOf: number[] = [];
  const charOf: number[] = [];

  // Boxes are read once per run, on first use.
  const boxes = new Map<MapRun<K>, MapBox | null>();
  const boxOf = (run: MapRun<K>) => (): MapBox | null => {
    if (!boxes.has(run)) boxes.set(run, run.box());
    return boxes.get(run) ?? null;
  };

  let prev: MapRun<K> | null = null;
  let prevLast = "";

  runs.forEach((run, r) => {
    const text = run.text;
    if (text.length === 0) return;

    if (
      prev &&
      parts.length > 0 &&
      needsSeparator(prev, run, prevLast, boxOf(prev), boxOf(run))
    ) {
      parts.push(" ");
      runOf.push(-1);
      charOf.push(-1);
    }

    for (let i = 0; i < text.length; i++) {
      parts.push(text[i] ?? "");
      runOf.push(r);
      charOf.push(i);
    }
    prev = run;
    prevLast = text[text.length - 1] ?? "";
  });

  return { runs, text: parts.join(""), runOf, charOf };
}

// =============================================================================
// DOM TEXT LAYER (the finder)
// =============================================================================

/**
 * The element that holds a text node (the span of a PDF.js text layer), whose
 * box is the node's position.
 */
export function getParentSpan(textNode: Text): Element | null {
  let parent: Node | null = textNode.parentNode;
  while (parent && parent.nodeType !== Node.ELEMENT_NODE) {
    parent = parent.parentNode;
  }
  return parent as Element | null;
}

/**
 * The text map of a DOM text layer: every text node in document order, one run
 * each; a run's box is its span's bounding rect.
 *
 * Built once per call; the DOM is touched once per text node (and, lazily,
 * once per span box).
 */
export function mapTextLayer(textLayer: HTMLElement): TextMap<Text> {
  const runs: MapRun<Text>[] = [];
  const walker = document.createTreeWalker(textLayer, NodeFilter.SHOW_TEXT);
  for (
    let node = walker.nextNode() as Text | null;
    node;
    node = walker.nextNode() as Text | null
  ) {
    const text = node.textContent ?? "";
    if (text.length === 0) continue;
    const span = getParentSpan(node);
    runs.push({
      key: node,
      group: span ?? undefined,
      text,
      box: () => {
        if (!span) return null;
        const r = span.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      },
    });
  }
  return buildTextMap(runs);
}

// =============================================================================
// MEASURED CHARACTERS (extraction)
// =============================================================================

/**
 * One character of the text layer with its measured box.
 *
 * `rect` is in the same coordinate space as the area handed to the caller.
 * `node` identifies the text node (span) the character came from; two
 * characters with the same `node` belong to the same run of text.
 */
export interface MeasuredChar {
  char: string;
  rect: Bounds;
  node: unknown;
}

/** A measured text map: the map plus, for every text unit, its character (null for a separator). */
export interface CharTextMap {
  map: TextMap<unknown>;
  /** `units[i]` is the measured character of `map.text[i]`, null for an inserted separator. */
  units: (MeasuredChar | null)[];
}

/**
 * A step of a character centre smaller than this many character heights counts
 * as "about zero" when deciding whether a span runs one way (jitter, rounding).
 */
const ROTATED_STEP_TOLERANCE = 0.1;

/**
 * A rotated span's centres must drift vertically by more than this many
 * character heights from its first to its last character.
 */
const ROTATED_MIN_DRIFT = 0.5;

function charCenterY(c: MeasuredChar): number {
  return c.rect.y + c.rect.height / 2;
}

/**
 * Is this span (its characters in text order) rotated: vertical, diagonal or
 * only a few degrees off the horizontal?
 *
 * The centres of its visible characters move one way in x and one way in y
 * (steps of about zero allowed), and the vertical drift from the first to the
 * last character exceeds half a character height, spread over the span rather
 * than in one jump. A wrapped horizontal text node is not rotated: its x jumps
 * back at a line break. A subscript is not either: its y goes down and up again.
 */
function isRotatedRun(chars: MeasuredChar[]): boolean {
  const visible = chars.filter((c) => c.char.trim() !== "");
  if (visible.length < 3) return false;

  const meanHeight =
    visible.reduce((sum, c) => sum + c.rect.height, 0) / visible.length;
  const tolerance = meanHeight * ROTATED_STEP_TOLERANCE;

  let xUp = false;
  let xDown = false;
  let yUp = false;
  let yDown = false;
  let largestStepY = 0;
  for (let i = 1; i < visible.length; i++) {
    const prev = visible[i - 1] as MeasuredChar;
    const cur = visible[i] as MeasuredChar;
    const dx =
      cur.rect.x + cur.rect.width / 2 - (prev.rect.x + prev.rect.width / 2);
    const dy = charCenterY(cur) - charCenterY(prev);
    if (dx > tolerance) xUp = true;
    if (dx < -tolerance) xDown = true;
    if (dy > tolerance) yUp = true;
    if (dy < -tolerance) yDown = true;
    largestStepY = Math.max(largestStepY, Math.abs(dy));
  }
  if ((xUp && xDown) || (yUp && yDown)) return false;

  const drift = Math.abs(
    charCenterY(visible[visible.length - 1] as MeasuredChar) -
      charCenterY(visible[0] as MeasuredChar)
  );
  // One big jump is an indented line break, not a slope.
  return drift > meanHeight * ROTATED_MIN_DRIFT && largestStepY <= drift * 0.85;
}

/**
 * Group measured characters into visual lines: characters whose boxes share at
 * least half of the smaller height with the line's first character. Each line
 * is ordered by `orderLine`; the lines come back in the order they were met.
 */
function groupIntoLines(chars: MeasuredChar[]): MeasuredChar[][] {
  const lines: { top: number; bottom: number; chars: MeasuredChar[] }[] = [];

  for (const c of chars) {
    const top = c.rect.y;
    const bottom = c.rect.y + c.rect.height;
    const line = lines.find((l) => {
      const overlap = Math.min(bottom, l.bottom) - Math.max(top, l.top);
      const smaller = Math.min(bottom - top, l.bottom - l.top);
      return overlap > 0 && overlap >= smaller * 0.5;
    });
    if (line) {
      line.chars.push(c);
    } else {
      lines.push({ top, bottom, chars: [c] });
    }
  }

  return lines.map((l) => orderLine(l.chars));
}

/**
 * Put the characters of one line left to right without interleaving spans.
 *
 * A span's characters keep their text order; the spans (one text node on this
 * line) are ordered by where they start. Sorting single characters would mix the
 * tails of neighbouring spans whose boxes overlap, which PDF.js text layers do
 * when a fallback font is wider than the PDF's font.
 */
function orderLine(chars: MeasuredChar[]): MeasuredChar[] {
  const segments = new Map<unknown, MeasuredChar[]>();
  for (const c of chars) {
    const segment = segments.get(c.node);
    if (segment) segment.push(c);
    else segments.set(c.node, [c]);
  }
  const left = (segment: MeasuredChar[]): number =>
    Math.min(...segment.map((c) => c.rect.x));
  return [...segments.values()].sort((a, b) => left(a) - left(b)).flat();
}

/** Vertical centre of a line: of its visible characters, or of all of them when it has none. */
function lineCenter(chars: MeasuredChar[]): number {
  const visible = chars.filter((c) => c.char.trim() !== "");
  const pool = visible.length > 0 ? visible : chars;
  const top = Math.min(...pool.map((c) => c.rect.y));
  const bottom = Math.max(...pool.map((c) => c.rect.y + c.rect.height));
  return (top + bottom) / 2;
}

/** Split an ordered line into its runs: consecutive characters of one text node. */
function splitIntoRuns(chars: MeasuredChar[]): MeasuredChar[][] {
  const runs: MeasuredChar[][] = [];
  for (const c of chars) {
    const last = runs[runs.length - 1];
    if (last && (last[0] as MeasuredChar).node === c.node) last.push(c);
    else runs.push([c]);
  }
  return runs;
}

/** Hull of the boxes of a run's characters. */
function hullOf(chars: MeasuredChar[]): MapBox {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const c of chars) {
    left = Math.min(left, c.rect.x);
    top = Math.min(top, c.rect.y);
    right = Math.max(right, c.rect.x + c.rect.width);
    bottom = Math.max(bottom, c.rect.y + c.rect.height);
  }
  return { left, top, right, bottom };
}

/**
 * The text map of measured characters, in reading order.
 *
 * Characters with an empty box (width and height both 0) are dropped. A span
 * that runs along a slope (vertical, diagonal; see `isRotatedRun`) is one run in
 * text order and a word of its own. Everything else is grouped into visual
 * lines, read top to bottom; the spans of a line read left to right, each in
 * its own text order; a text node that wraps over several lines contributes a
 * run to each line. Separators come from the shared rule.
 *
 * Every run of the map has a `line` number: the runs of one visual line share
 * it, a rotated run has its own. `line` follows the order of the map.
 */
export function buildCharTextMap(chars: MeasuredChar[]): CharTextMap {
  const usable = chars.filter((c) => c.rect.width > 0 || c.rect.height > 0);

  const byNode = new Map<unknown, MeasuredChar[]>();
  for (const c of usable) {
    const run = byNode.get(c.node);
    if (run) run.push(c);
    else byNode.set(c.node, [c]);
  }
  const rotatedRuns = [...byNode.values()].filter(isRotatedRun);
  const rotatedNodes = new Set(
    rotatedRuns.map((run) => (run[0] as MeasuredChar).node)
  );
  const upright = usable.filter((c) => !rotatedNodes.has(c.node));

  const lines: { chars: MeasuredChar[]; rotated: boolean }[] = [
    ...groupIntoLines(upright).map((line) => ({ chars: line, rotated: false })),
    ...rotatedRuns.map((run) => ({ chars: run, rotated: true })),
  ]
    .filter((line) => line.chars.length > 0)
    .map((line) => ({ line, center: lineCenter(line.chars) }))
    .sort((a, b) => a.center - b.center)
    .map(({ line }) => line);

  const runChars: MeasuredChar[][] = [];
  const runs: MapRun<unknown>[] = [];
  lines.forEach((line, lineNumber) => {
    for (const chars of line.rotated ? [line.chars] : splitIntoRuns(line.chars)) {
      runChars.push(chars);
      runs.push({
        key: (chars[0] as MeasuredChar).node,
        text: chars.map((c) => c.char).join(""),
        box: () => hullOf(chars),
        rotated: line.rotated,
        line: lineNumber,
      });
    }
  });

  const map = buildTextMap(runs);
  const units = map.runOf.map((run, i) =>
    run < 0 ? null : (runChars[run] as MeasuredChar[])[map.charOf[i] as number] ?? null
  );
  return { map, units };
}
