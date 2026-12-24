// On its own on purpose: doodl-notes takes this file and the index, and nothing of search, binding or markup.
import type { BaseShape, Bounds, ExtractTextOptions, OrientedBox, Point, Schema, ShapeDef, TextLayerIndex } from "../contracts";

/** What text is taken from. */
export interface TextArea {
  /** The box around it. */
  readonly bounds: Bounds;
  /** Where its line and its shadow are too (default: `bounds`). Text outside is not measured letter by letter. */
  readonly reach?: Bounds;
  contains(point: Point): boolean;
  /** Set for a box that is not turned: a letter on its edge counts by the part inside. */
  readonly upright?: boolean;
}

interface Glyph {
  readonly char: string;
  readonly start: number;
  /** None: the browser shows nothing for it (a soft hyphen, a space at a line's end). */
  readonly box: Bounds | undefined;
  /** A line's end, a visible gap or text that was passed over is before it. */
  readonly apart: boolean;
}

/** Whole words of a script without spaces, with the punctuation that follows them. */
interface Word {
  readonly text: string;
  /** Follows the word before it without a space. */
  readonly glued: boolean;
  readonly boxes: readonly Bounds[];
}

const isBlank = (text: string): boolean => !/\S/.test(text);
const middle = ({ x, y, width, height }: Bounds): Point => ({ x: x + width / 2, y: y + height / 2 });
/** By how much two boxes share the vertical; negative when they are apart. */
const sharedHeight = (a: Bounds, b: Bounds): number => Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
const sharedWidth = (a: Bounds, b: Bounds): number => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
const meet = (a: Bounds, b: Bounds): boolean => sharedWidth(a, b) > 0 && sharedHeight(a, b) > 0;
const onOneLine = (a: Bounds, b: Bounds): boolean => sharedHeight(a, b) >= Math.min(a.height, b.height) / 2;

/** The characters of the nodes that the area reaches, measured; with `wholeWords` also the rest of a word that is cut into several nodes. */
const readGlyphs = (index: TextLayerIndex, { bounds, reach = bounds }: TextArea, wholeWords: boolean): Glyph[] => {
  const { text, nodes } = index;
  const starts = new Set(nodes.map(({ start }) => start));
  const glyphs: Glyph[] = [];
  let read = 0;
  let before: Bounds | undefined;
  for (const { node, start } of nodes) {
    let end = start + node.length;
    if (end <= read || !index.getRects(start, end).some((rect) => meet(rect, reach))) continue;
    let at = start;
    if (wholeWords) {
      while (at > read && !isBlank(text[at - 1]!)) at--;
      while (end < text.length && !isBlank(text[end]!)) end++;
    }
    at = Math.max(at, read);
    let apart = at > read;
    while (at < end) {
      const char = String.fromCodePoint(text.codePointAt(at)!);
      const box = index.getRects(at, at + char.length)[0];
      if (box && before && starts.has(at)) {
        // Two nodes that touch hold one word. (Fonts that replace a PDF's own overlap a little.)
        const height = Math.min(before.height, box.height);
        const gap = -sharedWidth(before, box);
        apart ||= !onOneLine(before, box) || gap > height * 0.1 || gap < height * -0.2;
      }
      glyphs.push({ char, start: at, box, apart });
      before = box ?? before;
      apart = false;
      at += char.length;
    }
    read = end;
  }
  return glyphs;
};

/** The characters whose centre is in the area, and where the first and the last are in the index's text. */
export const readChars = (index: TextLayerIndex, area: TextArea): { readonly text: string; readonly start: number; readonly end: number } => {
  let text = "";
  let start = 0;
  let end = 0;
  let gap = false;
  for (const { char, start: at, box, apart } of readGlyphs(index, area, false)) {
    const blank = isBlank(char);
    gap ||= apart;
    if (box ? !area.contains(middle(box)) : blank) gap = true;
    else if (box && (text || !blank)) {
      if (!text) start = at;
      else if (gap && !blank && !/\s$/.test(text)) text += " ";
      text += char;
      if (!blank) end = at + char.length;
      gap = false;
    }
  }
  return { text: text.trimEnd(), start, end };
};

/** Thai, Lao, Myanmar, Khmer, Chinese, Japanese, and full-width forms. */
const NO_SPACES = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3000-\u9fff\uf900-\ufaff\uff00-\uffef]/;

/** Runs of characters without a space or a gap. One of a script without spaces is cut into the words of the browser's dictionary. */
const toWords = (glyphs: readonly Glyph[]): Word[] => {
  const words: Word[] = [];
  let run: Glyph[] = [];
  const endRun = (): void => {
    const text = run.map(({ char }) => char).join("");
    const cuts = new Set<number>();
    if (NO_SPACES.test(text) && Intl.Segmenter) {
      let opened = false;
      for (const { index, segment, isWordLike } of new Intl.Segmenter(undefined, { granularity: "word" }).segment(text)) {
        const opens = /[\p{Ps}\p{Pi}]/u.test(segment);
        if ((isWordLike || opens) && !opened) cuts.add(index);
        opened = opens;
      }
    }
    let at = 0;
    let word: { text: string; glued: boolean; boxes: Bounds[] } | undefined;
    for (const { char, box } of run) {
      if (!word || cuts.has(at)) words.push((word = { text: "", glued: at > 0, boxes: [] }));
      word.text += char;
      word.boxes.push(box!);
      at += char.length;
    }
    run = [];
  };
  for (const glyph of glyphs) {
    if (glyph.apart || isBlank(glyph.char)) endRun();
    if (glyph.box && !isBlank(glyph.char)) run.push(glyph);
  }
  endRun();
  return words;
};

