/** The styles of the cards and the list, on the overlay's own colours (so light and dark come with them). Every class begins with `live-`. */
export const LIVE_CSS = `
.live{display:flex;flex-direction:column;gap:12px;margin:0}
.live p{margin:0}
.live-lead{font-size:14px;line-height:1.45}
.live-fine{font-size:12px;line-height:1.45;color:var(--doodl-notes-quiet)}
.live-field{display:flex;flex-direction:column;gap:4px;font-size:12px;font-weight:600;color:var(--doodl-notes-quiet)}
.live input{font:inherit;color:var(--doodl-notes-fg);background:var(--doodl-notes-bg);border:1px solid var(--doodl-notes-line);border-radius:8px;outline:0;pointer-events:auto;user-select:text}
.live-field input{height:36px;padding:0 10px;font-size:14px;font-weight:400}
.live input:focus-visible{border-color:var(--doodl-notes-accent);box-shadow:0 0 0 1px var(--doodl-notes-accent)}
.live-actions{display:flex;align-items:center;justify-content:space-between;gap:8px}
.live-actions button{height:36px;padding:0 14px}
.live-actions .quiet{margin-left:-6px;padding:0 10px}
.live-people{display:flex;flex-direction:column;gap:2px;margin:0 -6px;padding:0;list-style:none;max-height:40vh;overflow:auto}
.live-people li{display:flex;align-items:center}
.live-people .live-remove{flex:none;height:28px;padding:0 8px;font-size:12px;color:var(--doodl-notes-quiet)}
.live-people .live-remove:hover{color:var(--doodl-notes-fg)}
.live-person{display:flex;align-items:center;gap:10px;flex:1;min-width:0;min-height:36px;padding:4px 6px;border:0;border-radius:8px;background:transparent;text-align:left;cursor:default}
button.live-person{cursor:pointer}
button.live-person:hover{background:rgba(128,128,128,.14)}
.live-person .disc{width:26px;height:26px;font-size:11px}
.live-person.live-off{opacity:.55}
.live-name{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-weight:500}
.live-person input.live-name{height:28px;margin:0 0 0 -7px;padding:0 6px;border-color:transparent;background:transparent}
.live-person input.live-name:hover{border-color:var(--doodl-notes-line)}
.live-note{flex:none;font-size:12px;color:var(--doodl-notes-quiet)}
`;
