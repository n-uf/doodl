// A greeting page: pick a card, draw on it, send it; or see one that was sent being drawn (src/layouts/Greeting.astro).
// The pens are this workspace's own @n-uf/doodl, so a finger draws as a mouse does. What is drawn stays in this browser
// until the link is made, and the link has all of it (link.js): there is no server.
import { createDocument, createSchema, defineTool, mountView, paintShapes } from "@n-uf/doodl";
import { createHistory } from "@n-uf/doodl/history";
import { createFreehand, eraserTool, freehandShape, freehandTool } from "@n-uf/doodl/shapes";
import { INKS, MAX_WORDS, SIZES, readLink, writeLink } from "./link.js";

/** The picture's side, in its own units. */
const SIDE = 1000;
const $ = (id) => document.getElementById(id), all = (what) => [...document.querySelectorAll(what)];
const root = document.documentElement, calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const picture = $("picture"), scene = $("scene"), hint = $("hint"), canvas = $("canvas"), said = $("said"), words = $("words");
const cards = all('input[name="card"]'), wishes = all(".wish:not(#mine)").map((row) => row.textContent);
const schema = createSchema([freehandShape]);

const look = (ink, size) => ({ stroke: INKS[ink].color, strokeWidth: SIZES[size].width, strokeLineCap: "round", strokeLineJoin: "round", fill: "none" });
const toShape = ({ ink, size, points, pressures }) => createFreehand({ points, closed: false, ...(pressures && { pressures }), style: look(ink, size) });
const toStroke = ({ points, pressures, style }) => ({ ink: INKS.findIndex(({ color }) => color === style.stroke), size: SIZES.findIndex(({ width }) => width === style.strokeWidth), points, pressures });

/** Paint a drawing on a canvas of any size. */
function paint(on, shapes) {
  const ctx = on.getContext("2d"); ctx.clearRect(0, 0, on.width, on.height);
  paintShapes(ctx, schema, shapes, { scale: on.width / SIDE });
}
/** The line under the picture: a longer wish is written smaller, and one of many wide letters smaller still. */
function fit(line, text) {
  // (Where a field cannot follow its text by itself, Safari before 26.2 for one, its height is set here.)
  const grow = () => { if (line === words && !CSS.supports("field-sizing", "content")) { line.style.height = "0"; line.style.height = `${line.scrollHeight}px`; } };
  line.dataset.size = text.length > 50 ? "long" : ""; grow();
  if (line.scrollHeight > line.clientHeight + 1) { line.dataset.size = "longer"; grow(); }
}
function put(card) {
  for (const [svg, what] of [[scene, "card"], [hint, "hint"]]) svg.firstElementChild.setAttribute("href", `#${what}-${card.value}`);
  scene.setAttribute("aria-label", card.dataset.picture);
}
/** Say it under the button, and to a screen reader, in two lines at most; `link`: the card, to be opened by the words `label`. */
function say(text, { wrong = false, link, label = "See what they will get", after = "." } = {}) {
  const line = document.createElement("span"); line.textContent = text;
  if (link) { const a = document.createElement("a"); a.href = link; a.target = "_blank"; a.rel = "noopener"; a.textContent = label; line.append(" ", a, after); }
  said.toggleAttribute("data-wrong", wrong); said.replaceChildren(line);
}

/* ---------- a card that was sent: its drawing is drawn again, stroke by stroke ---------- */
function receive({ card, words: wish, strokes, whole }) {
  const read = $("read"), again = $("again"), shapes = strokes.map(toShape);
  put(cards.find(({ value }) => value === card) ?? cards[0]); document.title = "Somebody drew you a card";
  canvas.setAttribute("aria-label", "The drawing"); read.textContent = wish; fit(read, wish); document.fonts.ready.then(() => fit(read, wish)); again.toggleAttribute("data-idle", !shapes.length || calm);
  if (!whole) say("A part of this card is missing: its link was cut. Ask for all of it.", { wrong: true });

  let shown = shapes, frame = 0;
  const draw = () => { const px = Math.round(picture.clientWidth * Math.min(devicePixelRatio || 1, 3)); if (canvas.width !== px) canvas.width = canvas.height = px; paint(canvas, shown); };
  new ResizeObserver(() => { draw(); fit(read, wish); }).observe(picture); addEventListener("resize", draw); // (a zoom, or another screen, changes the pixels and not the size)
  if (calm) return;
  /** Each stroke takes the time a hand would need; the whole drawing takes nine seconds at most. */
  const length = ({ points }) => points.reduce((sum, { x, y }, i) => sum + (i ? Math.hypot(x - points[i - 1].x, y - points[i - 1].y) : 0), 0);
  const times = shapes.map((shape) => 110 + 26 * Math.sqrt(length(shape))), total = times.reduce((a, b) => a + b, 0), pace = Math.max(1, total / 9000);
  function play(wait) {
    cancelAnimationFrame(frame); shown = []; read.dataset.wait = ""; draw(); let from;
    const next = (now) => {
      from ??= now + wait; let left = (now - from) * pace, done = 0;
      while (done < shapes.length && left >= times[done]) left -= times[done++];
      shown = shapes.slice(0, done);
      if (done < shapes.length && left > 0) { // (a hand starts and ends a line more slowly than it draws it)
        const shape = shapes[done], part = left / times[done], eased = part * part * (3 - 2 * part), at = Math.max(1, Math.ceil(eased * shape.points.length));
        shown.push({ ...shape, points: shape.points.slice(0, at), ...(shape.pressures && { pressures: shape.pressures.slice(0, at) }) });
      }
      draw();
      if (done < shapes.length) frame = requestAnimationFrame(next); else delete read.dataset.wait;
    };
    frame = requestAnimationFrame(next);
  }
  again.addEventListener("click", () => play(150)); play(900);
}

