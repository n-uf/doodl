/**
 * The overlay's own CSS, inside its shadow root: page styles cannot reach it
 * and it cannot reach the page. Deliberately plain and neutral: the look is a
 * later stage. Light and dark follow `prefers-color-scheme`.
 */
export const OVERLAY_CSS = `
:host {
  all: initial;
  position: absolute;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  pointer-events: none;
  z-index: 2147483000;
  color-scheme: light dark;
  --bg: #ffffff;
  --fg: #1b1b1f;
  --line: #c9c9d1;
  --accent: #e5484d;
  --accent-fg: #ffffff;
  font: 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
}
@media (prefers-color-scheme: dark) {
  :host { --bg: #26262b; --fg: #f1f1f4; --line: #4a4a53; }
}
[hidden] { display: none !important; }
* { box-sizing: border-box; }
button {
  font: inherit;
  color: var(--fg);
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 6px;
  padding: 4px 10px;
  cursor: pointer;
  pointer-events: auto;
}
button:hover { border-color: var(--fg); }
button[aria-pressed="true"] { background: var(--fg); color: var(--bg); }
button:focus-visible, textarea:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.launcher { position: fixed; right: 16px; bottom: 16px; z-index: 3; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25); }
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
  color: var(--fg);
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 8px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.25);
  pointer-events: auto;
}
.status { min-height: 1.4em; padding: 0 6px; color: var(--accent); }
.notes { position: absolute; left: 0; top: 0; pointer-events: none; }
.note { position: absolute; pointer-events: none; }
.note canvas { display: block; }
.badge {
  position: absolute;
  left: -9px;
  top: -9px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--accent);
  color: var(--accent-fg);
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
  color: var(--fg);
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 8px;
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.25);
  pointer-events: auto;
}
.comment textarea {
  font: inherit;
  color: var(--fg);
  background: var(--bg);
  border: 1px solid var(--line);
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
