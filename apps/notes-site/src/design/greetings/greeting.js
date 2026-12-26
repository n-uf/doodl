// A greeting page: pick a card, draw on it, sign it, send it; or see one that was sent (src/layouts/Greeting.astro).
// The pens, the stickers and the texts are this workspace's own @n-uf/doodl (shapes.js), so a finger works as a mouse
// does. What is made stays in this browser until the link is, and the link has all of it (link.js): there is no server.
import { createDocument, defineTool, mountView, selectTool } from "@n-uf/doodl";
import { createHistory } from "@n-uf/doodl/history";
import { createFreehand, eraserTool, freehandTool } from "@n-uf/doodl/shapes";
import { cover } from "./cover.js";
import { film } from "./film.js";
import { handy } from "./handy.js";
import { INKS, MAX_WORDS, PAPERS, SIZES, backTo, readLink, writeLink } from "./link.js";
import { READY } from "./ready.js";
import { HAND, SIDE, SIGN, createSticker, lettersFor, look, measure, paint, schema, signLook, toShapes, toSign, toThing, write } from "./shapes.js";
import { $, calm, cheer, clip, fall, fit, ink, perform, put, root, show, sign, tint, vanish } from "./show.js";

const all = (what) => [...document.querySelectorAll(what)];
const picture = $("picture"), hint = $("hint"), canvas = $("canvas"), said = $("said"), words = $("words"), finger = !matchMedia("(hover: hover) and (pointer: fine)").matches;
const cards = all('input[name="card"]'), wishes = all(".wish:not(#mine)").map((row) => row.textContent), unsaid = [...said.childNodes];

/** Say it under the card, and to a screen reader, in two lines at most; `link`: the card, to be opened by the words `label`; `act`: what a press on these words does. */
function say(text, { wrong = false, link, act, label = "See what they will get", after = "." } = {}) {
  const line = document.createElement("span"); line.textContent = text;
  if (link) { const a = document.createElement("a"); a.href = link; a.target = "_blank"; a.rel = "noopener"; a.textContent = label; line.append(" ", a, after); }
  if (act) { const button = document.createElement("button"); button.type = "button"; button.textContent = label; button.addEventListener("click", act); line.append(" ", button, after); }
  said.toggleAttribute("data-wrong", wrong); said.replaceChildren(line);
}
/** Whether it is on the page, and not a part of its other face or of the other climate. */
const isSeen = (one) => one.offsetParent !== null;
/** Say nothing more than at first. */
const hush = () => { said.removeAttribute("data-wrong"); said.replaceChildren(...unsaid); };

/* ---------- a card as a GIF: made here in the browser (film.js), of the card that is shown ---------- */
/** `toFilm`: gives the card that is on the page. */
let toFilm, filmed, isFilming = false;
/** A button that asked for a second press says what it did at first: the card is another one now. */
const unlabel = () => { if (!isFilming) for (const label of all("[data-film] span")) if (label.dataset.words && label.textContent !== label.dataset.words) label.textContent = label.dataset.words; };
/** `label`: the words that were pressed. They say how far it is, in the room that the button has for them. */
async function saveFilm(card, label) {
  if (isFilming || !card) return; const words = (label.dataset.words ??= label.textContent), tell = (text) => { label.textContent = text; }, key = writeLink(card, "").url;
  isFilming = true;
  try {
    // (Kept until another card is saved. A browser that no longer takes the press for this one, as it was too long ago, asks for a second one, and that finds it made.)
    if (filmed?.key !== key) { tell("0%"); filmed = { key, blob: await film(card, (part) => tell(`${Math.min(99, Math.round(part * 100))}%`)) }; }
    const file = new File([filmed.blob], `${root.querySelector(".christmas") ? "christmas" : "new-year"}-card.gif`, { type: "image/gif" });
    if (finger && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); } catch (error) { if (error?.name === "NotAllowedError") return tell("Save"); if (error?.name !== "AbortError") throw error; }
    } else { const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000); if (!root.matches(".got:not(.preview)")) say("The GIF is saved. Send it: it plays how you drew the card."); }
    tell(words);
  } catch { tell(words); say("The GIF could not be made in this browser.", { wrong: true }); } finally { isFilming = false; }
}
for (const button of all("[data-film]")) button.addEventListener("click", () => saveFilm(toFilm?.(), button.querySelector("span")));