/* ---------- a card to draw on ---------- */
function make() {
  const KEY = `doodl-cards:${location.pathname}`, undo = $("undo"), clear = $("clear"), send = $("send"), finger = !matchMedia("(hover: hover) and (pointer: fine)").matches;
  /** What was drawn here before, so that a reload loses nothing: the card, the wish, and each card's drawing as in a link. */
  const stored = () => { try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; } }; // (nothing is kept, or it cannot be read)
  const kept = stored();
  // iOS zooms the page in when a field with letters under 16 px is tapped, and leaves it so. This stops that alone: there a pinch still zooms.
  if (CSS.supports("-webkit-touch-callout", "none")) document.querySelector('meta[name="viewport"]').content += ", maximum-scale=1";
  const before = (id) => (typeof kept.drawings?.[id] === "string" ? readLink(kept.drawings[id])?.strokes ?? [] : []).map(toShape);

  /** doodl's pen, and a touch without a move leaves a dot: an eye, a berry, a snowflake. (Two points: Chrome paints nothing for a line of one.) */
  const pen = defineTool({ ...freehandTool, begin(ctx, event) {
    const gesture = freehandTool.begin(ctx, event), was = ctx.doc.getPageSnapshot(ctx.pageId), { x, y } = event.point;
    return { ...gesture, up(end) { const left = gesture.up(end); if (ctx.doc.getPageSnapshot(ctx.pageId) === was) ctx.commit(createFreehand({ points: [{ x, y }, { x: x + 1, y }], closed: false, style: ctx.style }), "Dot"); return left; } };
  } });
  // Each card of the shelf is a page of one document, so each keeps its own drawing and its own undo.
  const doc = createDocument({ schema, pages: cards.map(({ value }) => ({ id: value, size: { width: SIDE, height: SIDE }, shapes: before(value) })), tools: [pen, eraserTool], tool: pen.id, history: createHistory({ mode: "per-page" }) });
  let card = cards.find(({ value }) => value === kept.card) ?? cards[0], view, chosen = false;
  /** What the visitor changed in this window and is not kept yet: `card`, `words`, and `#<card>` for a drawing. */
  const touched = new Set();
  const chosenPen = () => document.querySelector('input[name="pen"]:checked'), size = () => Number(document.querySelector('input[name="size"]:checked').value);
  const strokes = (id = card.value) => doc.getPageSnapshot(id).map(toStroke);

  function hold() { const { value } = chosenPen(); if (value === "rubber") return doc.setTool(eraserTool.id); doc.setTool(pen.id); doc.setStyle(look(Number(value), size())); }
  for (const input of all('input[name="pen"]')) input.addEventListener("change", () => { chosen = true; hold(); });
  for (const input of all('input[name="size"]')) input.addEventListener("change", hold);

  const scaled = () => picture.clientWidth / SIDE;
  function open(next) {
    card = next; card.checked = true; put(card); view?.destroy(); doc.setActivePage(card.value);
    // The pen that suits the card lies ready, until the visitor takes one.
    if (!chosen) { document.querySelector(`input[name="pen"][value="${card.dataset.pen}"]`).checked = true; }
    // (`allow`: a line may go over the card's edge, and is cut there as on paper)
    hold(); view = mountView(doc, canvas, { pageId: card.value, scale: scaled(), boundsPolicy: "allow" }); view.resize({ width: picture.clientWidth, height: picture.clientWidth }); state();
  }
  new ResizeObserver(() => { view.setTransform({ scale: scaled() }); view.resize({ width: picture.clientWidth, height: picture.clientWidth }); fit(words, words.value); }).observe(picture);
  for (const input of cards) input.addEventListener("change", () => {
    touched.add("card"); keep();
    // The card that was there fades out over the new one.
    const old = document.createElement("div"), ink = document.createElement("canvas"); old.className = "leaving"; [ink.width, ink.height] = [canvas.width, canvas.height]; if (canvas.width) ink.getContext("2d").drawImage(canvas, 0, 0);
    old.append(scene.cloneNode(true), ink); for (const one of old.querySelectorAll("[id]")) one.removeAttribute("id"); picture.append(old);
    open(input); input.closest(".pick").scrollIntoView({ block: "nearest", inline: "nearest", behavior: calm ? "auto" : "smooth" });
    old.animate({ opacity: [1, 0], scale: [1, 1.04] }, { duration: calm ? 0 : 320, easing: "ease-out" }).finished.finally(() => old.remove());
  });

  /** The state of the buttons, the hint and the shelf after every change. */
  const minis = new Map(cards.map((input) => [input.value, { canvas: input.closest(".pick").querySelector("canvas"), shown: undefined }]));
  function state() {
    const shapes = doc.getPageSnapshot(card.value); undo.disabled = !doc.canUndo(card.value); clear.disabled = !shapes.length; hint.toggleAttribute("data-off", shapes.length > 0);
    for (const [id, mini] of minis) { const now = doc.getPageSnapshot(id); if (now !== mini.shown) { mini.shown = now; paint(mini.canvas, now); } }
  }
  // (A stroke is in the document a moment before it is over, and until then nothing can be undone.)
  doc.on("change", () => { touched.add(`#${card.value}`); keep(); queueMicrotask(state); });
  // The hint goes with the first stroke, not with its end; it comes back when there was none.
  canvas.addEventListener("pointerdown", (e) => { if (e.button === 0 && e.isPrimary && chosenPen().value !== "rubber") hint.dataset.off = ""; });
  for (const end of ["pointerup", "pointercancel"]) addEventListener(end, () => setTimeout(state));

  /* What is kept: only what was changed here, so that a second window with this page keeps what is drawn there. */
  let saving = 0;
  function keep() { clearTimeout(saving); saving = setTimeout(save, 300); }
  function save() {
    if (!saving) return;
    clearTimeout(saving); saving = 0;
    const now = stored(), drawings = { ...now.drawings };
    for (const { value: id } of cards) if (touched.has(`#${id}`)) { const drawn = strokes(id); if (drawn.length) drawings[id] = writeLink({ card: id, words: "", strokes: drawn }, "").url; else delete drawings[id]; }
    try { localStorage.setItem(KEY, JSON.stringify({ card: touched.has("card") ? card.value : now.card, words: touched.has("words") ? words.value : now.words, drawings })); touched.clear(); } catch { /* the card is still here, as long as the page is */ }
  }
  addEventListener("pagehide", save);

  undo.addEventListener("click", () => doc.undo(card.value));
  clear.addEventListener("click", () => doc.transact("Start over", (tx) => { for (const { id } of doc.getPageSnapshot(card.value)) tx.remove(id); }, { origin: "user" }));
  addEventListener("keydown", (e) => { if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "z" && document.activeElement !== words) { e.preventDefault(); if (e.shiftKey) doc.redo(card.value); else doc.undo(card.value); } });

  /* The wish: picked from the list or written on the line, two lines at most. What the visitor wrote stays in the list, as its last one. */
  const list = $("wishes"), opener = $("pick"), mine = $("mine"), rows = [...list.children];
  const isOpen = () => !list.inert;
  function unfold(open) { list.inert = !open; opener.setAttribute("aria-expanded", String(open)); if (open) (rows.find((row) => row.hasAttribute("aria-current")) ?? rows[0]).focus({ preventScroll: true }); }
  function wrote() {
    if (words.value.trim() && !wishes.includes(words.value)) mine.textContent = words.value;
    mine.hidden = !mine.textContent; for (const row of rows) { if (row.textContent === words.value) row.setAttribute("aria-current", "true"); else row.removeAttribute("aria-current"); }
    fit(words, words.value);
  }
  const changed = () => { touched.add("words"); keep(); wrote(); };
  if (typeof kept.words === "string") words.value = kept.words.slice(0, MAX_WORDS);
  words.addEventListener("input", () => { const [a, ...rest] = words.value.split("\n"); if (rest.length > 1) words.value = `${a}\n${rest.join(" ")}`; changed(); });
  words.addEventListener("focus", () => unfold(false));
  opener.addEventListener("click", () => unfold(!isOpen()));
  $("write").addEventListener("click", () => { unfold(false); words.focus(); words.select(); });
  for (const row of rows) row.addEventListener("click", () => {
    words.value = row.textContent; changed(); unfold(false); opener.focus({ preventScroll: true });
    words.animate({ opacity: [0, 1], translate: ["0 8px", "0 0"] }, { duration: calm ? 0 : 280, easing: "ease-out" });
  });
  // A press beside the list, the focus that goes elsewhere, or Escape folds it; the arrow keys go through it.
  // (On the picture that press only folds the list, and draws nothing.)
  const isBeside = (e) => isOpen() && !list.contains(e.target) && !opener.contains(e.target);
  addEventListener("pointerdown", (e) => { if (!isBeside(e)) return; unfold(false); if (e.target === canvas) e.stopPropagation(); }, true);
  addEventListener("focusin", (e) => { if (isBeside(e)) unfold(false); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && isOpen()) { unfold(false); opener.focus({ preventScroll: true }); } });
  list.addEventListener("keydown", (e) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!by) return;
    const seen = rows.filter((row) => !row.hidden); e.preventDefault(); seen[(seen.indexOf(document.activeElement) + by + seen.length) % seen.length].focus();
  });

  let soon, isSharing = false;
  send.addEventListener("click", async () => {
    if (isSharing) return;
    const { url, fits } = writeLink({ card: card.value, words: words.value.trim(), strokes: strokes() }, location.origin + location.pathname);
    if (fits === "no") return say("Too much ink for one link. Rub some of it out and try again.", { wrong: true });
    if (finger && navigator.share) {
      isSharing = true;
      try { await navigator.share({ title: document.title, url }); if (fits === "long") say("It is a long link, and some chat apps cut it.", { link: url }); return; } catch (error) { if (error?.name === "AbortError") return; } finally { isSharing = false; }
    }
    try { await navigator.clipboard.writeText(url); } catch { return say("The link was not copied.", { wrong: true, link: url, label: "Open the card", after: " and copy its address." }); }
    send.dataset.done = ""; clearTimeout(soon); soon = setTimeout(() => delete send.dataset.done, 2200); if (!calm) cheer(send);
    say(fits === "well" ? "The link is copied. Paste it to somebody." : "Copied. It is a long link, and some chat apps cut it.", { link: url });
  });

  open(card); wrote(); document.fonts.ready.then(() => fit(words, words.value));
  if (card !== cards[0]) card.closest(".pick").scrollIntoView({ block: "nearest", inline: "center" });
}

