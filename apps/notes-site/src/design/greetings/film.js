// A card as a GIF that shows how it was made: the card of the page, painted on a canvas picture by picture (gif.js).
import { PAPERS } from "./link.js";
import { HAND, SIDE, SIGN, paint, toShapes } from "./shapes.js";
import { $, NOBODY, story } from "./show.js";
import { createGif, indexer, paletteOf } from "./gif.js";

/** The picture's side in pixels, the card around it as in greeting.css, and the desk around the card. */
const S = 540, EDGE = S * 0.04, BAND = S * 0.19, DESK = 22, WIDTH = Math.round(S + 2 * EDGE + 2 * DESK), HEIGHT = Math.round(S + EDGE + BAND + 2 * DESK);
/** Milliseconds from picture to picture; how long the finished card stands at first (a chat shows the first picture where it plays none) and at last. */
const STEP = 80, FIRST = 1300, LAST = 2600;
const COAL = "#23264d", SCRIPT = 'Marck, "Snell Roundhand", cursive';

const canvasOf = (width, height) => { const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height; return canvas; };
const pause = (milliseconds = 0) => new Promise((done) => setTimeout(done, milliseconds));

/** The card's picture. Letters in it need their font inside of it: a picture sees nothing of the page. */
async function sceneOf(id, paper) {
  const scene = $(`card-${id}`).innerHTML, { color, seam } = PAPERS[paper] ?? {}, hasLetters = scene.includes('class="hand"'); let font = "";
  if (hasLetters) {
    const bytes = new Uint8Array(await (await fetch(document.querySelector('link[as="font"]').href)).arrayBuffer()); let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte);
    font = `<style>@font-face{font-family:Shantell;font-weight:600;src:url(data:font/woff2;base64,${btoa(binary)}) format("woff2")}.hand,.hand text{font-family:Shantell;font-weight:600;letter-spacing:-.02em}</style>`;
  }
  const image = new Image(); image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="${S}" height="${S}" style="${color ? `--paper:${color};--seam:${seam}` : ""}">${font}${scene}</svg>`)}`;
  await image.decode(); if (hasLetters) { canvasOf(S, S).getContext("2d").drawImage(image, 0, 0); await pause(150); } // (Safari has the font a moment after the first time it is asked for)
  return image;
}

/** Break the wish as the card does: as few lines as it takes, and those about as long as each other; a word that is wider than the card, anywhere. */
function linesOf(ctx, text, width) {
  const fits = (line, most) => ctx.measureText(line).width <= most;
  const pieces = (word, most) => [...word].reduce((made, letter) => { if (made.at(-1) && !fits(made.at(-1) + letter, most)) made.push(letter); else made[made.length - 1] += letter; return made; }, [""]);
  const broken = (most) => text.split("\n").flatMap((part) => {
    const lines = [""];
    for (const word of part.split(/\s+/)) { const next = lines.at(-1) ? `${lines.at(-1)} ${word}` : word; if (fits(next, most)) { lines[lines.length - 1] = next; continue; } if (lines.at(-1)) lines.push(""); const [first, ...rest] = pieces(word, most); lines[lines.length - 1] = first; lines.push(...rest); }
    return lines;
  });
  const { length } = broken(width); let low = width / 3, high = width; while (high - low > 2) { const middle = (low + high) / 2; if (broken(middle).length <= length && broken(middle).every((line) => ctx.measureText(line).width <= middle + 1)) high = middle; else low = middle; }
  return broken(high);
}

/**
 * @param {ReturnType<import("./link.js").readLink>} card @param {(part: number) => void} onProgress from 0 to 1
 * @returns {Promise<Blob>}
 */
