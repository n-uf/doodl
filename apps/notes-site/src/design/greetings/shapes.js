// What can be on a card, as shapes of @n-uf/doodl: its own pen strokes and texts, and a sticker, which is defined here.
// And the way between a shape and what a link says of it (link.js).
import { createSchema, defineShape, generateShapeId, getBoxBounds, isPointInBox, paintShapes, rotatePoint } from "@n-uf/doodl";
import { createFreehand, createText, freehandShape, textShape } from "@n-uf/doodl/shapes";
import { INKS, SIZES } from "./link.js";
import { EDGE, STICKERS } from "./stickers.js";

/** The picture's side, in its own units, and the field a signature is drawn in. */
export const SIDE = 1000;
export const SIGN = { width: 1000, height: 460 };
export const HAND = 'Shantell, "Comic Sans MS", sans-serif';
const DEGREE = Math.PI / 180;
const normal = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

/* ---------- the sticker ---------- */
const LEAST = 40, MOST = 1600;
const boxOf = ({ cx, cy, width, height, rotation }) => ({ cx, cy, width, height, rotation });
/** Its paths, made once, when the first sticker is painted. */
const paths = new Map();
function pathsOf(art) {
  if (!paths.has(art)) paths.set(art, STICKERS[art].parts.map((part) => ({ ...part, path: new Path2D(part.d) })));
  return paths.get(art);
}

const stickerShape = defineShape({
  type: "sticker",
  capabilities: { rotatable: true, resizable: true },
  getOBB: boxOf,
  getAABB(shape) { const { x, y, width, height } = getBoxBounds(boxOf(shape)), by = (EDGE * shape.width) / STICKERS[shape.art].w; return { x: x - by, y: y - by, width: width + 2 * by, height: height + 2 * by }; },
  hitTest: (shape, point, tolerance) => (isPointInBox(point, boxOf(shape), tolerance) ? { hit: true, part: "fill" } : { hit: false }),
  applyTransform(shape, op) {
    const { cx, cy, width, height, rotation } = shape;
    if (op.kind === "translate") return { ...shape, cx: cx + op.dx, cy: cy + op.dy };
    if (op.kind === "rotate") { const { x, y } = rotatePoint({ x: cx, y: cy }, op.origin, op.deltaRad); return { ...shape, cx: x, cy: y, rotation: normal(rotation + op.deltaRad) }; }
    // It keeps its proportions, and a size between the least and the most.
    const within = (grow) => Math.min(Math.max(grow, LEAST / width), MOST / width);
    if (op.kind === "scale") { const grow = within(Math.sqrt(Math.abs(op.sx * op.sy))); return { ...shape, cx: op.origin.x + (cx - op.origin.x) * op.sx, cy: op.origin.y + (cy - op.origin.y) * op.sy, width: width * grow, height: height * grow }; }
    // Whichever handle is dragged, what is opposite of it stays where it is. A handle that is dragged over to the other side has made it as small as it gets.
    const { box, flipX, flipY } = op, toX = (flipX ? -1 : 1) * box.width, toY = (flipY ? -1 : 1) * box.height, growX = toX / width, growY = toY / height;
    const far = (grow) => (grow > 0 ? Math.abs(Math.log(grow)) : Infinity), grow = within(far(growX) > far(growY) ? growX : growY), held = rotatePoint({ x: box.cx, y: box.cy }, { x: cx, y: cy }, -rotation);
    const side = (moved, change) => (Math.abs(change) > 1e-6 ? Math.sign(moved * change) : 0);
    const to = rotatePoint({ x: cx + (side(held.x - cx, toX - width) * width * (grow - 1)) / 2, y: cy + (side(held.y - cy, toY - height) * height * (grow - 1)) / 2 }, { x: cx, y: cy }, rotation);
    return { ...shape, cx: to.x, cy: to.y, width: width * grow, height: height * grow };
  },
  render(ctx, shape) {
    const { w, h } = STICKERS[shape.art], scale = shape.width / w;
    ctx.save(); ctx.translate(shape.cx, shape.cy); ctx.rotate(shape.rotation); ctx.scale(scale, scale); ctx.translate(-w / 2, -h / 2); ctx.lineCap = ctx.lineJoin = "round";
    ctx.save(); ctx.shadowColor = "rgba(10, 6, 52, .28)"; ctx.shadowBlur = 5; ctx.shadowOffsetY = 2; ctx.strokeStyle = "#fff";
    for (const { path, width = 0 } of pathsOf(shape.art)) { ctx.lineWidth = EDGE + width; ctx.stroke(path); }
    ctx.restore();
    for (const { path, fill, stroke, width, dash } of pathsOf(shape.art)) {
      if (!stroke) { ctx.fillStyle = fill; ctx.fill(path); continue; }
      ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.lineCap = dash ? "butt" : "round"; ctx.setLineDash(dash ?? []); ctx.stroke(path); ctx.setLineDash([]);
    }
    ctx.restore();
  },
  validate: (raw) => !!raw && raw.type === "sticker" && !!STICKERS[raw.art] && [raw.cx, raw.cy, raw.width, raw.height, raw.rotation].every(Number.isFinite),
});
export const createSticker = (art, { x, y, width = 220, turn = 0 }) => ({ id: generateShapeId(), type: "sticker", style: {}, art, cx: x, cy: y, width, height: (width * STICKERS[art].h) / STICKERS[art].w, rotation: normal(turn * DEGREE) });

