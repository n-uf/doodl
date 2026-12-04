/**
 * The agent brief: a pure function from a notes document to Markdown that a
 * coding agent can act on. The notes JSON is attached below the brief.
 *
 * Field names follow what coding agents already read: element, element path,
 * selector, selected text, test attributes, nearby text. Nothing here touches
 * the DOM, the clock or the network, so the output is the same every time
 * (the golden test depends on that).
 */

import type { DrawShape } from "@n-uf/doodl";
import { cleanPageUrl, serializeNotes } from "./notes";
import type { Note, NoteStatus, NotesDocument } from "./notes";

const STATUS_TEXT: Record<NoteStatus, string> = {
  exact: "exact (found by its selector)",
  text: "text (found again by its quoted text)",
  moved: "moved (found by its selector, but the content there has changed)",
  lost: "lost (not found on the page; the box and texts below are from when the note was made)",
};

/** Build the Markdown brief for a notes document. */
export function buildAgentBrief(doc: NotesDocument): string {
  const lines: string[] = [];
  const title = doc.page.title?.trim();

  lines.push(title ? `# Review notes: ${oneLine(title)}` : "# Review notes");
  lines.push("");
  lines.push(`- Page: ${cleanPageUrl(doc.page.url)}`);
  lines.push(`- Exported: ${doc.page.exportedAt}`);
  lines.push(`- Notes: ${doc.notes.length}${statusSummary(doc.notes)}`);
  lines.push("");
  lines.push(
    "These notes were drawn on the live page by a person reviewing it. Each one is a change to make. " +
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
  const json = serializeNotes(doc);
  const fence = "`".repeat(Math.max(3, longestBacktickRun(json) + 1));
  lines.push(`${fence}json`);
  lines.push(json);
  lines.push(fence);
  lines.push("");
  return lines.join("\n");
}

function noteSection(note: Note, position: number, total: number): string[] {
  const out: string[] = [];
  out.push(`## Note ${position} of ${total}: ${note.kind}`);
  out.push("");

  const comment = note.comment.trim();
  if (comment === "") {
    out.push("> (no comment)");
  } else {
    for (const line of comment.split(/\r?\n/)) out.push(line === "" ? ">" : `> ${line}`);
  }
  out.push("");

  const element = note.target.element;
  const cssSelector = note.target.selectors.find((s) => s.type === "CssSelector");
  const quote = note.target.selectors.find((s) => s.type === "TextQuoteSelector");
  const selectedText = note.words?.trim() || (quote?.type === "TextQuoteSelector" ? quote.exact : "");

  out.push(`- Status: ${note.status ? STATUS_TEXT[note.status] : "unchecked"}`);
  out.push(
    `- Viewport: ${note.viewport.width} x ${note.viewport.height} px at ${note.viewport.dpr}x, scrolled ${note.viewport.scrollY} px`,
  );
  if (element) {
    out.push(`- Element: ${describeElement(element.tag, element.role, element.name)}`);
  }
  if (cssSelector?.type === "CssSelector") out.push(`- Selector: ${code(cssSelector.value)}`);
  if (element?.path) out.push(`- Element path: ${code(element.path)}`);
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

  const counts = new Map<string, number>();
  for (const shape of note.shapes) {
    const phrase = describeShape(shape, note.target.box.height);
    counts.set(phrase, (counts.get(phrase) ?? 0) + 1);
  }
  return [...counts].map(([phrase, count]) => (count > 1 ? `${phrase} x${count}` : phrase)).join("; ");
}

function describeShape(shape: DrawShape, anchorHeight: number): string {
  const raw = shape as unknown as Record<string, unknown>;
  switch (shape.type) {
    case "ellipse":
      return "circled";
    case "rect":
      return "boxed";
    case "polygon":
      return "outlined with a polygon";
    case "text":
      return typeof raw.text === "string" && raw.text.trim() !== ""
        ? `labelled ${quoted(raw.text.trim())}`
        : "text label";
    case "text-highlight":
    case "region":
      return "highlighted";
    case "freehand":
      return describeFreehand(raw, anchorHeight);
    default:
      return `marked (${shape.type})`;
  }
}

/**
 * A closed path is an outline. An open path that is wide and flat is a line
 * through or under the content: through the middle half of the anchor it is
 * "struck through", below that it is "underlined". Anything else is a freehand line.
 */
function describeFreehand(raw: Record<string, unknown>, anchorHeight: number): string {
  if (raw.closed === true) return "freehand outline";
  const points = Array.isArray(raw.points) ? raw.points : [];
  const xs: number[] = [];
  const ys: number[] = [];
  for (const p of points) {
    if (typeof p !== "object" || p === null) continue;
    const { x, y } = p as { x?: unknown; y?: unknown };
    if (typeof x === "number" && typeof y === "number") {
      xs.push(x);
      ys.push(y);
    }
  }
  if (xs.length < 2 || !(anchorHeight > 0)) return "freehand line";
  const width = Math.max(...xs) - Math.min(...xs);
  const height = Math.max(...ys) - Math.min(...ys);
  if (width < 24 || height > width * 0.2) return "freehand line";
  const centre = (Math.max(...ys) + Math.min(...ys)) / 2;
  const relative = centre / anchorHeight;
  if (relative >= 0.25 && relative <= 0.75) return "struck through";
  if (relative > 0.75) return "underlined";
  return "freehand line";
}

// ── Small text helpers ──────────────────────────────────────────────────

function statusSummary(notes: Note[]): string {
  const counts = new Map<string, number>();
  for (const note of notes) counts.set(note.status ?? "unchecked", (counts.get(note.status ?? "unchecked") ?? 0) + 1);
  if (counts.size === 0) return "";
  return ` (${[...counts].map(([status, count]) => `${count} ${status}`).join(", ")})`;
}

function describeElement(tag: string, role?: string, name?: string): string {
  let text = code(`<${tag}>`);
  if (role) text += ` ${role}`;
  if (name) text += ` ${quoted(name)}`;
  return text;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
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
