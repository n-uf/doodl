import type {
  ActiveEffect,
  BaseShape,
  Bounds,
  DocumentPlugin,
  DoodlDocument,
  EffectAnimation,
  EffectLayerItem,
  EffectsController,
  EffectsOptions,
  EffectTarget,
  ModelSchema,
  PageId,
  PingOptions,
  Point,
} from "../contracts";
import type { RepaintSource } from "../kernel/view-signal";
import { isStill } from "./motion";

/** For an animation that names none. (Said here and not taken from `ping`, which would then be in every bundle.) */
const DEFAULT_DURATION = 1200;
const DEFAULT_COLOR = [59, 130, 246] as const;

/** What an animation that paints a page as a whole has between two frames. */
interface Layer {
  readonly state: Record<string, unknown>;
  /** When it was painted last. */
  readonly last: number;
  /** What the caller of its last targets said, for the frames after them. */
  readonly reducedMotion?: boolean;
}
/** A host's animation can be a function, its `render`: one without a length and colours of its own. */
type Animations = Readonly<Record<string, EffectAnimation | (NonNullable<EffectAnimation["render"]> & { readonly [name in keyof EffectAnimation]?: undefined })>>;

/** Nobody painted the page for so many milliseconds: what a layer kept is of no use, and it begins anew. */
const STALE = 1000;

const isOver = ({ startTime, duration }: ActiveEffect, now: number): boolean => !(now < startTime + duration);

function createController<TShape extends BaseShape>(
  doc: DoodlDocument<TShape, ModelSchema<TShape>>,
  defaultType: string,
  animations: Animations
): EffectsController & RepaintSource {
  /** One per shape or place: a new one begins in the place of the old. */
  const active = new Map<string, ActiveEffect>();
  /** Those that `stagger` puts off. */
  const queued = new WeakSet<ActiveEffect>();
  /** By page and animation, from the first frame to the last. */
  const layers = new Map<string, Layer>();
  /** The views. */
  const listeners = new Set<(pageId: PageId) => void>();

  /** Has the page's views paint. */
  const wake = (pageId: PageId): void => {
    for (const listener of listeners) listener(pageId);
  };
  const prune = (now: number): void => {
    for (const [key, effect] of active) if (isOver(effect, now)) active.delete(key);
  };
  /** Where a target is now. A shape can be gone or on another page. */
  const boundsOf = ({ shapeId, bounds }: EffectTarget, pageId: PageId): Bounds | undefined => {
    const shape = shapeId !== undefined && doc.getPageOf(shapeId) === pageId && doc.getShape(shapeId);
    return shape ? doc.schema.bounds(shape) : bounds;
  };
  const start = (
    targets: EffectTarget[],
    pageId: PageId,
    { type = defaultType, duration, color, fill, stagger = 0, order, reducedMotion }: PingOptions = {}
  ): void => {
    const name = [type, defaultType, ...Object.keys(animations)].find((candidate) => Object.hasOwn(animations, candidate));
    if (!targets.length || name === undefined) return;
    const now = performance.now();
    prune(now);
    const own = animations[name]!;
    // (a shape that is not there yet is the last)
    const placeOf = (target: EffectTarget): Point => boundsOf(target, pageId) ?? { x: 0, y: Infinity };
    if (order === "reading") {
      targets.sort((one, other) => {
        const [a, b] = [placeOf(one), placeOf(other)];
        return a.y - b.y || a.x - b.x;
      });
    }
    let startTime = now;
    // (the target as JSON, so that no id of a shape is that of a place)
    for (const [key, target] of new Map(targets.map((one) => [JSON.stringify(one.shapeId ?? [pageId, one.bounds]), one]))) {
      const effect: ActiveEffect = {
        ...target,
        pageId,
        type: name,
        startTime,
        duration: duration ?? own.duration ?? DEFAULT_DURATION,
        color: color ?? own.color ?? DEFAULT_COLOR,
        fill: fill ?? own.fill,
        reducedMotion,
      };
      active.set(key, effect);
      if (startTime > now) queued.add(effect);
      startTime += stagger;
    }
    wake(pageId);
  };

  return {
    onRepaint(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    ping: (shapeIds, ...how) => start([shapeIds].flat().map((shapeId) => ({ kind: "shape", shapeId })), ...how),
    pingBounds: (places, ...how) => start([places].flat().map(({ x, y, width, height }) => ({ kind: "bounds", bounds: { x, y, width, height } })), ...how),
    clear(shapeId) {
      if (shapeId === undefined) layers.clear();
      const cleared = [...active].filter(([, effect]) => shapeId === undefined || effect.shapeId === shapeId);
      for (const [key] of cleared) active.delete(key);
      for (const pageId of new Set(cleared.map(([, effect]) => effect.pageId))) wake(pageId);
    },
    getActive(pageId) {
      prune(performance.now());
      return [...active.values()].filter((effect) => effect.pageId === pageId);
    },
    paint(ctx, pageId, now, scale, givenSize) {
      prune(now);
      let isRunning = false;
      const shown: (ActiveEffect & EffectLayerItem)[] = [];
      for (const [targetKey, effect] of active) {
        const { startTime } = effect;
        const bounds = effect.pageId === pageId && boundsOf(effect, pageId);
        if (!bounds) continue;
        isRunning = true;
        if (now < startTime && queued.has(effect)) continue;
        // (a frame's time can be a little before the call that started the animation)
        const t = Math.max(0, (now - startTime) / effect.duration);
        shown.push({ ...effect, id: targetKey + startTime, targetKey, bounds, t } as ActiveEffect & EffectLayerItem);
      }

      for (const [type, { renderLayer }] of Object.entries(animations)) {
        const key = `${pageId}\0${type}`;
        const items = shown.filter((item) => item.type === type);
        let layer = layers.get(key);
        // (a view that went away in the middle and comes back shows no rest of it)
        if (layer && now - layer.last > STALE) {
          layers.delete(key);
          layer = undefined;
        }
        if (!renderLayer || !(layer || items.length)) continue;
        const { state, last } = layer ?? { state: {}, last: now };
        const { reducedMotion } = items[0] ?? layer!;
        const pageSize = givenSize ?? doc.getPageSize(pageId) ?? { width: ctx.canvas.width / scale, height: ctx.canvas.height / scale };
        const dt = Math.min(Math.max(now - last, 0), 100);
        ctx.save();
        const isKept = renderLayer(ctx, { pageId, pageSize, items, scale, now, dt, reducedMotion: isStill({ reducedMotion }), state });
        ctx.restore();
        if (isKept || items.length) {
          isRunning = true;
          layers.set(key, { state, last: now, reducedMotion });
        } else layers.delete(key);
      }

      for (const { type, t, bounds, color, fill, reducedMotion } of shown) {
        const own = animations[type]!;
        ctx.save();
        (typeof own === "function" ? own : own.render)?.(ctx, { t, bounds, color, fill, scale, reducedMotion });
        ctx.restore();
      }
      return isRunning;
    },
  };
}

/**
 * As `effectsPlugin`, with none but the animations it is given: `createEffects({ animations: { ping } })`. A bundle then
 * has no other. A type that is not among them plays the default one, or the first where that is not among them either;
 * without any animation nothing plays.
 */
export const createEffects = ({ defaultType = "ping", animations }: EffectsOptions = {}): DocumentPlugin => ({
  name: "effects",
  attach(doc) {
    const effects = createController(doc, defaultType, { ...(animations as Animations) });
    return { effects, detach: () => effects.clear() };
  },
});