/* ---------- a card that was sent ---------- */
async function receive(card) {
  document.title = card.name ? `A card from ${card.name}` : "A card for you";
  const input = cards.find(({ value }) => value === card.card) ?? cards[0]; root.classList.toggle("warm", "south" in input.dataset);
  if (!card.whole) say("A part of this card is missing: its link was cut. Ask for all of it.", { wrong: true });
  await lettersFor([...card.things, ...(card.to?.things ?? [])]); toFilm = () => ({ ...card, card: input.value }); $("reply").href = backTo({ ...card, card: input.value }, location.pathname);
  const shown = show(card, input, fall);
  $("again").addEventListener("click", () => shown.play(150)); if (calm) return shown.play();
  // First it lies under snow, sand or gold; then it is made before one's eyes.
  shown.hold(); cover(() => shown.play(350));
}

/* ---------- a card to make ---------- */
/** @param back the card that this one answers: it is clipped to it, and goes along in the link */
async function make(back) {
  const theirs = back && cards.some(({ value }) => value === back.card) ? { card: back.card, paper: back.paper, name: back.name, things: back.things } : undefined; let to = theirs;
  const KEY = `doodl-cards:${location.pathname}${theirs ? ":back" : ""}`, SIGNATURE = "doodl-cards:signature", undo = $("undo"), redo = $("redo"), clear = $("clear"), south = $("south");
  /** What was made here before, so that a reload loses nothing: the card, the wish, and each card's picture as in a link. The signature is one for both pages. */
  const stored = (key = KEY) => { try { return JSON.parse(localStorage.getItem(key)) ?? {}; } catch { return {}; } }; // (nothing is kept, or it cannot be read)
  /** (An answer is kept for as long as it is the same card that is answered.) */
  const own = () => { const it = stored(); return theirs && it.to !== location.hash ? {} : it; };
  const kept = own(), keptLink = (link) => (typeof link === "string" ? readLink(link) : undefined);
  const before = new Map(cards.map(({ value }) => [value, keptLink(kept.pictures?.[value])]));
  let signature = { name: "", sign: [], ...((link) => link && { name: link.name, sign: link.sign })(keptLink(stored(SIGNATURE).link)) };
  /** Whether the desk has gone south for the winter, and the wish that stands on a new card there. */
  const isWarm = () => root.classList.contains("warm"), firstWish = () => (theirs ? "Thank you! Here is one back." : $("wishes").dataset[isWarm() ? "south" : "north"]);
  const climate = (warm) => { root.classList.toggle("warm", warm); south.setAttribute("aria-checked", String(warm)); };
  let card = cards.find(({ value }) => value === (kept.card ?? theirs?.card)) ?? cards[0];
  if (theirs) {
    // (The envelope has two lines: a name that is wide does not go into them.)
    const { name } = theirs, isShort = name !== "" && measure.measureWidth(name, `600 16px ${HAND}`) <= 78; root.classList.add("answers"); clip(theirs);
    document.querySelector(".words p.if-make").textContent = `${name ? `${name} drew you a card.` : "Somebody drew you a card."} Draw one back: theirs is clipped to yours and goes along.`;
    unsaid[0].textContent = `Send the link back${isShort ? ` to ${name}` : ""}. They open it and watch you draw.`;
    $("unclip").addEventListener("click", () => { to = undefined; const card = $("theirs"); $("send").focus({ preventScroll: true }); card.animate([{}, { translate: "-14px 60px", rotate: "-32deg", opacity: 0 }], { duration: calm ? 0 : 380, easing: "cubic-bezier(.5,0,.8,.5)" }).finished.finally(() => clip()); });
  }
  climate("south" in card.dataset || (card.dataset.twin === card.value && kept.warm === true)); // (the plain card is at home in both)
  words.value = typeof kept.words === "string" ? kept.words.slice(0, MAX_WORDS) : firstWish();
  // iOS zooms the page in when a field with letters under 16 px is tapped, and leaves it so. This stops that alone: there a pinch still zooms.
  if (CSS.supports("-webkit-touch-callout", "none")) document.querySelector('meta[name="viewport"]').content += ", maximum-scale=1";
  // (Until the letters are there nothing on the desk would answer, so nothing can be pressed.)
  const desk = document.querySelector("main"); desk.inert = true; await lettersFor([...[...before.values()].flatMap((link) => link?.things ?? []), ...(theirs?.things ?? [])]); desk.inert = false; clip(to);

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
  let view, chosen = false;
  const chosenPen = () => document.querySelector('input[name="pen"]:checked').value, size = () => Number(document.querySelector('input[name="size"]:checked').value);
  /** The ink of the pen that is taken: the rubber and the hand have none. */
  const chosenInk = () => (INKS[chosenPen()] ? Number(chosenPen()) : undefined);
  const things = (id = card.value) => doc.getPageSnapshot(id).map(toThing);
  const current = () => (settle(), { card: card.value, paper: papers.get(card.value), words: words.value.trim(), ...signature, things: things(), ...(to && { to }) });
  const inHand = handy(doc, { page: () => card.value, onText: (id) => retype(id) });

  function hold() {
    if (chosenPen() === "rubber") { doc.clearSelection(); return doc.setTool(eraserTool.id); }
    doc.setTool(chosenPen() === "hand" ? "select" : pen.id); doc.setStyle(look(chosenInk() ?? Number(suited()), size()));
  }
  /** What is in hand gets the pen's colour, or its width, when another one is taken. */
  const restyle = (label, styleOf) => { const some = inHand.held().filter(styleOf); if (some.length) doc.transact(label, (tx) => { for (const shape of some) tx.update(shape.id, { style: { ...shape.style, ...styleOf(shape) } }); }, { origin: "user" }); };
  for (const input of all('input[name="pen"]')) input.addEventListener("change", () => {
    chosen = true; hold(); const { color } = INKS[input.value] ?? {}; if (color) restyle("Colour", ({ type }) => ({ text: { fill: color }, freehand: { stroke: color } })[type]);
  });
  for (const input of all('input[name="size"]')) input.addEventListener("change", () => { hold(); restyle("Width", ({ type }) => (type === "freehand" ? { strokeWidth: SIZES[size()].width } : undefined)); });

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
  new ResizeObserver(() => { if (root.classList.contains("got")) return; view.setTransform({ scale: scaled() }); view.resize(measured()); fit(words, words.value); signed(); inHand.place(); }).observe(picture);
  function turnTo(input) {
    settle(); touched.add("card"); keep(); hush();
    // The card that was there fades out over the new one.
    const old = document.createElement("div"); old.className = "leaving"; old.append($("scene").cloneNode(true), inkNow()); for (const one of old.querySelectorAll("[id]")) one.removeAttribute("id"); picture.append(old);
    open(input); input.closest(".pick").scrollIntoView({ block: "nearest", inline: "nearest", behavior: calm ? "auto" : "smooth" });
    old.animate({ opacity: [1, 0], scale: [1, 1.04] }, { duration: calm ? 0 : 320, easing: "ease-out" }).finished.finally(() => old.remove());
  }
  for (const input of cards) input.addEventListener("change", () => turnTo(input));

  /* South for the winter, and back: each card becomes its twin there, and keeps its own drawing. The desk stays as it is: it is the same holiday. */
  south.addEventListener("click", () => {
    fold(); const was = firstWish(), twin = cards.find(({ value }) => value === card.dataset.twin); climate(!isWarm()); if (words.value === was) pickWish(firstWish());
    if (twin === card) { touched.add("card"); keep(); state(); } else turnTo(twin);
    if (calm) return;
    all(".pick").filter(isSeen).forEach((pick, i) => pick.animate({ opacity: [0, 1], translate: ["0 14px", "0 0"], rotate: [`${i % 2 ? 5 : -5}deg`, "0deg"] }, { duration: 420, delay: 45 * i, easing: "cubic-bezier(.22,1,.36,1)", fill: "backwards" }));
    for (const line of all(".words p > span, .says > span").filter(isSeen)) line.animate({ opacity: [0, 1] }, { duration: 420, easing: "ease-out" });
  });

  /** The state of the buttons, the hint and the shelf after every change. */
  const minis = new Map(cards.map((input) => [input.value, { canvas: input.closest(".pick").querySelector("canvas"), svg: input.closest(".pick").querySelector("svg"), shown: undefined }]));
  function state() {
    const shapes = doc.getPageSnapshot(card.value); undo.disabled = !doc.canUndo(card.value); redo.disabled = !doc.canRedo(card.value); hint.toggleAttribute("data-off", shapes.length > 0 || drawing.size > 0);
    clear.disabled = !shapes.length && !papers.get(card.value) && words.value === firstWish();
    ideas.forEach((button, i) => button.setAttribute("aria-pressed", String(isLaid(i))));
    for (const [id, mini] of minis) { const now = doc.getPageSnapshot(id); if (now !== mini.shown) { mini.shown = now; paint(mini.canvas, now); } tint(mini.svg, papers.get(id)); }
  }
  // (A stroke is in the document a moment before it is over, and until then nothing can be undone.)
  doc.on("change", ({ pageIds }) => { for (const id of pageIds) touched.add(`#${id}`); keep(); queueMicrotask(state); });
  // The hint goes with the first stroke, not with its end; it comes back when there was none.
  canvas.addEventListener("pointerdown", (e) => { if (document.activeElement?.type === "radio") document.activeElement.blur(); if (e.button === 0 && e.isPrimary && chosenInk() !== undefined) hint.dataset.off = ""; });
  for (const end of ["pointerup", "pointercancel"]) addEventListener(end, () => setTimeout(state));

  /* What is kept: only what was changed here, so that a second window with this page keeps what is made there. */
  let saving = 0;
  function keep() { unlabel(); clearTimeout(saving); saving = setTimeout(save, 300); }
  function save() {
    if (!saving) return;
    clearTimeout(saving); saving = 0;
    // (Another window has begun another answer in this place: then all of this one is written, or what was kept before would be gone.)
    if (theirs && stored().to !== location.hash) for (const what of ["card", "words", ...cards.map(({ value }) => `#${value}`)]) touched.add(what);
    const now = own(), pictures = { ...now.pictures };
    for (const { value: id } of cards) if (touched.has(`#${id}`)) { const made = things(id), paper = papers.get(id); if (made.length || paper) pictures[id] = writeLink({ card: id, paper, things: made }, "").url; else delete pictures[id]; }
    try { if (touched.has("signature")) localStorage.setItem(SIGNATURE, JSON.stringify({ link: writeLink({ card: "signature", ...signature }, "").url })); localStorage.setItem(KEY, JSON.stringify({ ...(theirs && { to: location.hash }), card: touched.has("card") ? card.value : now.card, warm: touched.has("card") ? isWarm() : now.warm, words: touched.has("words") ? words.value : now.words, pictures })); touched.clear(); } catch { /* the card is still here, as long as the page is */ }
  }
  addEventListener("pagehide", () => { settle(); save(); });

  const isTyping = () => /^(input|textarea)$/.test(document.activeElement?.localName ?? "") && !["radio", "checkbox"].includes(document.activeElement.type);
  undo.addEventListener("click", () => { settle(); doc.undo(card.value); });
  redo.addEventListener("click", () => { settle(); doc.redo(card.value); });
  function crumple(label) {
    doc.clearSelection(); view.renderNow(); const gone = inkNow(); gone.className = "leaving"; picture.append(gone); // (what was on the card is crumpled up, and thrown away)
    doc.transact(label, (tx) => { for (const { id } of doc.getPageSnapshot(card.value)) tx.remove(id); }, { origin: "user" });
    gone.animate([{ opacity: 1 }, { scale: "0.5 0.62", rotate: "-14deg", opacity: 1, offset: 0.45 }, { scale: 0.12, rotate: "70deg", opacity: 0 }], { duration: calm ? 0 : 420, easing: "cubic-bezier(.5,0,.7,.4)" }).finished.finally(() => gone.remove());
  }
  /* The bin is the one thing that takes something away. First the drawing, which undo brings back; then, by the line below or by another press, the wish and the paper: the card is as it was on the shelf. The signature stays, as it is on every card. */
  function renew() {
    const paper = papers.get(card.value), wish = words.value; if (paper) repaper(0); if (wish !== firstWish()) pickWish(firstWish());
    say("The card is new again.", { label: "Bring mine back", act() { hush(); if (paper) repaper(paper); if (wish !== words.value) pickWish(wish); } });
  }
  clear.addEventListener("click", () => {
    fold(); settle(); if (!doc.getPageSnapshot(card.value).length) return renew();
    crumple("Start over"); hush(); const isRepapered = !!papers.get(card.value), isReworded = words.value !== firstWish();
    if (isRepapered || isReworded) say("The drawing is gone.", { label: `Reset the ${isRepapered && isReworded ? "rest" : isReworded ? "wish" : "paper"} too`, act: renew });
  });
  addEventListener("keydown", (e) => {
    if (isTyping() || opened || root.matches(".got, .phoned")) return; // (under an open sheet nothing changes, and beside the phone neither)
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "z") { e.preventDefault(); settle(); if (e.shiftKey) doc.redo(card.value); else doc.undo(card.value); }
    else if (!(e.key.startsWith("Arrow") && document.activeElement?.type === "radio") && inHand.key(e)) e.preventDefault(); // (the arrows choose among the pens there)
  });

  /* The paper of the plain card. (It is not a step of undo: another press is as short.) */
  function repaper(paper) {
    papers.set(card.value, paper); touched.add(`#${card.value}`); keep(); put(card, paper); $("papers").querySelector(`[value="${paper || card.dataset.plain || 1}"]`).checked = true;
    if (!chosen) { lieReady(); hold(); } state();
  }
  for (const input of $("papers").querySelectorAll("input")) input.addEventListener("change", () => repaper(Number(input.value)));

  /* The ideas: drawings that are ready, four for each card (ready.js). A press draws one on the card, another one takes it away. */
  const ideas = all(".idea"), laid = new Map(), drawing = new Set();
  const keyOf = (i, id = card.value) => `${id} ${i}`;
  const isLaid = (i) => drawing.has(keyOf(i)) || !!laid.get(keyOf(i))?.some((id) => doc.getShape(id));
  /** What is being drawn is there at once: whatever comes next counts on it. */
  const endings = new Set(), settle = () => { for (const end of [...endings]) end(); };
  /** White is not seen on light paper: there it is blue. */
  const onPaper = (some) => (PAPERS[papers.get(card.value)]?.isLight ? some.map((thing) => (INKS[thing.ink]?.name === "White" ? { ...thing, ink: INKS.findIndex(({ name }) => name === "Blue") } : thing)) : some);
  async function dress() {
    const now = card, some = READY[now.value] ?? []; await lettersFor(some.flatMap(({ things: made }) => made)); if (now !== card) return;
    ideas.forEach((button, i) => {
      const idea = some[i], svg = button.querySelector("svg"); button.hidden = !idea; if (!idea) return;
      svg.firstElementChild.setAttribute("href", `#card-${now.value}`); tint(svg, papers.get(now.value)); paint(button.querySelector("canvas"), toShapes(onPaper(idea.things))); button.querySelector(".name").textContent = idea.name;
    });
    state();
  }
  ideas.forEach((button, i) => button.addEventListener("click", () => {
    const id = card.value, key = keyOf(i), idea = READY[id][i];
    if (isLaid(i)) {
      settle(); const gone = laid.get(key).map((one) => doc.getShape(one)).filter(Boolean); doc.transact("Not this", (tx) => { for (const shape of gone) tx.remove(shape.id); }, { origin: "user" }); view.renderNow(); return vanish(gone);
    }
    const shapes = toShapes(onPaper(idea.things)); drawing.add(key); doc.clearSelection();
    let end;
    const isDone = () => {
      endings.delete(end); drawing.delete(key); laid.set(key, shapes.map((shape) => shape.id));
      // (With the hand all of it is in hand, to be moved and resized as one.)
      doc.transact(idea.name, (tx) => { for (const shape of shapes) tx.add(id, shape); if (chosenPen() === "hand") tx.select(laid.get(key)); }, { origin: "user" }); view.renderNow();
    };
    end = perform(shapes, isDone); if (drawing.has(key)) endings.add(end); state();
  }));

  /* ---------- the sheets: the wishes, the stickers, a text, the signature. One is open at a time, over the card. ---------- */
  const openers = all("[aria-controls]"), sheetOf = (opener) => $(opener.getAttribute("aria-controls"));
  let opened;
  /** On a phone the tray is under the picture: what comes from it is drawn where it can be seen. */
  const inSight = () => picture.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" });
  function fold(back = false) { if (!opened) return; const opener = opened; opened = undefined; sheetOf(opener).inert = true; opener.setAttribute("aria-expanded", "false"); if (back) opener.focus({ preventScroll: true }); }
  function unfold(opener) {
    if (opened === opener) return fold(); fold(); opened = opener; const sheet = sheetOf(opener); sheet.inert = false; opener.setAttribute("aria-expanded", "true");
    if (sheet.id === "typing") ready(); if (sheet.id === "signing") signing(); if (sheet.id === "ideas") { dress(); inSight(); }
    // (Not the name on a phone: its keyboard would cover the field that is there to be signed. And not the first idea: its ring would look as if it was taken.)
    const seen = (what) => [...sheet.querySelectorAll(what)].find(isSeen);
    (finger && sheet.hasAttribute("tabindex") ? sheet : (seen("[aria-current], [data-first]") ?? seen("button"))).focus({ preventScroll: true });
  }
  for (const opener of openers) opener.addEventListener("click", () => unfold(opener));
  // A press beside a sheet, the focus that goes elsewhere, or Escape folds it. (On the picture that press does no more.)
  const isBeside = (e) => opened && !sheetOf(opened).contains(e.target) && !openers.some((opener) => opener.contains(e.target));
  addEventListener("pointerdown", (e) => { if (!isBeside(e)) return; fold(); if (e.target === canvas) e.stopPropagation(); }, true);
  addEventListener("focusin", (e) => { if (isBeside(e)) fold(); });
  // (A key that was of use here is marked so: on the phone the next Escape puts the phone away.)
  addEventListener("keydown", (e) => { if (e.key !== "Escape" || !(opened || doc.getSelection().ids.length)) return; e.preventDefault(); if (opened) fold(true); else doc.clearSelection(); });
  for (const sheet of [$("wishes"), $("stickers"), $("ideas")]) sheet.addEventListener("keydown", (e) => {
    const across = sheet.id === "stickers" ? 5 : 1, by = { ArrowDown: across, ArrowUp: -across, ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!by) return;
    const seen = [...sheet.querySelectorAll("button")].filter(isSeen); e.preventDefault(); seen[(seen.indexOf(document.activeElement) + by + seen.length) % seen.length].focus();
  });

  /* The wish: picked from the list or written on the line, two lines at most. What the visitor wrote stays in the list, as its last one. */
  const mine = $("mine"), rows = all(".wish");
  function wrote() {
    if (words.value.trim() && !wishes.includes(words.value)) mine.textContent = words.value;
    mine.hidden = !mine.textContent; for (const row of rows) { if (row.textContent === words.value) row.setAttribute("aria-current", "true"); else row.removeAttribute("aria-current"); }
    fit(words, words.value);
  }
  const changed = () => { touched.add("words"); keep(); wrote(); state(); };
  function pickWish(wish) { words.value = wish; changed(); words.animate({ opacity: [0, 1], translate: ["0 8px", "0 0"] }, { duration: calm ? 0 : 280, easing: "ease-out" }); }
  words.addEventListener("input", () => { const [a, ...rest] = words.value.split("\n"); if (rest.length > 1) words.value = `${a}\n${rest.join(" ")}`; changed(); });
  $("write").addEventListener("click", () => { fold(); words.focus(); words.select(); });
  for (const row of rows) row.addEventListener("click", () => { pickWish(row.textContent); fold(true); });

  /* A sticker or a text comes to the middle of the card and is in hand: it can be moved, resized and turned at once. */
  let count = 0;
  const place = () => { count++; return { x: 500 + 130 * Math.sin(count * 2.4), y: 400 + 110 * Math.cos(count * 2.4) }; };
  function lay(shape, label) { if (chosenPen() === "rubber") { lieReady(); hold(); } doc.transact(label, (tx) => { tx.add(card.value, shape); tx.select([shape.id]); }, { origin: "user" }); inSight(); }
  for (const button of all("#stickers button")) button.addEventListener("click", () => { const art = Number(button.value); lay(createSticker(art, { ...place(), turn: ((count * 7) % 5) * 5 - 10 }), "Sticker"); fold(true); });

  const type = $("type"); let editing;
  function ready() { const shape = editing && doc.getShape(editing); type.value = shape?.text ?? ""; $("typing").querySelector("button").textContent = shape ? "Change it" : "Put it on the card"; }
  function retype(id) { editing = id; unfold($("text")); }
  $("text").addEventListener("click", () => { if (opened !== $("text")) editing = undefined; }, true);
  $("typing").addEventListener("submit", async (e) => {
    e.preventDefault(); const text = type.value.trim(), shape = editing && doc.getShape(editing), id = editing; editing = undefined; fold(true); if (!text && !shape) return;
    await lettersFor([{ text }]);
    if (shape) return void doc.transact("Text", (tx) => (text ? tx.update(id, { text }) : tx.remove(id)), { origin: "user" });
    const colour = chosenInk() ?? Number(suited()), size = text.length > 22 ? 64 : 92, wrap = text.length > 14 ? 760 : 0;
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
  let shown, uncover;
  const swap = (change) => { if (calm || !document.startViewTransition) return change(); document.startViewTransition(change); };
  // (The browser takes a picture of the page first, and changes it a moment later: by then a second press may have done so.)
  $("preview").addEventListener("click", () => {
    fold(); doc.clearSelection(); const now = current();
    swap(() => { if (root.classList.contains("got")) return; root.classList.replace("make", "got"); root.classList.add("preview"); scrollTo(0, 0); shown = show({ ...now, whole: true }, card, fall); if (calm) shown.play(); else { shown.hold(); uncover = cover(() => shown?.play(350), { isShort: true }); } $("back").focus({ preventScroll: true }); });
  });
  $("back").addEventListener("click", () => swap(() => { if (!root.classList.contains("preview")) return; uncover?.(); shown.stop(); shown = undefined; clip(to); root.classList.remove("preview"); root.classList.replace("got", "make"); put(card, papers.get(card.value)); signed(); view.setTransform({ scale: scaled() }); view.resize(measured()); $("preview").focus({ preventScroll: true }); }));
  $("again").addEventListener("click", () => shown?.play(150));

  /* ---------- sending ---------- */
  let isSharing = false; const soon = new WeakMap();
  async function send(button) {
    if (isSharing) return;
    // (Two cards that are full are too much for one link: then the own one goes alone.)
    const card = current(), page = location.origin + location.pathname, both = writeLink(card, page), { url, fits } = both.fits === "no" && card.to ? writeLink({ ...card, to: undefined }, page) : both;
    if (fits === "no") return say("Too much ink for one link. Rub some of it out and try again.", { wrong: true });
    if (finger && navigator.share) {
      isSharing = true;
      try { await navigator.share({ title: signature.name ? `A card from ${signature.name}` : "A card for you", url }); if (fits === "long") say("Some chat apps cut links this long.", { link: url }); return; } catch (error) { if (error?.name === "AbortError") return; } finally { isSharing = false; }
    }
    try { await navigator.clipboard.writeText(url); } catch { return say("The link was not copied.", { wrong: true, link: url, label: "Open the card", after: " and copy its address." }); }
    button.dataset.done = ""; clearTimeout(soon.get(button)); soon.set(button, setTimeout(() => delete button.dataset.done, 2200)); if (!calm) cheer(button);
    say(fits === "well" ? "The link is copied. Now send it to a friend." : "Copied. Some chat apps cut links this long.", { link: url });
  }
  for (const button of all("[data-send]")) button.addEventListener("click", () => send(button));
  toFilm = current;

  /* ---------- the same page on a phone (phone.js), in a window that has the room. It is the same card there and here: the two pages hand it to each other, all of it, and not by way of what the browser keeps, which may be full. ---------- */
  const phoner = $("phone"), foot = document.querySelector("footer"), roomy = matchMedia("(min-width: 1020px) and (min-aspect-ratio: 11 / 10) and (hover: hover) and (pointer: fine)");
  /** Text, so that nothing of one page stays in the other; to a thousandth of a unit, so that what goes there and back is the same. */
  const written = (it) => JSON.stringify(it, (_, v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v));
  /** Everything that lies on this desk. */
  const take = () => (settle(), written({ card: card.value, warm: isWarm(), words: words.value, signature, isClipped: !!to, pictures: cards.map(({ value: id }) => ({ id, paper: papers.get(id), things: things(id) })) }));
  /** Lay it here as it lies on the other desk. `origin`: "user", and undo takes it back. */
  async function give(text, origin) {
    const it = JSON.parse(text); await lettersFor(it.pictures.flatMap((one) => one.things)); settle();
    for (const { id, paper, things: made } of it.pictures) {
      if (papers.get(id) !== paper) { papers.set(id, paper); touched.add(`#${id}`); } if (written(things(id)) === written(made)) continue;
      doc.transact("Drawn on the phone", (tx) => { for (const { id: one } of doc.getPageSnapshot(id)) tx.remove(one); for (const shape of toShapes(made)) tx.add(id, shape); }, { origin });
    }
    if (written(signature) !== written(it.signature)) {
      signature = it.signature; touched.add("signature");
      signDoc?.transact("Signed on the phone", (tx) => { for (const { id } of signDoc.getPageSnapshot("sign")) tx.remove(id); for (const line of signature.sign) tx.add("sign", toSign(line)); }, { origin: "host" });
    }
    if (to && !it.isClipped) { to = undefined; clip(); }
    climate(it.warm); words.value = it.words; touched.add("card").add("words"); keep(); open(cards.find(({ value }) => value === it.card) ?? card); wrote(); signed();
  }

  let booth, isTurning = false, tries = 0;
  /** What is made on the phone: `met` is its page, once that has what lies here. A page that goes, by a link or a reload, leaves what it had. */
  function meet() {
    const address = location.pathname + location.hash; let made = take(), met;
    const isDesk = (page) => !!page?.doodlCards && page.location.pathname + page.location.hash === address;
    return {
      address, latest: () => (isDesk(met) ? met.doodlCards.take() : made),
      onPage(page) {
        const hand = async () => { if (isDesk(page)) { await page.doodlCards.give(made); met = page; } };
        if (page.doodlCards) hand(); else page.addEventListener("doodl-cards:ready", hand, { once: true });
        page.addEventListener("pagehide", () => { if (met !== page) return; made = page.doodlCards.take(); met = undefined; });
      },
    };
  }
  const slide = (stand, isIn) => { const steps = [{ opacity: 0, translate: "0 60px", rotate: "3deg" }, { opacity: 1, translate: "0 0", rotate: "0deg" }]; return stand.animate(isIn ? steps : steps.reverse(), { duration: calm ? 0 : isIn ? 520 : 280, easing: isIn ? "cubic-bezier(.22,1,.36,1)" : "cubic-bezier(.5,0,.8,.5)", fill: isIn ? "backwards" : "forwards" }).finished.catch(() => {}); };
  /** The desk and the phone are never both to be used. */
  const rest = (isResting) => { desk.inert = foot.inert = isResting; };
  async function takeOut() {
    const stand = document.createElement("div"); stand.className = "booth"; rest(true); fold(); settle(); doc.clearSelection(); hush();
    try {
      const { phone } = await import(`${phoner.dataset.src}${tries ? `?${tries}` : ""}`); // (a browser may remember that an address failed)
      const { address, latest, onPage } = meet(); desk.after(stand); scrollTo({ top: 0, behavior: calm ? "auto" : "smooth" });
      const held = phone(stand, { address, isLight: !!root.querySelector(".new-year"), onPage, onEscape: () => turnPhone(false) }); booth = { stand, latest, destroy: () => held.destroy() }; root.classList.add("phoned");
    } catch { tries++; stand.remove(); rest(false); return say("The phone could not be loaded. Try it again.", { wrong: true }); }
    await slide(stand, true);
  }
  async function putAway() {
    const { stand, latest, destroy } = booth, had = stand.contains(document.activeElement); stand.inert = true;
    try { await give(latest(), "user"); } catch { /* the desk has what it had */ }
    rest(false); root.classList.remove("phoned"); if (had) (isSeen(phoner) ? phoner : $("send")).focus({ preventScroll: true });
    await slide(stand, false); booth = undefined; stand.remove(); destroy();
  }
  async function turnPhone(on) {
    if (isTurning || on === !!booth) return; isTurning = true; phoner.setAttribute("aria-checked", String(on));
    try { await (on ? takeOut() : putAway()); } finally { isTurning = false; phoner.setAttribute("aria-checked", String(!!booth)); }
    if (on && booth && !roomy.matches) turnPhone(false); // (the window became small meanwhile)
  }
  phoner.addEventListener("click", () => turnPhone(!booth));
  roomy.addEventListener("change", () => { if (!roomy.matches) turnPhone(false); });
  addEventListener("keydown", (e) => { if (e.key === "Escape" && booth) turnPhone(false); });

  open(card); wrote(); signed(); document.fonts.ready.then(() => { fit(words, words.value); signed(); });
  if (card !== cards[0]) card.closest(".pick").scrollIntoView({ block: "nearest", inline: "center" });
  root.classList.add("ready");
  // (For the page around the phone, when this is the one on it. Until all of it is laid here, nothing can be made that would be lost.)
  window.doodlCards = { take, async give(text) { desk.inert = true; try { await give(text, "host"); } finally { desk.inert = false; } } }; dispatchEvent(new Event("doodl-cards:ready"));
}

/* ---------- which of the two ---------- */
const came = readLink(location.hash);
if (root.classList.contains("old")) {
  // A link of the pages' first day (24 December 2026), made by doodl-notes itself: it shows its notes on `#sheet`.
  put(cards.find(({ value }) => value === "snow" || value === "violet") ?? cards[0]); $("read").textContent = wishes[0].slice(0, wishes[0].indexOf("!") + 1); root.classList.add("done");
  const tool = document.createElement("script"); tool.src = "/doodl-notes.js"; tool.dataset.theme = "light"; document.body.append(tool);
} else if (came && !location.hash.startsWith("#back=")) receive(came);
else { root.classList.remove("got"); root.classList.add("make"); make(came); }
// Another card's link, opened over this one.
addEventListener("hashchange", () => location.reload());
