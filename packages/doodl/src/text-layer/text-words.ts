/** Letters, digits and `_`; also marks, so an edge is never inside an accented letter. */
const WORD = /[\p{L}\p{N}\p{M}_]/u;
/** Scripts written without spaces: each character can begin or end a word. (U+30FC lengthens a vowel of katakana.) */
const NO_SPACES =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\u30FC]/u;

/** The whole character that ends at `at`; `""` at the start of the text. */
const before = (text: string, at: number): string => /[^]?$/u.exec(text.slice(Math.max(0, at - 2), at))![0];
/** The whole character at `at`; `""` at the end of the text. */
const after = (text: string, at: number): string => (at < text.length ? String.fromCodePoint(text.codePointAt(at)!) : "");

/** Whether a word can end at a character with `next` beyond it. The character is judged by its neighbour, so "$10" in "US$10" does not begin one. */
const endsWord = (own: string, next: string): boolean => !WORD.test(next) || NO_SPACES.test(next) || NO_SPACES.test(own);

/** Whether `text` from `start` to `end` begins and ends where words do. */
export const isWholeWords = (text: string, start: number, end: number): boolean =>
  endsWord(after(text, start), before(text, start)) && endsWord(before(text, end), after(text, end));

/** `start` and `end`, moved out to the edges of the words they cut. */
export const growToWords = (text: string, start: number, end: number): { readonly start: number; readonly end: number } => {
  for (let own = after(text, start); WORD.test(own) && !endsWord(own, before(text, start)); own = after(text, start)) start -= before(text, start).length;
  for (let own = before(text, end); WORD.test(own) && !endsWord(own, after(text, end)); own = before(text, end)) end += after(text, end).length;
  return { start, end };
};
