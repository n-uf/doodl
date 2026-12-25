// A greeting page: pick a card, draw on it, sign it, send it; or see one that was sent (src/layouts/Greeting.astro).
// The pens, the stickers and the texts are this workspace's own @n-uf/doodl (shapes.js), so a finger works as a mouse
// does. What is made stays in this browser until the link is, and the link has all of it (link.js): there is no server.
import { createDocument, defineTool, mountView, selectTool } from "@n-uf/doodl";
import { createHistory } from "@n-uf/doodl/history";
import { createFreehand, eraserTool, freehandTool } from "@n-uf/doodl/shapes";
import { INKS, MAX_WORDS, PAPERS, readLink, writeLink } from "./link.js";
import { SIDE, SIGN, createSticker, lettersFor, look, measure, paint, schema, signLook, toShapes, toSign, toThing, write } from "./shapes.js";
import { $, calm, cheer, fall, fit, ink, put, root, show, sign, tint } from "./show.js";

const all = (what) => [...document.querySelectorAll(what)];
const picture = $("picture"), hint = $("hint"), canvas = $("canvas"), said = $("said"), words = $("words");
const cards = all('input[name="card"]'), wishes = all(".wish:not(#mine)").map((row) => row.textContent);

/** Say it under the card, and to a screen reader, in two lines at most; `link`: the card, to be opened by the words `label`. */
function say(text, { wrong = false, link, label = "See what they will get", after = "." } = {}) {
  const line = document.createElement("span"); line.textContent = text;
  if (link) { const a = document.createElement("a"); a.href = link; a.target = "_blank"; a.rel = "noopener"; a.textContent = label; line.append(" ", a, after); }
  said.toggleAttribute("data-wrong", wrong); said.replaceChildren(line);
}

/* ---------- a card that was sent ---------- */
async function receive(card) {
  document.title = card.name ? `A card from ${card.name}` : "A card for you";
  if (!card.whole) say("A part of this card is missing: its link was cut. Ask for all of it.", { wrong: true });
  await lettersFor(card.things);
  const shown = show(card, cards.find(({ value }) => value === card.card) ?? cards[0], fall);
  $("again").addEventListener("click", () => shown.play(150)); shown.play(900);
}