/** doodl's text with an edge around its letters, as a sticker has one, so that it is read on any picture: white, or coal around light letters. */
const LIGHT = new Set(["White", "Yellow", "Orange", "Green"]);
const edgeOf = (fill) => (LIGHT.has(INKS.find(({ color }) => color === fill)?.name) ? INKS.at(-1).color : "#ffffff");
const letterShape = defineShape({
  ...textShape,
  render(ctx, shape, view) {
    const edge = edgeOf(shape.style.fill);
    textShape.render(ctx, { ...shape, style: { fill: edge, stroke: edge, strokeWidth: shape.fontSize * 0.17, strokeLineJoin: "round" } }, view); textShape.render(ctx, shape, view);
  },
});

export const schema = createSchema([freehandShape, stickerShape, letterShape]);

/* ---------- text ---------- */
const ruler = document.createElement("canvas").getContext("2d");
export const measure = { measureWidth(text, font) { ruler.font = font; return ruler.measureText(text).width; } };
export const write = ({ text, ink, x, y, size, wrap = 0, turn = 0 }) => createText({ text, x, y, fontSize: size, fontFamily: HAND, fontWeight: 600, lineHeight: 1.15, textAlign: "left", ...(wrap && { maxWidth: wrap }), rotation: normal(turn * DEGREE), style: { fill: INKS[ink].color, stroke: "none" } });
/** Words are as wide as their letters, so a card that has some waits for the font (a moment at most). */
export async function lettersFor(things) {
  const text = things.map((thing) => thing.text ?? "").join(""); if (!text) return;
  try { await Promise.race([document.fonts.load(`600 40px ${HAND}`, text), new Promise((done) => setTimeout(done, 2500))]); } catch { /* then in the letters that are there */ }
}

/* ---------- between a shape and a link ---------- */
export const look = (ink, size) => ({ stroke: INKS[ink].color, strokeWidth: SIZES[size].width, strokeLineCap: "round", strokeLineJoin: "round", fill: "none" });
/** (A signature has one pen: coal, and wide enough for the small place it stands in.) */
export const SIGN_INK = 6;
const signLook = { ...look(SIGN_INK, 1), strokeWidth: 26 };
export { signLook };
const inkOf = (color) => INKS.findIndex((ink) => ink.color === color);

export const toShape = (thing) => {
  if ("art" in thing) return STICKERS[thing.art] ? createSticker(thing.art, thing) : undefined;
  if ("text" in thing) return write(thing);
  const { ink, size, points, pressures } = thing;
  return createFreehand({ points, closed: false, ...(pressures && { pressures }), style: look(ink, size) });
};
/** The shapes of these things, from the lowest up. A sticker of a newer page is left out. */
export const toShapes = (things) => things.map(toShape).filter(Boolean);
export const toSign = ({ points, pressures }) => createFreehand({ points, closed: false, ...(pressures && { pressures }), style: signLook });

export function toThing(shape) {
  if (shape.type === "sticker") return { art: shape.art, x: shape.cx, y: shape.cy, width: shape.width, turn: shape.rotation / DEGREE };
  if (shape.type === "text") return { text: shape.text, ink: inkOf(shape.style.fill), x: shape.x, y: shape.y, size: shape.fontSize, wrap: shape.maxWidth ?? 0, turn: (shape.rotation ?? 0) / DEGREE };
  const { points, pressures, style } = shape;
  return { ink: inkOf(style.stroke), size: Math.max(0, SIZES.findIndex(({ width }) => width === style.strokeWidth)), points, pressures };
}

/** Paint shapes on a canvas of any size, `width` units wide. */
export function paint(on, shapes, width = SIDE) {
  const ctx = on.getContext("2d"); ctx.clearRect(0, 0, on.width, on.height);
  paintShapes(ctx, schema, shapes, { scale: on.width / width, measure });
}
