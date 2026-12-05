/**
 * Text intersection utilities
 *
 * Utilities for finding text content that intersects with shape bounds.
 * Used by geometric shapes to extract text from underlying DOM text layers.
 */

import type { Bounds } from "../../../types/geometry";

// =============================================================================
// TYPES
// =============================================================================

/**
 * Text node with its bounding information
 */
export interface TextNodeInfo {
  /** Text content */
  text: string;
  /** Bounds in canvas coordinates */
  bounds: Bounds;
  /** Original DOM element */
  element: Element;
}

/**
 * Intersection mode
 */
export type IntersectionMode =
  | "intersect" // Any overlap
  | "contain"; // Text must be fully contained in bounds

// =============================================================================
// BOUNDS GEOMETRY HELPERS
// =============================================================================

/**
 * Check if two bounds intersect (any overlap)
 */
export function boundsIntersect(a: Bounds, b: Bounds): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

/**
 * Check if inner bounds are fully contained within outer bounds
 */
export function boundsContain(outer: Bounds, inner: Bounds): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

/**
 * Calculate intersection area between two bounds
 */
export function getIntersectionArea(a: Bounds, b: Bounds): number {
  const xOverlap = Math.max(
    0,
    Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  );
  const yOverlap = Math.max(
    0,
    Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
  );
  return xOverlap * yOverlap;
}

// =============================================================================
// DOM TEXT NODE EXTRACTION
// =============================================================================

/**
 * Get all text nodes with their bounds from a text layer element
 *
 * Walks the DOM tree and extracts text-containing elements with their
 * bounding rectangles converted to canvas coordinates.
 *
 * @param textLayer - The text layer DOM element
 * @param scale - Canvas scale factor
 * @param offset - The text layer's top-left in canvas coordinates, in screen
 *   pixels (see TextExtractionContext.offset); added, not subtracted
 */
export function getTextNodes(
  textLayer: HTMLElement,
  scale: number,
  offset: { x: number; y: number } = { x: 0, y: 0 }
): TextNodeInfo[] {
  const result: TextNodeInfo[] = [];
  const layerRect = textLayer.getBoundingClientRect();

  // Find all elements that contain text
  const walker = document.createTreeWalker(
    textLayer,
    NodeFilter.SHOW_TEXT,
    null
  );

  let node: Node | null = walker.nextNode();
  while (node) {
    const textContent = node.textContent?.trim();
    if (textContent && node.parentElement) {
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = range.getClientRects();

      for (const rect of rects) {
        if (rect.width > 0 && rect.height > 0) {
          // Convert to canvas coordinates
          const bounds: Bounds = {
            x: (rect.left - layerRect.left + offset.x) / scale,
            y: (rect.top - layerRect.top + offset.y) / scale,
            width: rect.width / scale,
            height: rect.height / scale,
          };

          result.push({
            text: textContent,
            bounds,
            element: node.parentElement,
          });
        }
      }
    }
    node = walker.nextNode();
  }

  return result;
}

/**
 * Get text from span elements (common in PDF text layers)
 *
 * Many PDF viewers render text as individual span elements.
 * This function extracts text from span-based text layers.
 */
export function getTextFromSpans(
  textLayer: HTMLElement,
  scale: number,
  offset: { x: number; y: number } = { x: 0, y: 0 }
): TextNodeInfo[] {
  const result: TextNodeInfo[] = [];
  const layerRect = textLayer.getBoundingClientRect();

  // Query all span elements (common in PDF.js text layers)
  const spans = textLayer.querySelectorAll("span");

  for (const span of spans) {
    const text = span.textContent?.trim();
    if (!text) continue;

    const rect = span.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;

    const bounds: Bounds = {
      x: (rect.left - layerRect.left + offset.x) / scale,
      y: (rect.top - layerRect.top + offset.y) / scale,
      width: rect.width / scale,
      height: rect.height / scale,
    };

    result.push({
      text,
      bounds,
      element: span,
    });
  }

  return result;
}

// =============================================================================
// TEXT INTERSECTION QUERIES
// =============================================================================