/** Bits of paper fly up from the button when the card is ready to go. */
function cheer(from) {
  const box = from.getBoundingClientRect();
  for (let i = 0; i < 26; i++) {
    const bit = document.createElement("i"), across = (i / 25 - 0.5) * 2; bit.className = "bit"; bit.style.cssText = `left:${box.x + box.width * (0.5 + across * 0.42)}px;top:${box.y + 8}px;background:${INKS[i % 6].color};border-radius:${i % 3 ? 2 : 6}px`; document.body.append(bit);
    const x = across * 120 + 40 * Math.sin(i * 5.3), up = 110 + 70 * Math.abs(Math.sin(i * 2.7)), turn = 400 * Math.sin(i * 3.1);
    bit.animate([{ transform: "scale(.3)", opacity: 1 }, { transform: `translate(${x * 0.7}px, ${-up}px) rotate(${turn * 0.5}deg)`, opacity: 1, offset: 0.42, easing: "ease-in" }, { transform: `translate(${x}px, ${120 - up * 0.2}px) rotate(${turn}deg)`, opacity: 0 }], { duration: 1100 + (i % 5) * 130, easing: "cubic-bezier(.2,.8,.4,1)" }).finished.finally(() => bit.remove());
  }
}

/* ---------- which of the two ---------- */
const came = readLink(location.hash);
if (root.classList.contains("old")) {
  // A link of the pages' first day (24 December 2026), made by doodl-notes itself: it shows its notes on `#sheet`.
  put(cards.find(({ value }) => value === "snow" || value === "violet") ?? cards[0]); $("again").dataset.idle = ""; $("read").textContent = wishes[0].slice(0, wishes[0].indexOf("!") + 1);
  const tool = document.createElement("script"); tool.src = "/doodl-notes.js"; tool.dataset.theme = "light"; document.body.append(tool);
} else if (came) receive(came);
else { root.classList.remove("got"); root.classList.add("make"); make(); }
// Another card's link, opened over this one.
addEventListener("hashchange", () => location.reload());
