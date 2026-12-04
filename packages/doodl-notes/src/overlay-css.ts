/**
 * The overlay's own CSS, inside its shadow root: page styles cannot reach it
 * and it cannot reach the page. Deliberately plain and neutral: the look is a
 * later stage. Light and dark follow `prefers-color-scheme`.
 */
export const OVERLAY_CSS = `
:host {
  all: initial;
  /* The host is an element the page's own CSS can match (doodl-notes:not(:defined), a universal
     selector, a reset): the isolation declarations are !important, so a shadow-tree rule wins even
     against a page's !important one. */
  display: block !important;
  visibility: visible !important;
  position: absolute !important;
  inset: 0 auto auto 0 !important;
  width: 0 !important;
  height: 0 !important;
  margin: 0 !important;
  padding: 0 !important;
  border: 0 !important;
  overflow: visible !important;
  pointer-events: none !important;
  z-index: 2147483000 !important;
  opacity: 1 !important;
  transform: none !important;
  translate: none !important;
  rotate: none !important;
  scale: none !important;
  filter: none !important;
  backdrop-filter: none !important;
  clip-path: none !important;
  mask: none !important;
  mix-blend-mode: normal !important;
  contain: none !important;
  content-visibility: visible !important;
  color-scheme: light dark;
  --doodl-notes-bg: #ffffff;
  --doodl-notes-fg: #1b1b1f;
  --doodl-notes-line: #c9c9d1;
  --doodl-notes-accent: #e5484d;
  --doodl-notes-accent-fg: #ffffff;
  font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
}
@media (prefers-color-scheme: dark) {
  :host(:not([data-doodl-theme="light"])) { --doodl-notes-bg: #26262b; --doodl-notes-fg: #f1f1f4; --doodl-notes-line: #4a4a53; }
}
:host([data-doodl-theme="dark"]) { --doodl-notes-bg: #26262b; --doodl-notes-fg: #f1f1f4; --doodl-notes-line: #4a4a53; color-scheme: dark; }
:host([data-doodl-theme="light"]) { color-scheme: light; }
/* Not on paper: after the display rule above, so it wins at equal weight. */
@media print {
  :host { display: none !important; }
}
[hidden] { display: none !important; }
* { box-sizing: border-box; }
button {
  font: inherit;
  color: var(--doodl-notes-fg);
  background: var(--doodl-notes-bg);
  border: 1px solid var(--doodl-notes-line);
  border-radius: 6px;
  padding: 4px 10px;
  cursor: pointer;
  pointer-events: auto;
}
button:hover { border-color: var(--doodl-notes-fg); }
button[aria-pressed="true"] { background: var(--doodl-notes-fg); color: var(--doodl-notes-bg); }
button:focus-visible, textarea:focus-visible { outline: 2px solid var(--doodl-notes-accent); outline-offset: 2px; }
.dock { position: fixed; right: 16px; bottom: 16px; z-index: 3; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; max-width: calc(100vw - 32px); pointer-events: none; }
.dock button { box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25); }
.toast {
  position: fixed;
  right: 16px;
  bottom: 56px;
  z-index: 3;
  max-width: min(360px, calc(100vw - 32px));
  padding: 8px 12px;
  color: var(--doodl-notes-fg);
  background: var(--doodl-notes-bg);
  border: 1px solid var(--doodl-notes-line);
  border-radius: 8px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.25);
  cursor: pointer;
  pointer-events: auto;
}
.draw { position: fixed; left: 0; top: 0; z-index: 1; cursor: crosshair; touch-action: none; pointer-events: auto; }
.bar {
  position: fixed;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 3;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  max-width: calc(100vw - 24px);
  padding: 6px;
  color: var(--doodl-notes-fg);
  background: var(--doodl-notes-bg);
  border: 1px solid var(--doodl-notes-line);
  border-radius: 8px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.25);
  pointer-events: auto;
}
.status { min-height: 1.4em; padding: 0 6px; color: var(--doodl-notes-accent); }
/* The layer sets the width to the page's own scroll width, so notes never add a horizontal scrollbar.
   The height stays 0 and is never clipped: notes add no scroll height of their own, and nothing can go
   stale when the page gets shorter. */
.notes { position: absolute; left: 0; top: 0; width: 0; height: 0; overflow-x: clip; overflow-y: visible; pointer-events: none; }
.note { position: absolute; pointer-events: none; }
.note canvas { display: block; }
.badge {
  position: absolute;
  left: -9px;
  top: -9px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--doodl-notes-accent);
  color: var(--doodl-notes-accent-fg);
  font: 600 11px/18px system-ui, sans-serif;
  text-align: center;
  cursor: help;
  pointer-events: auto;
}
.comment {
  position: fixed;
  z-index: 3;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
  color: var(--doodl-notes-fg);
  background: var(--doodl-notes-bg);
  border: 1px solid var(--doodl-notes-line);
  border-radius: 8px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.25);
  pointer-events: auto;
}
.comment textarea {
  font: inherit;
  color: var(--doodl-notes-fg);
  background: var(--doodl-notes-bg);
  border: 1px solid var(--doodl-notes-line);
  border-radius: 6px;
  padding: 6px;
  resize: vertical;
  width: 100%;
}
.comment .actions { display: flex; gap: 6px; justify-content: flex-end; }
@media (prefers-reduced-motion: no-preference) {
  button { transition: border-color 120ms; }
}
`;
