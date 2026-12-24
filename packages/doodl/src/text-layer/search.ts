import type { FindTextOptions, FindTextResult, TextLayerIndex, TextSearchMatch } from "../contracts";
import { mergeHighlightRects } from "./markup-rects";
import { isWholeWords } from "./text-words";

/** Not seen inside a word, so never part of a match: a soft hyphen, and the two joiners. */
const IGNORED = /[\u00AD\u200C\u200D]/;
/** With the zero-width space, which marks where a word can break. */
const SPACE = /[\s\u200B]/;
/** Belongs to the character before it: marks, the later parts of a Hangul syllable, and the half-width voicing marks of kana. */
const EXTENDS = /[\p{M}\u1160-\u11FF\uD7B0-\uD7FF\uFF9E\uFF9F]/u;

interface Normalized {
  readonly text: string;
  /** For each character of `text`, where what it came from begins and ends in the original. */
  readonly starts: readonly number[];
  readonly ends: readonly number[];
}

/**
 * The form in which the layer's text and the query are compared: NFKC ("ﬁ" is "fi", an accent is one
 * character), each run of spaces as one, and lower case if asked. It is made for one character and its
 * marks at a time, so a match can be led back to the original even where the length changes.
 */
const normalize = (source: string, ignoreCase: boolean): Normalized => {
  let text = "";
  const starts: number[] = [];
  const ends: number[] = [];
  const add = (from: number, to: number): void => {
    let part = source.slice(from, to).normalize("NFKC");
    // (a sigma at a word's end has a form of its own, which upper case does not tell)
    if (ignoreCase) part = part.toLowerCase().normalize("NFKC").replace(/ς/g, "σ");
    for (let char of part.split("")) {
      if (SPACE.test(char)) {
        char = " ";
        if (text.endsWith(" ")) {
          ends[ends.length - 1] = to;
          continue;
        }
      }
      text += char;
      starts.push(from);
      ends.push(to);
    }
  };
  let from = 0;
  let at = 0;
  for (const char of source) {
    const ignored = IGNORED.test(char);
    if (ignored || !EXTENDS.test(char)) {
      add(from, at);
      from = ignored ? at + char.length : at;
    }
    at += char.length;
  }
  add(from, at);
  return { text, starts, ends };
};

/**
 * Each place of the query that the host accepts, in order, overlapping ones too. The host is asked here,
 * before anything is joined or measured: a place it drops cannot widen a match and costs no box.
 */
function* findCandidates(
  { text }: TextLayerIndex,
  query: string,
  { ignoreCase = true, matchMode, accept }: FindTextOptions = {}
): Generator<readonly [start: number, end: number], void> {
  const wanted = normalize(query, ignoreCase).text.trim();
  if (!wanted) return;
  const layer = normalize(text, ignoreCase);
  let lastStart = -1;
  let lastEnd = -1;
  for (let at = layer.text.indexOf(wanted); at >= 0; at = layer.text.indexOf(wanted, at + 1)) {
    if (matchMode === "word" && !isWholeWords(layer.text, at, at + wanted.length)) continue;
    const start = layer.starts[at]!;
    const end = layer.ends[at + wanted.length - 1]!;
    // ("f" is twice in the one character "ﬀ")
    if (start === lastStart && end === lastEnd) continue;
    lastStart = start;
    lastEnd = end;
    if (!accept || accept(text, start, end)) yield [start, end];
  }
}

/** As `findTextInLayer`, and says whether `maxMatches` cut the list short. */
export const findTextInLayerDetailed: (index: TextLayerIndex, query: string, options?: FindTextOptions) => FindTextResult = (
  index,
  query,
  options = {}
) => {
  const { maxMatches = 50 } = options;
  const matches: TextSearchMatch[] = [];
  /** Measures a place that nothing after it overlaps. `false`: there is no room for it. */
  const add = (start: number, end: number): boolean => {
    const rects = mergeHighlightRects(index.getRects(start, end));
    // (text that is not shown is no match)
    if (!rects.length) return true;
    if (matches.length >= maxMatches) return false;
    matches.push({ text: index.text.slice(start, end), start, end, rects });
    return true;
  };
  let open: [start: number, end: number] | undefined;
  for (const [start, end] of findCandidates(index, query, options)) {
    if (open && start < open[1]) {
      open[1] = Math.max(open[1], end);
      continue;
    }
    if (open && !add(...open)) return { matches, truncated: true };
    open = [start, end];
  }
  return { matches, truncated: !!open && !add(...open) };
};

/** Every place of `query` in the layer's text, with its boxes. Places that overlap are one match. */
export const findTextInLayer: (index: TextLayerIndex, query: string, options?: FindTextOptions) => readonly TextSearchMatch[] = (
  index,
  query,
  options
) => findTextInLayerDetailed(index, query, options).matches;

/** Whether there is a match. It measures no box. */
export const hasTextInLayer: (
  index: TextLayerIndex,
  query: string,
  options?: Pick<FindTextOptions, "accept" | "ignoreCase" | "matchMode">
) => boolean = (index, query, options) => !findCandidates(index, query, options).next().done;
