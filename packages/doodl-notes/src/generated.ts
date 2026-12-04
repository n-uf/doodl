/**
 * Pure helpers for anchoring: spotting generated names, normalising text,
 * hashing the fingerprint and escaping CSS. No DOM here, so they run in Node.
 */

/** Collapse every run of white space (non-breaking spaces included) to one space. */
export function normalizeText(text: string): string {
  return text.replace(/[ \t\n\r\f\v\u00a0\u2000-\u200a\u202f\u205f\u3000]+/g, " ");
}

/** Normalise and trim: the form a fingerprint and a quote compare in. */
export function normalizeTrim(text: string): string {
  return normalizeText(text).trim();
}

/** How many characters of an anchor's text the fingerprint covers. */
export const FINGERPRINT_CHARS = 64;

/**
 * A short hash of the first 64 characters of the normalised text, written
 * `t:` plus six hex digits (FNV-1a, 32 bits, low 24 kept). It only has to tell
 * "same content" from "different content" on one element, not be unique.
 */
export function fingerprintOf(text: string): string {
  const head = normalizeTrim(text).slice(0, FINGERPRINT_CHARS);
  let hash = 0x811c9dc5;
  for (let i = 0; i < head.length; i++) {
    hash ^= head.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `t:${(hash & 0xffffff).toString(16).padStart(6, "0")}`;
}

const GENERATED_PREFIX = /^(radix|headlessui|react-aria|reach|downshift|ember\d|ext-gen|ui-id|yui_|auto-?id)/i;
const CSS_IN_JS_PREFIX = /^(css|sc|jss|emotion|svelte|astro|jsx|styled)[-_]?/i;

/** Letter/digit and case changes inside a token, the signature of a hash. */
function hashSignals(token: string) {
  let digitLetter = 0;
  let lowerToUpper = 0;
  for (let i = 1; i < token.length; i++) {
    const prev = token[i - 1] as string;
    const cur = token[i] as string;
    const prevDigit = prev >= "0" && prev <= "9";
    const curDigit = cur >= "0" && cur <= "9";
    if (prevDigit !== curDigit) digitLetter++;
    if (prev >= "a" && prev <= "z" && cur >= "A" && cur <= "Z") lowerToUpper++;
  }
  const hasDigit = /\d/.test(token);
  const hasLetter = /[A-Za-z]/.test(token);
  const hasUpper = /[A-Z]/.test(token);
  const hasLower = /[a-z]/.test(token);
  return { digitLetter, lowerToUpper, hasDigit, hasLetter, hasUpper, hasLower };
}

/**
 * Does this id or class name look generated (a CSS-in-JS or CSS-modules hash,
 * a framework's auto id, a UUID)? Deliberately cautious: a false "generated"
 * only costs a less pretty selector, a false "stable" breaks the note later.
 */
export function looksGenerated(name: string): boolean {
  if (!name) return true;
  // React `useId` (`:r1:`), Radix (`radix-:r4:`) and friends.
  if (name.includes(":")) return true;
  if (GENERATED_PREFIX.test(name)) return true;
  if (/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i.test(name)) return true;
  if (/^(?=.*\d)[0-9a-f]{8,}$/i.test(name)) return true;
  // Four digits in a row: `css-123456`, `item-20240101`, `:r1234`.
  if (/\d{4,}/.test(name)) return true;
  // JSS and MUI's `makeStyles-root-12`, `jss12`, `MuiButton-root-12`: a counter, not a name.
  if (/^jss[-_]?\d+/i.test(name)) return true;
  if (/^(makeStyles|withStyles)/i.test(name)) return true;
  if (/^Mui[A-Za-z]*-[A-Za-z]+-\d+$/.test(name)) return true;
  // Angular's per-component attributes leak into class names.
  if (/^(ng-tns-c|ng-c\d|_ngcontent|_nghost)/i.test(name)) return true;

  const segments = name.split(/[-_]+/).filter(Boolean);
  const last = segments[segments.length - 1] ?? name;

  // `r-1udh08x`, `c-9fz1qa`: a one-letter prefix and a hash (react-native-web and the like).
  const short = /^[rc][-_]([A-Za-z0-9]{4,12})$/.exec(name);
  if (short) {
    const s = hashSignals(short[1] as string);
    if (s.hasDigit || (s.hasUpper && s.hasLower)) return true;
  }

  // `sc-bdfBwQ`, `css-1a2b3c`, `svelte-xyz123`: a known prefix and a hash tail.
  const prefix = CSS_IN_JS_PREFIX.exec(name);
  if (prefix && segments.length >= 2) {
    const tail = name.slice(prefix[0].length);
    if (/^[A-Za-z0-9]{4,12}$/.test(tail)) {
      const s = hashSignals(tail);
      if (s.hasDigit || (s.hasUpper && s.hasLower)) return true;
    }
  }

  for (const segment of segments) {
    if (!/^[A-Za-z0-9]{5,24}$/.test(segment)) continue;
    const s = hashSignals(segment);
    // Two or more letter/digit changes (`x3F2a`, `1a2b3c`). One change is a
    // plain word with a number (`address1`, `heading2`).
    if (s.hasDigit && s.hasLetter && s.digitLetter >= 2) return true;
  }

  // A short token of letters with two or more lower-to-upper changes: the
  // CSS-modules tail `Button_root__abXkQ` and styled-components' second class
  // `kLqJgf`. (`tabBar` has one change and stays.)
  if (/^[A-Za-z]{5,8}$/.test(last) && hashSignals(last).lowerToUpper >= 2) return true;
  return false;
}

const STATE_CLASS =
  /^(is|has|js|ng|v)-|^(active|open|opened|closed|selected|disabled|hover|hovered|focus|focused|visible|hidden|show|shown|expanded|collapsed|loading|loaded|current|checked|animating|fade|in|out)$/i;

/** A class that says what the element is doing right now, not what it is. */
export function isStateClass(name: string): boolean {
  return STATE_CLASS.test(name);
}

/** A class name fit to put in a selector or a fact: not generated, not a state. */
export function isStableClass(name: string): boolean {
  return !looksGenerated(name) && !isStateClass(name);
}

/** `CSS.escape` for an identifier, without needing a window (CSSOM spec). */
export function cssEscape(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const ch = value.charAt(i);
    const code = value.charCodeAt(i);
    if (code === 0) {
      out += "\uFFFD";
    } else if (
      (code >= 0x1 && code <= 0x1f) ||
      code === 0x7f ||
      (i === 0 && code >= 0x30 && code <= 0x39) ||
      (i === 1 && code >= 0x30 && code <= 0x39 && value.charCodeAt(0) === 0x2d)
    ) {
      out += `\\${code.toString(16)} `;
    } else if (i === 0 && value.length === 1 && code === 0x2d) {
      out += `\\${ch}`;
    } else if (
      code >= 0x80 ||
      code === 0x2d ||
      code === 0x5f ||
      (code >= 0x30 && code <= 0x39) ||
      (code >= 0x41 && code <= 0x5a) ||
      (code >= 0x61 && code <= 0x7a)
    ) {
      out += ch;
    } else {
      out += `\\${ch}`;
    }
  }
  return out;
}

/** A value for a `[attr="…"]` selector. */
export function quoteAttributeValue(value: string): string {
  return `"${value.replace(/[\\"]/g, "\\$&").replace(/[\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}"`;
}

/**
 * How many compound selectors a selector has. Counts combinators outside
 * brackets, quotes and parentheses; the anchoring rule caps it at 5.
 */
export function countSelectorSteps(selector: string): number {
  let steps = 0;
  let inStep = false;
  let depthBracket = 0;
  let depthParen = 0;
  let quote = "";
  for (let i = 0; i < selector.length; i++) {
    const ch = selector.charAt(i);
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "\\") {
      inStep = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      inStep = true;
      continue;
    }
    if (ch === "[") depthBracket++;
    else if (ch === "]") depthBracket--;
    else if (ch === "(") depthParen++;
    else if (ch === ")") depthParen--;
    if (depthBracket === 0 && depthParen === 0 && (ch === " " || ch === ">" || ch === "+" || ch === "~")) {
      inStep = false;
      continue;
    }
    if (!inStep) {
      steps++;
      inStep = true;
    }
  }
  return steps;
}