/**
 * Find text nodes that intersect with given bounds
 *
 * @param nodes - Text nodes to search
 * @param bounds - Shape bounds to check against
 * @param mode - Intersection mode ("intersect" or "contain")
 */
export function findIntersectingText(
  nodes: TextNodeInfo[],
  bounds: Bounds,
  mode: IntersectionMode = "intersect"
): TextNodeInfo[] {
  return nodes.filter((node) => {
    if (mode === "contain") {
      return boundsContain(bounds, node.bounds);
    }
    return boundsIntersect(bounds, node.bounds);
  });
}

/**
 * Calculate what percentage of text bounds is inside shape bounds
 */
function getOverlapRatio(shapeBounds: Bounds, textBounds: Bounds): number {
  const intersection = getIntersectionArea(shapeBounds, textBounds);
  const textArea = textBounds.width * textBounds.height;
  return textArea > 0 ? intersection / textArea : 0;
}

/**
 * Find text nodes sorted by reading order (top-to-bottom, left-to-right)
 *
 * Sorts by Y position first (grouping into rows), then by X position.
 * This ensures extracted text follows natural reading order.
 *
 * Only includes text nodes where >50% of the text is inside the shape bounds.
 * This prevents including text that barely overlaps with the shape edge.
 */
export function findIntersectingTextSorted(
  nodes: TextNodeInfo[],
  bounds: Bounds,
  minOverlapRatio: number = 0.5
): TextNodeInfo[] {
  const ROW_TOLERANCE = 5; // Pixels tolerance for same-row grouping

  return nodes
    .filter((node) => {
      // Require significant overlap - at least minOverlapRatio of text must be inside shape
      const ratio = getOverlapRatio(bounds, node.bounds);
      return ratio >= minOverlapRatio;
    })
    .sort((a, b) => {
      // Group by Y position (same row if within tolerance)
      const aY = a.bounds.y + a.bounds.height / 2; // Center Y
      const bY = b.bounds.y + b.bounds.height / 2;

      // If on same row (within tolerance), sort by X
      if (Math.abs(aY - bY) < ROW_TOLERANCE) {
        return a.bounds.x - b.bounds.x; // Left to right
      }

      // Otherwise sort by Y (top to bottom)
      return aY - bY;
    });
}

// =============================================================================
// CHARACTER-LEVEL EXTRACTION (Range API)
// =============================================================================

/**
 * Extract info needed for character-level extraction
 */
interface TextNodeWithDOMInfo {
  /** Text content */
  text: string;
  /** Bounds in canvas coordinates */
  bounds: Bounds;
  /** The actual DOM Text node (not the parent element) */
  textNode: Text;
  /** Parent element for reference */
  element: Element;
}

/**
 * Get text nodes with DOM Text node references for character-level extraction
 *
 * @param keepBlank - Also return whitespace-only nodes (PDF.js emits a span
 *   holding a single space between runs); word snapping needs them as separators
 */
function getTextNodesWithDOMInfo(
  textLayer: HTMLElement,
  scale: number,
  offset: { x: number; y: number } = { x: 0, y: 0 },
  keepBlank = false
): TextNodeWithDOMInfo[] {
  const result: TextNodeWithDOMInfo[] = [];
  const layerRect = textLayer.getBoundingClientRect();

  const walker = document.createTreeWalker(
    textLayer,
    NodeFilter.SHOW_TEXT,
    null
  );

  let node: Text | null = walker.nextNode() as Text | null;
  while (node) {
    const textContent = node.textContent ?? "";
    if (
      (keepBlank ? textContent.length > 0 : textContent.trim()) &&
      node.parentElement
    ) {
      const range = document.createRange();
      range.selectNodeContents(node);
      const rect = range.getBoundingClientRect();

      if (rect.width > 0 && rect.height > 0) {
        const bounds: Bounds = {
          x: (rect.left - layerRect.left + offset.x) / scale,
          y: (rect.top - layerRect.top + offset.y) / scale,
          width: rect.width / scale,
          height: rect.height / scale,
        };

        result.push({
          text: textContent,
          bounds,
          textNode: node,
          element: node.parentElement,
        });
      }
    }
    node = walker.nextNode() as Text | null;
  }

  return result;
}

