/**
 * The agent brief: a pure function from a notes document to Markdown that a
 * coding agent can act on. The notes JSON is attached below the brief.
 *
 * Field names follow what coding agents already read: element, element path,
 * selector, selected text, test attributes, nearby text. Nothing here touches
 * the DOM, the clock or the network, so the output is the same every time
 * (the golden test depends on that).
 *
 * The notes come from a file, so every free-text value is untrusted: each one
 * goes through `oneLine`, `code` or `quoted` (or the comment's blockquote) so
 * it cannot start a new Markdown line, heading or list item of its own.
 */

import { cleanPageUrl, knownSelectors, serializeNotes } from "./notes";
import type { CssSelector, Note, NoteShape, NoteStatus, NotesDocument, TextQuoteSelector } from "./notes";

const STATUS_TEXT: Record<NoteStatus, string> = {
  exact: "exact (found by its selector)",
  text: "text (found again by its quoted text)",
  moved: "moved (found by its selector, but the content there has changed)",
  lost: "lost (not found on the page; the box and texts below are from when the note was made)",
};

/**
 * Every line terminator Markdown or a viewer might honour: CRLF, a lone CR, LF,
 * NEL (U+0085), and the Unicode line and paragraph separators (U+2028, U+2029,
 * written as the categories Zl and Zp).
 */
const LINE_BREAK = /\r\n|[\r\n\u0085\p{Zl}\p{Zp}]/u;

/** Build the Markdown brief for a notes document. */
export function buildAgentBrief(doc: NotesDocument): string {
  const lines: string[] = [];
  const title = doc.page.title?.trim();

  lines.push(title ? `# Review notes: ${oneLine(title)}` : "# Review notes");
  lines.push("");
  lines.push(`- Page: ${oneLine(cleanPageUrl(doc.page.url))}`);
  lines.push(`- Exported: ${oneLine(doc.page.exportedAt)}`);
  lines.push(`- Notes: ${doc.notes.length}${statusSummary(doc.notes)}`);
  for (const note of doc.unsupported ?? []) lines.push(`- ${unsupportedLine(note)}`);
  lines.push("");
  lines.push(
    "These notes were drawn on the page in the browser by a person reviewing it. Each one is a change to make. " +
      "Find the element by its selector first, then by the selected text or nearby text. " +
      "Where the status is lost or moved, the page has changed since the note was made, so check the match before editing.",
  );

  doc.notes.forEach((note, index) => {
    lines.push("");
    lines.push(...noteSection(note, index + 1, doc.notes.length));
  });

  lines.push("");
  lines.push("## Notes JSON");
  lines.push("");
  // JSON.stringify leaves NEL, U+2028 and U+2029 raw inside strings; escape them
  // (still valid JSON, same value) so no viewer sees a line break in the block.
  const json = serializeNotes(doc).replace(
    /[\u0085\p{Zl}\p{Zp}]/gu,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
  const fence = "`".repeat(Math.max(3, longestBacktickRun(json) + 1));
  lines.push(`${fence}json`);
  lines.push(json);
  lines.push(fence);
  lines.push("");
  return lines.join("\n");
}

/**
 * One short line for a note this library cannot show (an unknown kind or mode).
 * The values come from the file: quoted, cut short, and never a new line.
 */
function unsupportedLine(note: Record<string, unknown>): string {
  const cut = (value: unknown): string => quoted(Array.from(String(value)).slice(0, 40).join(""));
  const parts: string[] = [];
  if (typeof note.kind === "string" && !["drawing", "highlight"].includes(note.kind)) {
    parts.push(`of an unsupported kind (${cut(note.kind)})`);
  }
  if (typeof note.mode === "string" && !["document", "scroller", "fixed"].includes(note.mode)) {
    parts.push(`with an unsupported placement (${cut(note.mode)})`);
  }
  return `1 note ${parts.join(" ")} was kept but not shown`;
}

function noteSection(note: Note, position: number, total: number): string[] {
  const out: string[] = [];
  out.push(`## Note ${position} of ${total}: ${note.kind}`);
  out.push("");

  const comment = note.comment.trim();
  if (comment === "") {
    out.push("> (no comment)");
  } else {
    // Split on every line terminator, or a comment could start a new Markdown
    // line outside its blockquote.
    for (const line of comment.split(LINE_BREAK)) out.push(line === "" ? ">" : `> ${line}`);
  }
  out.push("");

  const element = note.target.element;
  const known = knownSelectors(note.target);
  const cssSelector = known.find((s): s is CssSelector => s.type === "CssSelector");
  const quote = known.find((s): s is TextQuoteSelector => s.type === "TextQuoteSelector");
  const selectedText = note.words?.trim() || (quote ? quote.exact : "");

  out.push(`- Status: ${note.status ? STATUS_TEXT[note.status] : "unchecked"}`);
  out.push(
    `- Viewport: ${note.viewport.width} x ${note.viewport.height} px at ${note.viewport.dpr}x, scrolled ${note.viewport.scrollY} px`,
  );
  if (element) {
    out.push(`- Element: ${describeElement(element.tag, element.role, element.name)}`);
  }
  if (cssSelector) out.push(`- Selector: ${code(cssSelector.value)}`);
  if (element?.path) out.push(`- Element path: ${code(element.path)}`);
  // A drawing over several blocks: the element above is the first of them, and this is the last.
  const { endTarget } = note;
  if (endTarget) {
    const end = knownSelectors(endTarget).find((s): s is CssSelector => s.type === "CssSelector");
    const parts = [
      ...(endTarget.element ? [describeElement(endTarget.element.tag, endTarget.element.role, endTarget.element.name)] : []),
      ...(end ? [`selector ${code(end.value)}`] : []),
    ];
    if (parts.length > 0) out.push(`- Reaches to: ${parts.join(", ")}`);
  }
  const attributes = element?.attributes ? Object.entries(element.attributes) : [];
  if (attributes.length > 0) {
    out.push(`- Test attributes: ${attributes.map(([k, v]) => code(`${k}=${JSON.stringify(v)}`)).join(", ")}`);
  }
  if (element?.classes && element.classes.length > 0) {
    out.push(`- Classes: ${element.classes.map((c) => code(c)).join(", ")}`);
  }
  if (selectedText) out.push(`- Selected text: ${quoted(selectedText)}`);
  if (element?.nearbyText) out.push(`- Nearby text: ${quoted(element.nearbyText)}`);
  out.push(`- Marked: ${describeMarks(note)}`);
  out.push(`- Placement: ${note.mode}`);
  const box = note.target.box;
  const space = note.mode === "fixed" ? "viewport px, fixed" : "document px";
  out.push(`- Box (${space}): x ${round(box.x)}, y ${round(box.y)}, ${round(box.width)} x ${round(box.height)}`);
  return out;
}

// ── Marks in plain words ────────────────────────────────────────────────

function describeMarks(note: Note): string {
  if (note.kind === "highlight") return "highlighted the selected text";
  if (note.shapes.length === 0) return "no marks";

  return [...tally(note.shapes.map((shape) => describeShape(shape, note.target.box.height)))]
    .map(([phrase, count]) => (count > 1 ? `${phrase} x${count}` : phrase))
    .join("; ");
}

/** How many times each word occurs, in order of first occurrence. */
function tally(words: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1);
  return counts;
}

