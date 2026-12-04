/**
 * Handing the notes over: the agent brief to the clipboard, and the brief and
 * the notes file as downloads. All of it happens on a person's click; nothing
 * is ever sent anywhere.
 *
 * The status of each note ("exact", "text", "lost") is computed here, when the
 * export is made, by resolving every anchor once. It is written into the
 * exported document only (see `NoteStatus`): autosave never holds it.
 */

import { resolveTargets } from "./anchor";
import { buildAgentBrief } from "./agent-brief";
import { el } from "./dom";
import { serializeNotes } from "./notes";
import type { NotesDocument } from "./notes";
import { resolvable } from "./scroll";
import { marksExtent } from "./shape-geometry";

/** The document with an export-time `status` on every note. */
export function withStatus(document: NotesDocument, doc: Document, host: HTMLElement): NotesDocument {
  const resolved = resolveTargets(
    document.notes.map((note) => resolvable(note, doc.defaultView as Window)),
    { document: doc, ignore: host, reach: document.notes.map((note) => marksExtent(note.shapes)) },
  );
  return {
    ...document,
    notes: document.notes.map((note, index) => ({ ...note, status: resolved[index]?.status ?? "lost" })),
  };
}

export function briefFor(exported: NotesDocument): string {
  return buildAgentBrief(exported);
}

export function notesFileText(exported: NotesDocument): string {
  return `${serializeNotes(exported)}\n`;
}

/** A file name stem from the page's host and path: `example.com-pricing`. */
export function fileStem(win: Window): string {
  const raw = `${win.location.hostname || "page"}${win.location.pathname}`;
  const stem = raw
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return stem || "page";
}

/** Copy text to the clipboard. Returns false when the browser refuses. */
export async function copyText(win: Window, doc: Document, root: ShadowRoot, text: string): Promise<boolean> {
  try {
    const clipboard = win.navigator.clipboard;
    if (clipboard?.writeText) {
      await clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the old way.
  }
  const field = el<HTMLTextAreaElement>(doc, "textarea", { value: text });
  field.setAttribute("aria-hidden", "true");
  field.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
  root.append(field);
  try {
    field.select();
    return doc.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
  }
}

/** Save text as a file through a temporary link. */
export function downloadText(win: Window, doc: Document, root: ShadowRoot, name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = el<HTMLAnchorElement>(doc, "a", { href: url, download: name, hidden: true });
  root.append(link);
  link.click();
  link.remove();
  win.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