/**
 * Convert shape bounds (canvas coordinates) to screen coordinates, the space
 * Range.getBoundingClientRect() reports in.
 */
function toScreenBounds(
  shapeBounds: Bounds,
  layerRect: DOMRect,
  scale: number,
  offset: { x: number; y: number }
): Bounds {
  return {
    x: shapeBounds.x * scale + layerRect.left - offset.x,
    y: shapeBounds.y * scale + layerRect.top - offset.y,
    width: shapeBounds.width * scale,
    height: shapeBounds.height * scale,
  };
}

/**
 * Extract characters from a text node that fall within shape bounds
 * Uses Range API for accurate character positioning
 *
 * @param textNode - The DOM Text node
 * @param shapeBounds - Shape bounds in screen coordinates
 * @param layerRect - Text layer's bounding rect for coordinate conversion
 * @param scale - Scale factor
 * @param offset - Optional offset
 * @returns Characters that fall within bounds
 */
function extractCharsInBounds(
  textNode: Text,
  shapeBounds: Bounds,
  layerRect: DOMRect,
  scale: number,
  offset: { x: number; y: number } = { x: 0, y: 0 }
): string {
  const text = textNode.textContent ?? "";
  if (!text) return "";

  // Convert shape bounds to screen coordinates for comparison
  const screenBounds = toScreenBounds(shapeBounds, layerRect, scale, offset);

  let result = "";

  for (let i = 0; i < text.length; i++) {
    try {
      const range = document.createRange();
      range.setStart(textNode, i);
      range.setEnd(textNode, i + 1);
      const charRect = range.getBoundingClientRect();

      // Check if character center is within shape bounds
      const charCenterX = charRect.left + charRect.width / 2;
      const charCenterY = charRect.top + charRect.height / 2;

      const isInside =
        charCenterX >= screenBounds.x &&
        charCenterX <= screenBounds.x + screenBounds.width &&
        charCenterY >= screenBounds.y &&
        charCenterY <= screenBounds.y + screenBounds.height;

      if (isInside) {
        result += text[i];
      }
    } catch {
      // Range API can throw for certain edge cases, skip character
      continue;
    }
  }

  return result;
}

// =============================================================================
// WORD SNAPPING
// =============================================================================

/**
 * One character of the text layer with its measured box.
 *
 * `rect` is in the same coordinate space as the area handed to `snapToWords`.
 * `node` identifies the text node (span) the character came from; two characters
 * with the same `node` belong to the same run of text.
 */
interface MeasuredChar {
  char: string;
  rect: Bounds;
  node: unknown;
}

/**
 * A gap between two characters of different spans no wider than this many
 * character heights is not visible, so the spans hold one word. A space glyph is
 * about 0.22 character heights wide.
 */
const WORD_JOIN_GAP_RATIO = 0.1;

/**
 * Two spans that overlap by more than this many character heights are not one
 * word (a stretched span running over its neighbour); rounding overlaps are
 * about a pixel.
 */
const WORD_JOIN_OVERLAP_RATIO = 0.2;

/** Share of a line's height a mark must cover to count as a mark on that line (rule 3). */
const LINE_TOUCH_RATIO = 0.5;

/** Share of a word's width that must lie inside the mark for the word to be taken. */
const WORD_TAKE_RATIO = 0.5;

/**
 * Edge characters dropped from the extracted text: spaces, `: ; , . ! ?` (also
 * their ideographic and full-width forms), an ellipsis, dashes, bullets.
 */
const EDGE_CLASS =
  "[\\s:;,.!?\\u3001\\u3002\\u30fb\\uff0c\\uff01\\uff1f\\uff1a\\uff1b\\-\\u2010-\\u2015\\u2212\\u2026\\u2022\\u2023\\u25E6\\u2043\\u2219\\u00B7\\u25CF\\u25CB\\u25AA\\u25A0]";