/* ---------- a card to make ---------- */
async function make() {
  const KEY = `doodl-cards:${location.pathname}`, SIGNATURE = "doodl-cards:signature", undo = $("undo"), clear = $("clear"), finger = !matchMedia("(hover: hover) and (pointer: fine)").matches;
  /** What was made here before, so that a reload loses nothing: the card, the wish, and each card's picture as in a link. The signature is one for both pages. */
  const stored = (key = KEY) => { try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; } }; // (nothing is kept, or it cannot be read)
  const kept = stored(), keptLink = (link) => (typeof link === "string" ? readLink(link) : undefined);
  const before = new Map(cards.map(({ value }) => [value, keptLink(kept.pictures?.[value])]));
  let signature = { name: "", sign: [], ...((link) => link && { name: link.name, sign: link.sign })(keptLink(stored(SIGNATURE).link)) };
  if (typeof kept.words === "string") words.value = kept.words.slice(0, MAX_WORDS);
  // iOS zooms the page in when a field with letters under 16 px is tapped, and leaves it so. This stops that alone: there a pinch still zooms.
  if (CSS.supports("-webkit-touch-callout", "none")) document.querySelector('meta[name="viewport"]').content += ", maximum-scale=1";
  // (Until the letters are there nothing on the desk would answer, so nothing can be pressed.)
  const desk = document.querySelector("main"); desk.inert = true; await lettersFor([...before.values()].flatMap((link) => link?.things ?? [])); desk.inert = false;

  /** What the visitor changed in this window and is not kept yet: `card`, `words`, `signature`, and `#<card>` for a picture. */
  const touched = new Set();
  const isThing = ({ type }) => type !== "freehand";
  /**
   * doodl's pen, with two things more. A touch without a move is a dot: an eye, a berry, a snowflake (two points: Chrome
   * paints nothing for a line of one). And on a sticker or a text it takes that in hand, to be moved, resized and turned:
   * `adjustsSelection` is doodl's own word for a tool that leaves the selection to the select tool. What the pen draws is
   * put into the document here and not by `ctx.commit`, which would select it.
   */
  const penOf = (id, hasThings) => defineTool({ ...freehandTool, id, adjustsSelection: hasThings, begin(ctx, event) {
    const { doc, pageId } = ctx, { x, y } = event.point, had = doc.getSelection().ids.length > 0; if (had) doc.clearSelection();
    const add = (shape, label) => doc.transact(label, (tx) => tx.add(pageId, shape), { origin: "user" }) !== null;
    const gesture = freehandTool.begin(Object.create(ctx, { commit: { value: add } }), event), was = doc.getPageSnapshot(pageId);
    return { ...gesture, up(end) {
      const left = gesture.up(end); if (doc.getPageSnapshot(pageId) !== was) return left;
      const thing = hasThings && [...was].reverse().find((shape) => isThing(shape) && schema.hitTest(shape, event.point, { tolerance: 6 / ctx.scale, measure }).hit);
      if (thing) doc.select([thing.id]); else if (!had) add(createFreehand({ points: [{ x, y }, { x: x + 1, y }], closed: false, style: ctx.style }), "Dot");
      return left;
    } };
  } });
  const pen = penOf("pen", true);

  // Each card of the shelf is a page of one document, so each keeps its own picture and its own undo.
  const doc = createDocument({ schema, pages: cards.map(({ value }) => ({ id: value, size: { width: SIDE, height: SIDE }, shapes: toShapes(before.get(value)?.things ?? []) })), tools: [pen, eraserTool, selectTool()], tool: pen.id, history: createHistory({ mode: "per-page" }) });
  const papers = new Map(cards.map(({ value }) => [value, before.get(value)?.paper ?? 0]));
  let card = cards.find(({ value }) => value === kept.card) ?? cards[0], view, chosen = false;
  const chosenPen = () => document.querySelector('input[name="pen"]:checked').value, size = () => Number(document.querySelector('input[name="size"]:checked').value);
  const things = (id = card.value) => doc.getPageSnapshot(id).map(toThing);
  const inHand = () => { const [id] = doc.getSelection().ids; return id === undefined ? undefined : doc.getShape(id); };
  const current = () => ({ card: card.value, paper: papers.get(card.value), words: words.value.trim(), ...signature, things: things() });

  function hold() { const value = chosenPen(); if (value === "rubber") { doc.clearSelection(); return doc.setTool(eraserTool.id); } doc.setTool(pen.id); doc.setStyle(look(Number(value), size())); }
  for (const input of all('input[name="pen"]')) input.addEventListener("change", () => {
    chosen = true; hold(); const shape = inHand(); // (a text that is in hand gets the colour)
    if (shape?.type === "text" && input.value !== "rubber") doc.transact("Colour", (tx) => tx.update(shape.id, { style: { ...shape.style, fill: INKS[Number(input.value)].color } }), { origin: "user" });
  });
  for (const input of all('input[name="size"]')) input.addEventListener("change", hold);

  /** The pen that suits the card and its paper. It lies ready until the visitor takes one. */
  const suited = () => (PAPERS[papers.get(card.value)]?.isLight ? String(INKS.findIndex((one) => one.name === "Coal")) : card.dataset.pen);
  function lieReady() { document.querySelector(`input[name="pen"][value="${suited()}"]`).checked = true; }
  /** The drawing as it is on the screen at this moment, on a canvas of its own. */
  const inkNow = () => { const copy = document.createElement("canvas"); [copy.width, copy.height] = [canvas.width, canvas.height]; if (canvas.width) copy.getContext("2d").drawImage(canvas, 0, 0); return copy; };
  const scaled = () => picture.clientWidth / SIDE, measured = () => ({ width: picture.clientWidth, height: picture.clientWidth });
  function open(next) {
    doc.clearSelection(); card = next; card.checked = true; put(card, papers.get(card.value)); view?.destroy(); doc.setActivePage(card.value);
    $("card").toggleAttribute("data-plain", card.hasAttribute("data-plain")); $("papers").querySelector(`[value="${papers.get(card.value) || card.dataset.plain || 1}"]`).checked = true;
    if (!chosen) lieReady();
    // (`allow`: a line may go over the card's edge, and is cut there as on paper)
    hold(); view = mountView(doc, canvas, { pageId: card.value, scale: scaled(), boundsPolicy: "allow", onEditText: (target) => "shapeId" in target && retype(target.shapeId) }); view.resize(measured()); state();
  }
  new ResizeObserver(() => { if (root.classList.contains("got")) return; view.setTransform({ scale: scaled() }); view.resize(measured()); fit(words, words.value); signed(); }).observe(picture);
  for (const input of cards) input.addEventListener("change", () => {
    touched.add("card"); keep();
    // The card that was there fades out over the new one.
    const old = document.createElement("div"); old.className = "leaving"; old.append($("scene").cloneNode(true), inkNow()); for (const one of old.querySelectorAll("[id]")) one.removeAttribute("id"); picture.append(old);
    open(input); input.closest(".pick").scrollIntoView({ block: "nearest", inline: "nearest", behavior: calm ? "auto" : "smooth" });
    old.animate({ opacity: [1, 0], scale: [1, 1.04] }, { duration: calm ? 0 : 320, easing: "ease-out" }).finished.finally(() => old.remove());
  });

  /** The state of the buttons, the hint and the shelf after every change. */
  const minis = new Map(cards.map((input) => [input.value, { canvas: input.closest(".pick").querySelector("canvas"), svg: input.closest(".pick").querySelector("svg"), shown: undefined }]));
  function state() {
    const shapes = doc.getPageSnapshot(card.value); undo.disabled = !doc.canUndo(card.value); clear.disabled = !shapes.length; hint.toggleAttribute("data-off", shapes.length > 0);
    for (const [id, mini] of minis) { const now = doc.getPageSnapshot(id); if (now !== mini.shown) { mini.shown = now; paint(mini.canvas, now); } tint(mini.svg, papers.get(id)); }
  }
  // (A stroke is in the document a moment before it is over, and until then nothing can be undone.)
  doc.on("change", ({ pageIds }) => { for (const id of pageIds) touched.add(`#${id}`); keep(); queueMicrotask(state); });
  // The hint goes with the first stroke, not with its end; it comes back when there was none.
  canvas.addEventListener("pointerdown", (e) => { if (e.button === 0 && e.isPrimary && chosenPen() !== "rubber") hint.dataset.off = ""; });
  for (const end of ["pointerup", "pointercancel"]) addEventListener(end, () => setTimeout(state));

  /* What is kept: only what was changed here, so that a second window with this page keeps what is made there. */
  let saving = 0;
  function keep() { clearTimeout(saving); saving = setTimeout(save, 300); }
  function save() {
    if (!saving) return;
    clearTimeout(saving); saving = 0;
    const now = stored(), pictures = { ...now.pictures };
    for (const { value: id } of cards) if (touched.has(`#${id}`)) { const made = things(id), paper = papers.get(id); if (made.length || paper) pictures[id] = writeLink({ card: id, paper, things: made }, "").url; else delete pictures[id]; }
    try { if (touched.has("signature")) localStorage.setItem(SIGNATURE, JSON.stringify({ link: writeLink({ card: "signature", ...signature }, "").url })); localStorage.setItem(KEY, JSON.stringify({ card: touched.has("card") ? card.value : now.card, words: touched.has("words") ? words.value : now.words, pictures })); touched.clear(); } catch { /* the card is still here, as long as the page is */ }
  }
  addEventListener("pagehide", save);

  const isTyping = () => /^(input|textarea)$/.test(document.activeElement?.localName ?? "") && !["radio", "checkbox"].includes(document.activeElement.type);
  undo.addEventListener("click", () => doc.undo(card.value));
  clear.addEventListener("click", () => {
    doc.clearSelection(); view.renderNow(); const gone = inkNow(); gone.className = "leaving"; picture.append(gone); // (what was on the card is crumpled up, and thrown away)
    doc.transact("Start over", (tx) => { for (const { id } of doc.getPageSnapshot(card.value)) tx.remove(id); }, { origin: "user" });
    gone.animate([{ opacity: 1 }, { scale: "0.5 0.62", rotate: "-14deg", opacity: 1, offset: 0.45 }, { scale: 0.12, rotate: "70deg", opacity: 0 }], { duration: calm ? 0 : 420, easing: "cubic-bezier(.5,0,.7,.4)" }).finished.finally(() => gone.remove());
  });
  addEventListener("keydown", (e) => {
    if (isTyping() || opened || root.classList.contains("got")) return; // (under an open sheet nothing changes)
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) doc.redo(card.value); else doc.undo(card.value); }
    if (e.key === "Delete" || e.key === "Backspace") { if (doc.deleteSelection()) e.preventDefault(); }
  });

  /* The paper of the plain card. (It is not a step of undo: another press is as short.) */
  for (const input of $("papers").querySelectorAll("input")) input.addEventListener("change", () => { papers.set(card.value, Number(input.value)); touched.add(`#${card.value}`); keep(); put(card, Number(input.value)); if (!chosen) { lieReady(); hold(); } state(); });

  /* ---------- the sheets: the wishes, the stickers, a text, the signature. One is open at a time, over the card. ---------- */
  const openers = all("[aria-controls]"), sheetOf = (opener) => $(opener.getAttribute("aria-controls"));
  let opened;
  function fold(back = false) { if (!opened) return; const opener = opened; opened = undefined; sheetOf(opener).inert = true; opener.setAttribute("aria-expanded", "false"); if (back) opener.focus({ preventScroll: true }); }
  function unfold(opener) {
    if (opened === opener) return fold(); fold(); opened = opener; const sheet = sheetOf(opener); sheet.inert = false; opener.setAttribute("aria-expanded", "true");
    if (sheet.id === "typing") ready(); if (sheet.id === "signing") signing();
    // (Not the name on a phone: its keyboard would cover the field that is there to be signed.)
    (finger && sheet.id === "signing" ? sheet : (sheet.querySelector("[aria-current], [data-first]") ?? sheet.querySelector("button"))).focus({ preventScroll: true });
  }
  for (const opener of openers) opener.addEventListener("click", () => unfold(opener));
  // A press beside a sheet, the focus that goes elsewhere, or Escape folds it. (On the picture that press does no more.)
  const isBeside = (e) => opened && !sheetOf(opened).contains(e.target) && !openers.some((opener) => opener.contains(e.target));
  addEventListener("pointerdown", (e) => { if (!isBeside(e)) return; fold(); if (e.target === canvas) e.stopPropagation(); }, true);
  addEventListener("focusin", (e) => { if (isBeside(e)) fold(); });
  addEventListener("keydown", (e) => { if (e.key === "Escape") { if (opened) fold(true); else doc.clearSelection(); } });
  for (const sheet of [$("wishes"), $("stickers")]) sheet.addEventListener("keydown", (e) => {
    const across = sheet.id === "stickers" ? 5 : 1, by = { ArrowDown: across, ArrowUp: -across, ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!by) return;
    const seen = [...sheet.querySelectorAll("button:not([hidden])")]; e.preventDefault(); seen[(seen.indexOf(document.activeElement) + by + seen.length) % seen.length].focus();
  });

  /* The wish: picked from the list or written on the line, two lines at most. What the visitor wrote stays in the list, as its last one. */
  const mine = $("mine"), rows = all(".wish");
  function wrote() {
    if (words.value.trim() && !wishes.includes(words.value)) mine.textContent = words.value;
    mine.hidden = !mine.textContent; for (const row of rows) { if (row.textContent === words.value) row.setAttribute("aria-current", "true"); else row.removeAttribute("aria-current"); }
    fit(words, words.value);
  }
  const changed = () => { touched.add("words"); keep(); wrote(); };
  words.addEventListener("input", () => { const [a, ...rest] = words.value.split("\n"); if (rest.length > 1) words.value = `${a}\n${rest.join(" ")}`; changed(); });
  $("write").addEventListener("click", () => { fold(); words.focus(); words.select(); });
  for (const row of rows) row.addEventListener("click", () => {
    words.value = row.textContent; changed(); fold(true);
    words.animate({ opacity: [0, 1], translate: ["0 8px", "0 0"] }, { duration: calm ? 0 : 280, easing: "ease-out" });
  });

  /* A sticker or a text comes to the middle of the card and is in hand: it can be moved, resized and turned at once. */
  let count = 0;
  const place = () => { count++; return { x: 500 + 130 * Math.sin(count * 2.4), y: 400 + 110 * Math.cos(count * 2.4) }; };
  function lay(shape, label) { if (chosenPen() === "rubber") { lieReady(); hold(); } doc.transact(label, (tx) => { tx.add(card.value, shape); tx.select([shape.id]); }, { origin: "user" }); }
  for (const button of all("#stickers button")) button.addEventListener("click", () => { const art = Number(button.value); lay(createSticker(art, { ...place(), turn: ((count * 7) % 5) * 5 - 10 }), "Sticker"); fold(true); });

  const type = $("type"); let editing;
  function ready() { const shape = editing && doc.getShape(editing); type.value = shape?.text ?? ""; $("typing").querySelector("button").textContent = shape ? "Change it" : "Put it on the card"; }
  function retype(id) { editing = id; unfold($("text")); }
  $("text").addEventListener("click", () => { if (opened !== $("text")) editing = undefined; }, true);
  $("typing").addEventListener("submit", async (e) => {
    e.preventDefault(); const text = type.value.trim(), shape = editing && doc.getShape(editing), id = editing; editing = undefined; fold(true); if (!text && !shape) return;
    await lettersFor([{ text }]);
    if (shape) return void doc.transact("Text", (tx) => (text ? tx.update(id, { text }) : tx.remove(id)), { origin: "user" });
    const colour = Number(chosenPen() === "rubber" ? suited() : chosenPen()), size = text.length > 22 ? 64 : 92, wrap = text.length > 14 ? 760 : 0;
    const one = write({ text, ink: colour, x: 0, y: 0, size, wrap }), { width, height } = schema.getDef("text").getOBB(one, measure), { x, y } = place(); lay({ ...one, x: x - width / 2 + (500 - x) * 0.7, y: y - height / 2 }, "Text");
  });

  /* The signature: drawn in its field, or typed. The last of the two counts. */
  const name = $("name"), pad = $("pad"); let signDoc, signView;
  function signed() { sign(signature); $("sig").toggleAttribute("data-empty", !signature.name && !signature.sign.length); ink($("sigInk"), signature.sign.map(toSign), SIGN.width); }
  const signs = (next) => { signature = next; touched.add("signature"); keep(); signed(); $("signing").toggleAttribute("data-typed", !!next.name); $("typed").textContent = next.name; };
  function signing() {
    name.value = signature.name; $("typed").textContent = signature.name; $("signing").toggleAttribute("data-typed", !!signature.name);
    if (!signDoc) {
      const quill = penOf("quill", false); signDoc = createDocument({ schema, pages: [{ id: "sign", size: SIGN, shapes: signature.sign.map(toSign) }], tools: [quill], tool: quill.id, style: signLook, history: createHistory() });
      signView = mountView(signDoc, pad, { pageId: "sign", boundsPolicy: "allow" });
      const field = pad.parentElement, sized = () => { signView.setTransform({ scale: field.clientWidth / SIGN.width }); signView.resize({ width: field.clientWidth, height: field.clientHeight }); }; sized(); new ResizeObserver(sized).observe(field);
      signDoc.on("change", ({ origin }) => { if (origin === "host") return; name.value = ""; signs({ name: "", sign: signDoc.getPageSnapshot("sign").map(toThing) }); });
    }
  }
  const wipe = (origin) => signDoc.transact("Clear", (tx) => { for (const { id } of signDoc.getPageSnapshot("sign")) tx.remove(id); }, { origin });
  name.addEventListener("input", () => { wipe("host"); signs({ name: name.value.trim(), sign: [] }); });
  $("unsign").addEventListener("click", () => { wipe("host"); name.value = ""; signs({ name: "", sign: [] }); });
  $("signing").addEventListener("submit", (e) => { e.preventDefault(); fold(true); });

  /* ---------- the preview: the desk goes away, and the card is what they will see ---------- */
  let shown;
  const swap = (change) => { if (calm || !document.startViewTransition) return change(); document.startViewTransition(change); };
  // (The browser takes a picture of the page first, and changes it a moment later: by then a second press may have done so.)
  $("preview").addEventListener("click", () => {
    fold(); doc.clearSelection(); const now = current();
    swap(() => { if (root.classList.contains("got")) return; root.classList.replace("make", "got"); root.classList.add("preview"); scrollTo(0, 0); shown = show({ ...now, whole: true }, card, fall); shown.play(700); $("back").focus({ preventScroll: true }); });
  });
  $("back").addEventListener("click", () => swap(() => { if (!root.classList.contains("preview")) return; shown.stop(); shown = undefined; root.classList.remove("preview"); root.classList.replace("got", "make"); put(card, papers.get(card.value)); signed(); view.setTransform({ scale: scaled() }); view.resize(measured()); $("preview").focus({ preventScroll: true }); }));
  $("again").addEventListener("click", () => shown?.play(150));

  /* ---------- sending ---------- */
  let isSharing = false; const soon = new WeakMap();
  async function send(button) {
    if (isSharing) return;
    const { url, fits } = writeLink(current(), location.origin + location.pathname);
    if (fits === "no") return say("Too much ink for one link. Rub some of it out and try again.", { wrong: true });
    if (finger && navigator.share) {
      isSharing = true;
      try { await navigator.share({ title: signature.name ? `A card from ${signature.name}` : "A card for you", url }); if (fits === "long") say("Some chat apps cut links this long.", { link: url }); return; } catch (error) { if (error?.name === "AbortError") return; } finally { isSharing = false; }
    }
    try { await navigator.clipboard.writeText(url); } catch { return say("The link was not copied.", { wrong: true, link: url, label: "Open the card", after: " and copy its address." }); }
    button.dataset.done = ""; clearTimeout(soon.get(button)); soon.set(button, setTimeout(() => delete button.dataset.done, 2200)); if (!calm) cheer(button);
    say(fits === "well" ? "The link is copied. Paste it to somebody." : "Copied. Some chat apps cut links this long.", { link: url });
  }
  for (const button of all("[data-send]")) button.addEventListener("click", () => send(button));

  open(card); wrote(); signed(); document.fonts.ready.then(() => { fit(words, words.value); signed(); });
  if (card !== cards[0]) card.closest(".pick").scrollIntoView({ block: "nearest", inline: "center" });
  root.classList.add("ready");
}

/* ---------- which of the two ---------- */
const came = readLink(location.hash);
if (root.classList.contains("old")) {
  // A link of the pages' first day (24 December 2026), made by doodl-notes itself: it shows its notes on `#sheet`.
  put(cards.find(({ value }) => value === "snow" || value === "violet") ?? cards[0]); $("read").textContent = wishes[0].slice(0, wishes[0].indexOf("!") + 1); root.classList.add("done");
  const tool = document.createElement("script"); tool.src = "/doodl-notes.js"; tool.dataset.theme = "light"; document.body.append(tool);
} else if (came) receive(came);
else { root.classList.remove("got"); root.classList.add("make"); make(); }
// Another card's link, opened over this one.
addEventListener("hashchange", () => location.reload());
