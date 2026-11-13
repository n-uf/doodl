/**
 * Text intersection utilities
 *
 * Utilities for finding text content that intersects with shape bounds.
 * Used by geometric shapes to extract text from underlying DOM text layers.
 */

import type { Bounds } from "../../../types/geometry";
import {
  buildCharTextMap,
  WORD_GAP_RATIO,
  type CharTextMap,
  type MeasuredChar,
} from "./text-layer-map";
import {
  createTextRegion,
  getTextAreaBounds,
  scaleTextAreaGeometry,
  type TextAreaGeometry,
  type TextRegion,
} from "./text-region";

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
 * @param offset - Optional offset for canvas position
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

// =============================================================================
// WORD SNAPPING
// =============================================================================

// The characters of a text layer, their reading order and the separators between
// spans come from the shared text map (text-layer-map.ts), the same one the
// finder searches: a word is a run of non-space characters of that map.

/** Share of a line's height a mark must cover to count as a mark on that line (rule 3). */
const LINE_TOUCH_RATIO = 0.5;

/** Share of a word's width that must lie inside the mark for the word to be taken. */
const WORD_TAKE_RATIO = 0.5;

/**
 * Edge characters dropped from the extracted text: spaces, `: ; , . ! ?`, an
 * ellipsis, dashes, bullets.
 */
const EDGE_CLASS =
  "[\\s:;,.!?\\-\\u2010-\\u2015\\u2212\\u2026\\u2022\\u2023\\u25E6\\u2043\\u2219\\u00B7\\u25CF\\u25CB\\u25AA\\u25A0]";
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

function charCenterY(c: MeasuredChar): number {
  return c.rect.y + c.rect.height / 2;
}

/**
 * The words of a text map, grouped by visual line (a rotated run is a line of
 * its own), lines in reading order. A word is a run of non-space units of the
 * map: whitespace, an inserted separator or a new line ends it.
 */