const SHAPE_WORDS: Record<string, string> = {
  ellipse: "circled",
  rect: "boxed",
  polygon: "outlined with a polygon",
  "text-highlight": "highlighted",
  region: "highlighted",
};

function describeShape(shape: NoteShape, anchorHeight: number): string {
  const raw = shape as unknown as Record<string, unknown>;
  if (shape.type === "freehand") return describeFreehand(raw, anchorHeight);
  if (shape.type === "line") return raw.startHead === "arrow" || raw.endHead === "arrow" ? "pointed at with an arrow" : "marked with a line";
  if (shape.type === "text") {
    const text = typeof raw.text === "string" ? raw.text.trim() : "";
    return text ? `labelled ${quoted(text)}` : "text label";
  }
  return Object.hasOwn(SHAPE_WORDS, shape.type) ? (SHAPE_WORDS[shape.type] as string) : `marked (${code(shape.type)})`;
}

/**
 * A path drawn with the core's highlight tool (no stroke, a fill) is
 * "highlighted". A closed path is an outline. An open path that is wide and
 * flat is a line through or under the content: through the middle half of the
 * anchor it is "struck through", below that it is "underlined". Anything else
 * is a freehand line.
 */
function describeFreehand(raw: Record<string, unknown>, anchorHeight: number): string {
  const style = typeof raw.style === "object" && raw.style !== null ? (raw.style as Record<string, unknown>) : {};
  if (style.stroke === "none" && typeof style.fill === "string" && style.fill !== "none") return "highlighted";
  if (raw.closed === true) return "freehand outline";
  const points = ((Array.isArray(raw.points) ? raw.points : []) as ({ x?: unknown; y?: unknown } | null)[]).filter(
    (p) => typeof p?.x === "number" && typeof p?.y === "number",
  ) as { x: number; y: number }[];
  let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
  // A plain loop: spreading a big point array into Math.max overflows the stack.
  for (const { x, y } of points) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const width = maxX - minX;
  const relative = (maxY + minY) / 2 / anchorHeight;
  if (points.length < 2 || !(anchorHeight > 0) || width < 24 || maxY - minY > width * 0.2) return "freehand line";
  return relative >= 0.25 && relative <= 0.75 ? "struck through" : relative > 0.75 ? "underlined" : "freehand line";
}

// ── Small text helpers ──────────────────────────────────────────────────

function statusSummary(notes: Note[]): string {
  const counts = tally(notes.map((note) => note.status ?? "unchecked"));
  return counts.size === 0 ? "" : ` (${[...counts].map(([status, count]) => `${count} ${status}`).join(", ")})`;
}

function describeElement(tag: string, role?: string, name?: string): string {
  let text = code(`<${tag}>`);
  if (role) text += ` ${oneLine(role)}`;
  if (name) text += ` ${quoted(name)}`;
  return text;
}

/** Collapse every kind of line break and space into single spaces. */
function oneLine(text: string): string {
  return text.replace(/[\s\u0085]+/g, " ").trim();
}

function quoted(text: string): string {
  return `"${oneLine(text).replace(/"/g, '\\"')}"`;
}

/** An inline code span that survives backticks in the text. */
function code(text: string): string {
  const flat = oneLine(text);
  const ticks = "`".repeat(longestBacktickRun(flat) + 1);
  const pad = flat.startsWith("`") || flat.endsWith("`") ? " " : "";
  return `${ticks}${pad}${flat}${pad}${ticks}`;
}

function longestBacktickRun(text: string): number {
  let longest = 0;
  for (const run of text.match(/`+/g) ?? []) longest = Math.max(longest, run.length);
  return longest;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