export async function film(card, onProgress = () => {}) {
  const desk = getComputedStyle(document.querySelector(".page")).getPropertyValue("--desk").trim(), tale = story(card), name = card.sign.length ? "" : card.name || NOBODY;
  await Promise.all([document.fonts.load(`600 20px ${HAND}`, card.words || "a"), document.fonts.load(`400 20px ${SCRIPT}`, name || "a")]).catch(() => undefined);
  const scene = await sceneOf(card.card, card.paper), page = canvasOf(WIDTH, HEIGHT), ctx = page.getContext("2d", { willReadFrequently: true }), base = canvasOf(WIDTH, HEIGHT), ink = canvasOf(S, S), sig = canvasOf(Math.round(S * 0.33), Math.round(S * 0.33 * SIGN.height / SIGN.width));
  const left = DESK, top = DESK, x = left + EDGE, y = top + EDGE, below = y + S;

  // What stands still: the desk, the card and its picture.
  const still = base.getContext("2d"), card2 = (dx, dy, turn, color) => { still.save(); still.translate(WIDTH / 2 + dx, HEIGHT / 2 + dy); still.rotate(turn); still.fillStyle = color; still.beginPath(); still.roundRect(-WIDTH / 2 + DESK, -HEIGHT / 2 + DESK, WIDTH - 2 * DESK, HEIGHT - 2 * DESK, 10); still.fill(); still.restore(); };
  still.fillStyle = desk; still.fillRect(0, 0, WIDTH, HEIGHT); card2(2, 5, 0, "rgb(40 0 10 / .22)"); card2(0, 0, 0.022, "#f1e6d2"); card2(1, 3, 0, "rgb(40 0 10 / .2)"); card2(0, 0, 0, "#fffaf0"); still.drawImage(scene, x, y, S, S);

  // The card that this one answers, held to its corner by a clip.
  const { to } = card;
  function clipped(on, picture, drawn) {
    const small = S * 0.262, rim = small * 0.045; on.save(); on.translate(DESK - 13 + small / 2, DESK - 10 + small / 2); on.rotate(-0.122); on.translate(-small / 2, -small / 2);
    on.shadowColor = "rgb(18 10 50 / .4)"; on.shadowBlur = 12; on.shadowOffsetY = 5; on.fillStyle = "#fffaf0"; on.beginPath(); on.roundRect(-rim, -rim, small + 2 * rim, small * 1.2 + rim, 5); on.fill(); on.shadowColor = "transparent"; on.drawImage(picture, 0, 0, small, small); on.drawImage(drawn, 0, 0, small, small);
    on.translate(small * 0.36, -small * 0.2); on.scale(small * 0.0066, small * 0.0066); on.strokeStyle = "#8b93a8"; on.lineWidth = 3; on.lineCap = "round"; on.stroke(new Path2D("M7 20V42A5.500 5.500 0 0 0 18 42V12A8 8 0 0 0 2 12V42A10.500 10.500 0 0 0 22.500 42V16")); on.restore();
  }
  let over; if (to && $(`card-${to.card}`)) { const drawn = canvasOf(S, S); paint(drawn, toShapes(to.things ?? []), SIDE); over = canvasOf(WIDTH, HEIGHT); clipped(over.getContext("2d"), await sceneOf(to.card, to.paper), drawn); }

  // The wish and the name, each in its place.
  const words = canvasOf(Math.round(S * 0.67), Math.round(BAND)), w = words.getContext("2d"); w.fillStyle = COAL; w.textBaseline = "middle"; let lines = [], size = 0;
  for (const part of [card.words.length > 44 ? 0.04 : 0.05, 0.034, 0.03]) { size = S * part; w.font = `600 ${size}px ${HAND}`; w.letterSpacing = `${-0.015 * size}px`; lines = card.words ? linesOf(w, card.words, words.width - size * 0.5) : []; if (lines.length * size * 1.22 <= BAND - 8) break; }
  lines.forEach((line, i) => w.fillText(line, size * 0.1, BAND / 2 + (i - (lines.length - 1) / 2) * size * 1.22));
  const by = canvasOf(sig.width, Math.round(BAND)), b = by.getContext("2d");
  if (name) { let script = S * (name.length > 13 ? 0.047 : name.length > 8 ? 0.064 : 0.09); b.font = `400 ${script}px ${SCRIPT}`; const wide = b.measureText(name).width; if (wide > by.width * 0.96) b.font = `400 ${(script *= (by.width * 0.96) / wide)}px ${SCRIPT}`; b.translate(by.width / 2, by.height / 2); b.rotate(-0.087); b.fillStyle = COAL; b.textAlign = "center"; b.textBaseline = "middle"; b.fillText(name, 0, 0); }

  const wipe = (from, part, at) => { const wide = Math.round(from.width * part); if (wide > 0) ctx.drawImage(from, 0, 0, wide, from.height, at, below, wide, from.height); };
  function show({ drawn, wish, signed, by: named }) {
    ctx.drawImage(base, 0, 0); paint(ink, drawn, SIDE); ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, S, S, 5); ctx.clip(); ctx.drawImage(ink, x, y); ctx.restore(); if (over) ctx.drawImage(over, 0, 0); wipe(words, wish, x);
    if (card.sign.length) { paint(sig, signed, SIGN.width); ctx.drawImage(sig, x + S - sig.width, below + (BAND - sig.height) / 2); } else wipe(by, named, x + S - by.width);
    return ctx.getImageData(0, 0, WIDTH, HEIGHT).data;
  }

  const whole = show({ drawn: tale.shapes, wish: 1, signed: tale.strokes, by: 1 }), palette = paletteOf([show(tale.at(0)), whole]), placed = indexer(palette), gif = createGif(WIDTH, HEIGHT, palette), finished = placed(whole);
  gif.frame(finished, FIRST);
  for (let at = 0, n = 0; at < tale.length; at += STEP, n++) { gif.frame(placed(show(tale.at(at))), STEP); if (n % 4 === 3) { onProgress(at / tale.length); await pause(); } }
  gif.frame(finished, LAST); onProgress(1);
  return new Blob([gif.done()], { type: "image/gif" });
}