function wordsByLine(text: CharTextMap): TextWord[][] {
  const { map, units } = text;
  const lines: TextWord[][] = [];
  let current: MeasuredChar[] = [];
  let currentLine = -1;
  let currentRotated = false;

  const flush = (): void => {
    if (current.length > 0) {
      (lines[lines.length - 1] as TextWord[]).push(
        makeWord(current, currentRotated)
      );
    }
    current = [];
  };

  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    if (!unit || /\s/.test(unit.char)) {
      flush();
      continue;
    }
    const run = map.runs[map.runOf[i] as number] as { line?: number; rotated?: boolean };
    if (run.line !== currentLine) {
      flush();
      currentLine = run.line ?? -1;
      currentRotated = run.rotated === true;
      lines.push([]);
    }
    current.push(unit);
  }
  flush();

  return lines.filter((words) => words.length > 0);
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
 *    when there is no whitespace and no visible gap between them (the shared
 *    text map's rule, the one the finder searches with). A rotated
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
 * 4. The result reads top to bottom, left to right, with edge spaces and edge
 *    punctuation (`: ; , . ! ?`, dashes, bullets) trimmed. Brackets, quotes,
 *    currency signs and inner punctuation stay.
 *
 * With a `region` (the mark's own outline, in the same space as the characters)
 * "inside" follows the outline instead of `area`: a character is inside when
 * `region.containsChar` says so, a word is taken when at least half of its width
 * (half of its box area when rotated) is made of inside characters, and rule 3
 * touches words with `region.touchesBox`. `area` is then the region's bounding box.
 *
 * Pure: takes measured characters and the area in the same coordinate space.
 */
function snapToWords(
  chars: MeasuredChar[],
  area: Bounds,
  region?: TextRegion
): string {
  // The shared text map: spans in reading order, separators by the one rule the
  // finder searches with. Words are the runs of non-space characters of it.
  const lineWords = wordsByLine(buildCharTextMap(chars));
  const words = lineWords.flat();

  const areaRight = area.x + area.width;
  const areaBottom = area.y + area.height;

  const taken = words.filter((w) => {
    // A punctuation-only word (a dash, a bullet) says nothing and must not block rule 3.
    if (trimEdges(w.text) === "") return false;
    if (region) return coveredShare(w, region) >= WORD_TAKE_RATIO - 1e-9;
    if (w.rotated) {
      // A rotated word has no line: half of its box must be inside the mark.
      const insideW = Math.min(w.right, areaRight) - Math.max(w.left, area.x);
      const insideH = Math.min(w.bottom, areaBottom) - Math.max(w.top, area.y);
      const boxArea = (w.right - w.left) * (w.bottom - w.top);
      return (
        insideW > 0 &&
        insideH > 0 &&
        boxArea > 0 &&
        (insideW * insideH) / boxArea >= WORD_TAKE_RATIO - 1e-9
      );
    }
    if (w.centerY < area.y || w.centerY > areaBottom) return false;
    const width = w.right - w.left;
    if (width <= 0) return w.left >= area.x && w.left <= areaRight;
    const inside = Math.min(w.right, areaRight) - Math.max(w.left, area.x);
    return inside / width >= WORD_TAKE_RATIO - 1e-9;
  });

  const chosen =
    taken.length > 0 ? taken : touchedWordsOnBestLine(lineWords, area, region);

  return trimEdges(chosen.map((w) => w.text).join(" "));
}

/**
 * Share of a word that lies inside `region`: the width of its inside characters
 * over its width (box area for a rotated word, which has no line).
 */
function coveredShare(word: TextWord, region: TextRegion): number {
  const weight = (c: MeasuredChar): number =>
    word.rotated ? c.rect.width * c.rect.height : c.rect.width;
  let total = 0;
  let inside = 0;
  let insideCount = 0;
  for (const c of word.chars) {
    const isInside = region.containsChar(c.rect);
    total += weight(c);
    if (isInside) {
      inside += weight(c);
      insideCount++;
    }
  }
  return total > 0 ? inside / total : insideCount / word.chars.length;
}

/**
 * Rule 3: the words `area` touches (`region` when given: its outline, not its
 * bounding box), on the single line that overlaps `area` vertically the most
 * (ties: the line whose centre is closer to the centre of `area`). Never words
 * from a neighbouring line.
 *
 * With a `region` the overlap is how much of the touched characters' height the
 * outline covers, so a corner of a big diagonal mark that only nicks a line is a
 * graze like any other.
 */
function touchedWordsOnBestLine(
  lineWords: TextWord[][],
  area: Bounds,
  region?: TextRegion
): TextWord[] {
  const areaBottom = area.y + area.height;
  const areaCenter = area.y + area.height / 2;
  let best: { words: TextWord[]; overlap: number; distance: number } | null =
    null;

  for (const words of lineWords) {
    const touchedChars = words.flatMap((w) =>
      w.chars.filter((c) =>
        region ? region.touchesBox(c.rect) : boxesOverlap(c.rect, area)
      )
    );
    if (touchedChars.length === 0) continue;
    const touchedSet = new Set(touchedChars);
    const touched = words.filter((w) => w.chars.some((c) => touchedSet.has(c)));

    const rects = words.flatMap((w) => w.chars.map((c) => c.rect));
    const top = Math.min(...rects.map((r) => r.y));
    const bottom = Math.max(...rects.map((r) => r.y + r.height));
    const overlap = region
      ? Math.max(...touchedChars.map((c) => region.coveredHeight(c.rect)))
      : Math.min(bottom, areaBottom) - Math.max(top, area.y);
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
      // The map joins two spans closer than WORD_GAP_RATIO of the previous
      // (left) span's height; the taller of the two bounds that for either order.
      const tolerance = Math.max(a.height, b.height) * WORD_GAP_RATIO;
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
   * The mark's own outline in canvas coordinates (rotated rect, ellipse, polygon,
   * freehand stroke or lasso). With `snap: "word"` "inside" follows this outline
   * instead of the bounding box, and its own bounds replace `bounds`. Ignored by
   * `snap: "char"`.
   */
  geometry?: TextAreaGeometry;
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
  const layerRect = textLayer.getBoundingClientRect();

  // Step 1: Get all text nodes with DOM references
  const nodes = getTextNodesWithDOMInfo(
    textLayer,
    scale,
    offset,
    options.snap === "word"
  );

  if (options.snap === "word") {
    // The outline's own bounds shortlist the nodes; the outline decides inside.
    const region = options.geometry
      ? createTextRegion(
          scaleTextAreaGeometry(
            options.geometry,
            scale,
            layerRect.left - offset.x,
            layerRect.top - offset.y
          )
        )
      : undefined;
    const area = options.geometry ? getTextAreaBounds(options.geometry) : bounds;
    const picked = selectWordCandidates(nodes, area).flatMap((i) => {
      const node = nodes[i];
      return node ? [node] : [];
    });
    if (picked.length === 0) {
      return "";
    }
    return snapToWords(
      measureChars(picked.map((node) => node.textNode)),
      region?.bounds ?? toScreenBounds(area, layerRect, scale, offset),
      region
    );
  }

  // Step 2: Fast shortlist - filter to nodes that have ANY intersection
  const candidates = nodes.filter((node) =>
    boundsIntersect(bounds, node.bounds)
  );

  if (candidates.length === 0) {
    return "";
  }

  // Step 3: Measure the candidates' characters (Range API) and lay them out in
  // the shared text map: reading order, separators by the finder's rule.
  const text = buildCharTextMap(
    measureChars(candidates.map((candidate) => candidate.textNode))
  );

  // Step 4: Keep the characters whose centre is inside the bounds.
  return textInsideBounds(
    text,
    toScreenBounds(bounds, layerRect, scale, offset)
  );
}

/**
 * The characters of a text map whose centre is inside `area` (same coordinate
 * space as the characters), as one string.
 *
 * Between two kept characters of different spans a space goes where the map
 * has a separator (a visible gap, another line) or where characters between
 * them were left out; touching spans ("Smi" + "th") join without one. The
 * result has single spaces and no edge spaces.
 */
function textInsideBounds(text: CharTextMap, area: Bounds): string {
  const { map, units } = text;
  const right = area.x + area.width;
  const bottom = area.y + area.height;

  let result = "";
  let lastRun = -1;
  let pendingSpace = false;
  let skipped = false;

  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    if (!unit) {
      pendingSpace = true; // a separator of the map
      continue;
    }
    const cx = unit.rect.x + unit.rect.width / 2;
    const cy = unit.rect.y + unit.rect.height / 2;
    if (cx < area.x || cx > right || cy < area.y || cy > bottom) {
      skipped = true;
      continue;
    }
    const run = map.runOf[i] as number;
    if (lastRun >= 0 && (pendingSpace || (skipped && run !== lastRun))) {
      result += " ";
    }
    result += unit.char;
    lastRun = run;
    pendingSpace = false;
    skipped = false;
  }

  return result.replace(/\s+/g, " ").trim();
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