/** Without the spaces, stops, dashes and bullets at its ends. "−1,250" and ".NET" keep their first character. */
const trimEdges = (text: string): string =>
  text
    .replace(/[\s:;,.!?、。・，！？：；\p{Pd}−…•‣◦⁃∙·●○▪■]+$/u, "")
    .replace(/^(?:([-−.])\1+|(?![-−.][\p{L}\p{N}])[\s:;,.!?、。・，！？：；\p{Pd}−…•‣◦⁃∙·●○▪■])+/u, "");

/** The words with at least half their width in the area. None: those it touches, on the line it covers most. */
const readWords = (index: TextLayerIndex, area: TextArea): string => {
  const { bounds, contains, upright } = area;
  const words = toWords(readGlyphs(index, area, true));
  const inside = (box: Bounds): number => {
    const at = middle(box);
    if (!upright) return contains(at) ? box.width : 0;
    return contains({ x: bounds.x + bounds.width / 2, y: at.y }) ? Math.max(0, sharedWidth(box, bounds)) : 0;
  };
  let taken = words.filter(
    ({ text, boxes }) =>
      trimEdges(text) && boxes.reduce((sum, box) => sum + inside(box) - box.width / 2, 0) >= -1e-9
  );
  if (!taken.length) {
    // A small mark in a word means the word. One that only grazes a line means nothing.
    const centre = middle(bounds).y;
    const touched = words.flatMap((word) => {
      const box = word.boxes.find((one) => meet(one, bounds));
      return box && (sharedHeight(box, bounds) >= box.height / 2 - 1e-9 || Math.abs(middle(box).y - centre) <= box.height / 2) ? [{ word, box }] : [];
    });
    const [best] = [...touched].sort(
      (a, b) =>
        sharedHeight(b.box, bounds) - sharedHeight(a.box, bounds) || Math.abs(middle(a.box).y - centre) - Math.abs(middle(b.box).y - centre)
    );
    taken = touched.filter(({ box }) => onOneLine(box, best!.box)).map(({ word }) => word);
  }
  return trimEdges(taken.map((word) => (word.glued && taken.includes(words[words.indexOf(word) - 1]!) ? "" : " ") + word.text).join(""));
};

const areaOfBox = (box: Bounds | OrientedBox): TextArea => {
  const { width, height } = box;
  const { x, y } = "cx" in box ? { x: box.cx, y: box.cy } : middle(box);
  const angle = "cx" in box ? box.rotation : 0;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const across = Math.abs(width * cos) + Math.abs(height * sin);
  const down = Math.abs(width * sin) + Math.abs(height * cos);
  return {
    bounds: { x: x - across / 2, y: y - down / 2, width: across, height: down },
    upright: !angle,
    contains(point) {
      const dx = point.x - x;
      const dy = point.y - y;
      return Math.abs(dx * cos + dy * sin) <= width / 2 + 1e-9 && Math.abs(dy * cos - dx * sin) <= height / 2 + 1e-9;
    },
  };
};

const readArea = (index: TextLayerIndex, area: TextArea, { snap }: ExtractTextOptions = {}): string =>
  snap === "word" ? readWords(index, area) : readChars(index, area).text.replace(/\s+/g, " ");

/** The text under a box. */
export const extractTextInBounds: (index: TextLayerIndex, box: Bounds | OrientedBox, options?: ExtractTextOptions) => string = (
  index,
  box,
  options
) => readArea(index, areaOfBox(box), options);

/** A box that is not flat: a level or an upright line has no height or no width of its own, and would meet no text. */
const thicken = ({ x, y, width, height }: Bounds): Bounds => {
  const w = width || 1;
  const h = height || 1;
  return { x: x - (w - width) / 2, y: y - (h - height) / 2, width: w, height: h };
};

/** Whether a point is inside a line that is closed from its last point to its first. */
const isEnclosed = ({ x, y }: Point, points: readonly Point[]): boolean => {
  let enclosed = false;
  let from = points[points.length - 1]!;
  for (const to of points) {
    if (from.y > y !== to.y > y && x < ((from.x - to.x) * (y - to.y)) / (from.y - to.y) + to.x) enclosed = !enclosed;
    from = to;
  }
  return enclosed;
};

/**
 * The text under a shape, by the shape's own outline. It takes the shape's definition, or a schema that has it.
 * A shape without a fill holds the text it is drawn round, and so does a pen stroke that is left open.
 */
export const extractTextInShape: <TShape extends BaseShape>(
  index: TextLayerIndex,
  shape: TShape,
  def: Schema<TShape> | ShapeDef<TShape["type"], TShape & BaseShape<TShape["type"]>>,
  options?: ExtractTextOptions
) => string = (index, shape, def, options) => {
  const own = "getDef" in def ? def.getDef(shape.type) : (def as Pick<ShapeDef, "getOBB" | "getAABB" | "hitTest">);
  if (!own) return "";
  const { points } = shape as { points?: readonly Point[] };
  // A shape made of points that has none is nowhere: its empty box, thickened, would meet the text at the origin.
  if (points && !points.length) return "";
  const filled = { ...shape, style: { ...shape.style, fill: "#000", fillOpacity: 1 } };
  const bounds = thicken(areaOfBox(own.getOBB(shape)).bounds);
  return readArea(
    index,
    {
      bounds,
      // (its stroke is hit outside of its box too; a definition made for this call alone may have no such bounds)
      reach: own.getAABB ? thicken(own.getAABB(shape)) : bounds,
      contains: (point) => own.hitTest(filled, point, 0).hit || (!!points && isEnclosed(point, points)),
    },
    options
  );
};