const LEADING_EDGE = new RegExp(`^${EDGE_CLASS}+`);
const TRAILING_EDGE = new RegExp(`${EDGE_CLASS}+$`);

interface TextWord {
  text: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  /** Mean vertical centre of the word's characters. */
  centerY: number;
  chars: MeasuredChar[];
  /** The word comes from a rotated span (its box is the union of its characters' boxes). */
  rotated: boolean;
  /** The word before it in the same run, with no space between them (see `splitLineIntoWords`). */
  glue?: TextWord;
}

/** Build a word from its characters (in text order). */
function makeWord(chars: MeasuredChar[], rotated: boolean): TextWord {
  return {
    text: chars.map((c) => c.char).join(""),
    left: Math.min(...chars.map((c) => c.rect.x)),
    right: Math.max(...chars.map((c) => c.rect.x + c.rect.width)),
    top: Math.min(...chars.map((c) => c.rect.y)),
    bottom: Math.max(...chars.map((c) => c.rect.y + c.rect.height)),
    centerY: chars.reduce((sum, c) => sum + charCenterY(c), 0) / chars.length,
    chars,
    rotated,
  };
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
    const dx = cur.rect.x + cur.rect.width / 2 - (prev.rect.x + prev.rect.width / 2);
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

/** Split a rotated span, characters in text order, into words at its whitespace. */
function splitRotatedRun(chars: MeasuredChar[]): TextWord[] {
  const words: TextWord[] = [];
  let current: MeasuredChar[] = [];
  const flush = (): void => {
    if (current.length > 0) words.push(makeWord(current, true));
    current = [];
  };
  for (const c of chars) {
    if (/\s/.test(c.char)) flush();
    else current.push(c);
  }
  flush();
  return words;
}

function charCenterY(c: MeasuredChar): number {
  return c.rect.y + c.rect.height / 2;
}

/**
 * Group measured characters into visual lines: characters whose boxes share at
 * least half of the smaller height with the line's first character. Lines come
 * back top to bottom, each ordered by `orderLine`.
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

  lines.sort((a, b) => a.top + a.bottom - (b.top + b.bottom));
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
  return [...segments.values()]
    .sort((a, b) => left(a) - left(b))
    .flat();
}

/** Thai and Lao, Myanmar, Khmer, CJK, compatibility ideographs, full-width forms. */
const NO_SPACE_SCRIPT = new RegExp(
  "[\\u0e00-\\u0eff\\u1000-\\u109f\\u1780-\\u17ff\\u3000-\\u9fff\\uf900-\\ufaff\\uff00-\\uffef]"
);
/** CJK symbols and punctuation, the katakana middle dot, full-width forms. */
const CJK_PUNCTUATION = new RegExp("[\\u3000-\\u303f\\u30fb\\uff00-\\uffef]");
/** Opening marks: 「 『 （ 【 〈 《 〔 “ ‘ ( [ . They belong to the word after them. */
const OPENING_MARK = new RegExp(
  "[\\u300c\\u300e\\uff08\\u3010\\u3008\\u300a\\u3014\\u201c\\u2018(\\[]"
);
let wordSegmenter: Intl.Segmenter | undefined;

/**
 * Split one line (left to right) into words: runs of non-space characters. A run
 * continues across two spans when there is no whitespace and no visible gap
 * between them.
 *
 * A run with a character of a script written without spaces (Chinese, Japanese,
 * Thai, Lao, Khmer, Myanmar) is cut into its dictionary words by
 * `Intl.Segmenter`: before a word segment that follows a word segment, or
 * punctuation (CJK or full-width, or any mark next to a character of such a
 * script). Punctuation stays with the word before it, as in Latin text; the edge
 * trim drops it at the end of a text. An opening mark (「 （ “ ...) is the
 * exception: it starts the word after it. A Latin run is one word as before, and so is every run when the
 * runtime has no `Intl.Segmenter`. A word cut from a run is `glue`d to the one
 * before it: the text joins them without a space.
 */
function splitLineIntoWords(line: MeasuredChar[]): TextWord[] {
  const words: TextWord[] = [];
  let current: MeasuredChar[] = [];

  const flush = (): void => {
    let from = 0;
    const add = (to: number): void => {
      const word = makeWord(current.slice(from, to), false);
      if (from) word.glue = words[words.length - 1];
      words.push(word);
      from = to;
    };
    const text = current.map((c) => c.char).join("");
    if (typeof Intl.Segmenter === "function" && NO_SPACE_SCRIPT.test(text)) {
      wordSegmenter ??= new Intl.Segmenter(undefined, { granularity: "word" });
      let seen = false;
      let open = false; // the segment before was an opening mark
      let due = false; // a word segment now starts a new word
      for (const { index, segment, isWordLike } of wordSegmenter.segment(text)) {
        if (isWordLike) {
          if (due) add(index);
          seen = due = true;
          open = false;
        } else if (OPENING_MARK.test(segment)) {
          if (seen && !open) add(index);
          due = false;
          open = true;
        } else {
          open = false;
          due =
            seen &&
            (CJK_PUNCTUATION.test(segment) ||
              NO_SPACE_SCRIPT.test(
                (text[index - 1] ?? "") + (text[index + segment.length] ?? "")
              ));
        }
      }
    }
    if (current.length > 0) add(current.length);
    current = [];
  };

  for (const c of line) {
    if (/\s/.test(c.char)) {
      flush();
      continue;
    }
    const prev = current[current.length - 1];
    if (prev && prev.node !== c.node) {
      const gap = c.rect.x - (prev.rect.x + prev.rect.width);
      const height = Math.min(prev.rect.height, c.rect.height);
      // Neither a visible gap nor a deep overlap (two unrelated spans on top of each other).
      if (
        gap > height * WORD_JOIN_GAP_RATIO ||
        gap < -height * WORD_JOIN_OVERLAP_RATIO
      ) {
        flush();
      }
    }
    current.push(c);
  }
  flush();

  return words;
}

/** True when the two boxes share some area (touching edges do not count). */
function boxesOverlap(a: Bounds, b: Bounds): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

/**
 * Drop edge spaces and edge punctuation (`: ; , . ! ?`, an ellipsis, dashes,
 * bullets). A single leading `-`, `−` (minus) or `.` stays when a letter or
 * digit follows it directly: "−1,250.00" and ".NET" are not "1,250.00" and "NET".
 */
function trimEdges(text: string): string {
  const noTail = text.replace(TRAILING_EDGE, "");
  const lead = LEADING_EDGE.exec(noTail);
  if (!lead) return noTail;

  const run = lead[0];
  const rest = noTail.slice(run.length);
  const last = run.slice(-1);
  const before = run.slice(-2, -1);
  if (
    "-−.".includes(last) &&
    before !== last &&
    /^[\p{L}\p{N}]/u.test(rest)
  ) {
    return last + rest;
  }
  return rest;
}

/**
 * Text under an area mark, snapped to whole words.
 *
 * 1. Words are runs of non-space characters on one line, joined across spans
 *    when there is no whitespace and no visible gap between them. A rotated
 *    span (vertical, diagonal) is one run in text order, split at its
 *    whitespace; its words are judged by their union box (half of its area).
 * 2. A word is taken whole when at least half of its width is inside `area`
 *    (and its vertical centre is), otherwise it is left out.
 * 3. When `area` touches characters but no word passes rule 2, the words it
 *    touches are taken on the one line it overlaps vertically the most (ties:
 *    the line closer to its vertical centre), never from a neighbouring line.
 *    That line counts only if the mark covers at least half of its height or
 *    its vertical centre lies on it, so a graze returns nothing. A small mark
 *    inside one word still returns that word.
 *    With `whole`, rule 3 is off: an area that holds no word by rule 2 gives "".
 * 4. The result reads top to bottom, left to right, with edge spaces and edge
 *    punctuation (`: ; , . ! ?`, dashes, bullets) trimmed. Brackets, quotes,
 *    currency signs and inner punctuation stay.
 *
 * Pure: takes measured characters and the area in the same coordinate space.
 */
function snapToWords(
  chars: MeasuredChar[],
  area: Bounds | Bounds[],
  whole = false
): string {
  const areas = [area].flat();
  const usable = chars.filter((c) => c.rect.width > 0 || c.rect.height > 0);

  // Rotated spans (vertical, diagonal) keep their text order as one run each;
  // everything else is grouped into visual lines.
  const byNode = new Map<unknown, MeasuredChar[]>();
  for (const c of usable) {
    const run = byNode.get(c.node);
    if (run) run.push(c);
    else byNode.set(c.node, [c]);
  }
  const rotatedRuns = [...byNode.values()].filter(isRotatedRun);
  const rotatedNodes = new Set(rotatedRuns.map((run) => (run[0] as MeasuredChar).node));
  const upright = usable.filter((c) => !rotatedNodes.has(c.node));

  const centerOf = (words: TextWord[]): number =>
    (Math.min(...words.map((w) => w.top)) + Math.max(...words.map((w) => w.bottom))) / 2;
  const lineWords = [
    ...groupIntoLines(upright).map(splitLineIntoWords),
    ...rotatedRuns.map(splitRotatedRun),
  ]
    .filter((words) => words.length > 0)
    .sort((a, b) => centerOf(a) - centerOf(b));
  const words = lineWords.flat();

  // The share of a word inside one mark: 1 is all of it.
  const shareIn = (w: TextWord, a: Bounds): number => {
    const right = a.x + a.width;
    const bottom = a.y + a.height;
    if (w.rotated) {
      // A rotated word has no line: its share is the part of its box inside.
      const insideW = Math.min(w.right, right) - Math.max(w.left, a.x);
      const insideH = Math.min(w.bottom, bottom) - Math.max(w.top, a.y);
      const boxArea = (w.right - w.left) * (w.bottom - w.top);
      return insideW > 0 && insideH > 0 && boxArea > 0
        ? (insideW * insideH) / boxArea
        : 0;
    }
    if (w.centerY < a.y || w.centerY > bottom) return 0;
    const width = w.right - w.left;
    if (width <= 0) return w.left >= a.x && w.left <= right ? 1 : 0;
    return Math.max(0, Math.min(w.right, right) - Math.max(w.left, a.x)) / width;
  };

  const taken = words.filter(
    (w) =>
      // A punctuation-only word (a dash, a bullet) says nothing and must not block rule 3.
      trimEdges(w.text) !== "" &&
      areas.reduce((sum, a) => sum + shareIn(w, a), 0) >= WORD_TAKE_RATIO - 1e-9
  );

  const chosen =
    taken.length > 0 || whole
      ? taken
      : touchedWordsOnBestLine(lineWords, areas[0] as Bounds);

  // Words cut from one run join without a space; everything else with one.
  return trimEdges(
    chosen.map((w, i) => (w.glue && w.glue === chosen[i - 1] ? "" : " ") + w.text).join("")
  );
}

/**
 * Rule 3: the words `area` touches, on the single line that overlaps `area`
 * vertically the most (ties: the line whose centre is closer to the centre of
 * `area`). Never words from a neighbouring line.
 */
function touchedWordsOnBestLine(
  lineWords: TextWord[][],
  area: Bounds
): TextWord[] {
  const areaBottom = area.y + area.height;
  const areaCenter = area.y + area.height / 2;
  let best: { words: TextWord[]; overlap: number; distance: number } | null =
    null;

  for (const words of lineWords) {
    const touched = words.filter((w) =>
      w.chars.some((c) => boxesOverlap(c.rect, area))
    );
    if (touched.length === 0) continue;

    const rects = words.flatMap((w) => w.chars.map((c) => c.rect));
    const top = Math.min(...rects.map((r) => r.y));
    const bottom = Math.max(...rects.map((r) => r.y + r.height));
    const overlap = Math.min(bottom, areaBottom) - Math.max(top, area.y);
    // A graze (a big mark around a signature below the line) is not a mark on the
    // line: it must cover half the line's height, or have its centre on the line.
    const centerOnLine = areaCenter >= top && areaCenter <= bottom;
    if (overlap < (bottom - top) * LINE_TOUCH_RATIO - 1e-9 && !centerOnLine) {
      continue;
    }
    const distance = Math.abs((top + bottom) / 2 - areaCenter);

    if (
      !best ||
      overlap > best.overlap + 1e-9 ||
      (Math.abs(overlap - best.overlap) <= 1e-9 && distance < best.distance)
    ) {
      best = { words: touched, overlap, distance };
    }
  }

  return best ? best.words : [];
}

/**
 * Text nodes that can hold a word touched by `area`: the nodes intersecting it,
 * plus, repeatedly, nodes on the same line that start where a chosen one ends
 * without a visible gap (PDF.js splits one word over several spans). Returns
 * indexes into `nodes`.
 */
function selectWordCandidates(
  nodes: { bounds: Bounds }[],
  area: Bounds
): number[] {
  const chosen = new Set<number>();
  nodes.forEach((n, i) => {
    if (boundsIntersect(area, n.bounds)) chosen.add(i);
  });

  // Nodes by vertical centre, so a chosen node only meets the nodes near its own
  // line instead of every node of the page.
  const centerY = (i: number): number => {
    const b = (nodes[i] as { bounds: Bounds }).bounds;
    return b.y + b.height / 2;
  };
  const byCenter = nodes.map((_, i) => i).sort((p, q) => centerY(p) - centerY(q));
  const maxHeight = nodes.reduce((m, n) => Math.max(m, n.bounds.height), 0);
  const firstAtOrAfter = (y: number): number => {
    let lo = 0;
    let hi = byCenter.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (centerY(byCenter[mid] as number) < y) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  const queue = [...chosen];
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    const a = nodes[next]?.bounds;
    if (!a) continue;
    // A node on the same line has its centre within half of both heights of ours.
    const reach = (a.height + maxHeight) / 2;
    const aCenter = a.y + a.height / 2;
    for (
      let k = firstAtOrAfter(aCenter - reach);
      k < byCenter.length && centerY(byCenter[k] as number) <= aCenter + reach;
      k++
    ) {
      const i = byCenter[k] as number;
      if (chosen.has(i)) continue;
      const b = (nodes[i] as { bounds: Bounds }).bounds;
      const overlap =
        Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      if (overlap < Math.min(a.height, b.height) * 0.5) continue;
      const tolerance = Math.min(a.height, b.height) * WORD_JOIN_GAP_RATIO;
      const gap = Math.max(a.x - (b.x + b.width), b.x - (a.x + a.width));
      if (gap <= tolerance) {
        chosen.add(i);
        queue.push(i);
      }
    }
  }

  return [...chosen].sort((x, y) => x - y);
}

/**
 * Measure every character of the given text nodes with the Range API, in screen
 * coordinates.
 */
function measureChars(textNodes: Text[]): MeasuredChar[] {
  const result: MeasuredChar[] = [];
  const range = document.createRange();

  for (const textNode of textNodes) {
    const text = textNode.textContent ?? "";
    for (let i = 0; i < text.length; i++) {
      try {
        range.setStart(textNode, i);
        range.setEnd(textNode, i + 1);
        const r = range.getBoundingClientRect();
        result.push({
          char: text.charAt(i),
          rect: { x: r.left, y: r.top, width: r.width, height: r.height },
          node: textNode,
        });
      } catch {
        // Range API can throw for certain edge cases, skip character
        continue;
      }
    }
  }

  return result;
}

// =============================================================================
// CONVENIENCE FUNCTIONS
// =============================================================================

/**
 * How extracted text is cut at the edge of the bounds.
 *
 * - `"char"` (default): each character whose centre is inside the bounds, exactly
 *   what a text highlight or a region needs.
 * - `"word"`: whole words, for area marks (rect, ellipse, polygon, freehand); see
 *   `snapToWords` for the rule.
 */
export type TextSnapMode = "char" | "word";

/** Options of `extractTextFromBounds`. */
export interface ExtractTextOptions {
  /** How the text is cut at the edge of the bounds. Default `"char"`. */
  snap?: TextSnapMode;
  /**
   * With `snap: "word"`: only words that pass the half-width rule; an area
   * that holds none gives "" instead of the words it touches. Default false.
   */
  whole?: boolean;
}

/**
 * The whole words under several marks that together make one area (the rects
 * of one text highlight), read in one pass: the text layer is walked once and a
 * word cut by two marks counts its share in each, so every word appears once.
 * `whole`: see `ExtractTextOptions`. Not part of the public API.
 */
export function extractWordsFromBounds(
  textLayer: HTMLElement,
  rects: Bounds[],
  scale: number,
  offset: { x: number; y: number } = { x: 0, y: 0 },
  whole = false
): string {
  const layerRect = textLayer.getBoundingClientRect();
  const nodes = getTextNodesWithDOMInfo(textLayer, scale, offset, true);
  const picked = [
    ...new Set(rects.flatMap((r) => selectWordCandidates(nodes, r))),
  ].map((i) => (nodes[i] as TextNodeWithDOMInfo).textNode);
  return snapToWords(
    measureChars(picked),
    rects.map((r) => toScreenBounds(r, layerRect, scale, offset)),
    whole
  );
}

/**
 * Extract text content from a DOM region
 *
 * Character-level precision by default (`options.snap` `"char"`); `"word"`
 * snaps the result to whole words (area marks).
 *
 * Uses hybrid approach:
 * 1. Fast element-level shortlist (any intersection)
 * 2. Character-level extraction using Range API on candidates
 *
 * @param textLayer - Text layer DOM element
 * @param bounds - Shape bounds in canvas coordinates
 * @param scale - Canvas scale factor
 * @param offset - Optional offset
 * @param options - Optional: `snap` selects character or word precision
 * @returns Concatenated text from characters inside bounds
 */
export function extractTextFromBounds(
  textLayer: HTMLElement,
  bounds: Bounds,
  scale: number,
  offset: { x: number; y: number } = { x: 0, y: 0 },
  options: ExtractTextOptions = {}
): string {
  if (options.snap === "word") {
    return extractWordsFromBounds(
      textLayer,
      [bounds],
      scale,
      offset,
      options.whole
    );
  }

  const layerRect = textLayer.getBoundingClientRect();

  // Step 1: Get all text nodes with DOM references
  const nodes = getTextNodesWithDOMInfo(textLayer, scale, offset);

  // Step 2: Fast shortlist - filter to nodes that have ANY intersection
  const candidates = nodes.filter((node) =>
    boundsIntersect(bounds, node.bounds)
  );

  if (candidates.length === 0) {
    return "";
  }

  // Step 3: Sort candidates by reading order (top-to-bottom, left-to-right)
  const ROW_TOLERANCE = 5;
  candidates.sort((a, b) => {
    const aY = a.bounds.y + a.bounds.height / 2;
    const bY = b.bounds.y + b.bounds.height / 2;

    if (Math.abs(aY - bY) < ROW_TOLERANCE) {
      return a.bounds.x - b.bounds.x;
    }
    return aY - bY;
  });

  // Step 4: Character-level extraction on candidates using Range API
  const extractedParts: string[] = [];

  for (const candidate of candidates) {
    const chars = extractCharsInBounds(
      candidate.textNode,
      bounds,
      layerRect,
      scale,
      offset
    );

    if (chars.trim()) {
      extractedParts.push(chars.trim());
    }
  }

  // Join with spaces, collapse multiple spaces
  return extractedParts.join(" ").replace(/\s+/g, " ").trim();
}

/**
 * Check if any text intersects with bounds
 *
 * Quick check without extracting all text content.
 */
export function hasTextInBounds(
  textLayer: HTMLElement,
  bounds: Bounds,
  scale: number,
  offset: { x: number; y: number } = { x: 0, y: 0 }
): boolean {
  const nodes = getTextFromSpans(textLayer, scale, offset);
  return nodes.some((node) => boundsIntersect(bounds, node.bounds));
}

// Exported for unit tests
export const __testOnly = {
  snapToWords,
  selectWordCandidates,
};
