import type {
  ActiveEffect,
  BaseShape,
  DocumentPlugin,
  DoodlDocument,
  EffectAnimation,
  EffectsController,
  EffectsOptions,
  EffectTarget,
  PageId,
  PingOptions,
} from "../contracts";
import type { RepaintSource } from "../kernel/view-signal";
import { locateFlash, ping, pulse } from "./animations";

const isOver = ({ startTime, duration }: ActiveEffect, now: number): boolean => !(now < startTime + duration);

function createController<TShape extends BaseShape>(
  doc: DoodlDocument<TShape>,
  defaultType: string,
  animations: Readonly<Record<string, EffectAnimation>>
): EffectsController & RepaintSource {
  /** One per shape or place: a new one begins in the place of the old. */
  const active = new Map<string, ActiveEffect>();
  /** The views. */
  const listeners = new Set<(pageId: PageId) => void>();

  /** Has the page's views paint. */
  const wake = (pageId: PageId): void => {
    for (const listener of listeners) listener(pageId);
  };
  const prune = (now: number): void => {
    for (const [key, effect] of active) if (isOver(effect, now)) active.delete(key);
  };
  /** `key`: the target as JSON, so that no id of a shape is that of a place. */
  const start = (key: string, target: EffectTarget, pageId: PageId, { type = defaultType, duration, color }: PingOptions = {}): void => {
    const now = performance.now();
    prune(now);
    const name = [type, defaultType].find((candidate) => Object.hasOwn(animations, candidate)) ?? "ping";
    const animation = animations[name]!;
    active.set(key, { ...target, pageId, type: name, startTime: now, duration: duration ?? animation.duration, color: color ?? animation.color });
    wake(pageId);
  };

  return {
    onRepaint(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    ping: (shapeId, pageId, options) => start(JSON.stringify(shapeId), { kind: "shape", shapeId }, pageId, options),
    pingBounds({ x, y, width, height }, pageId, options) {
      start(JSON.stringify([pageId, x, y, width, height]), { kind: "bounds", bounds: { x, y, width, height } }, pageId, options);
    },
    clear(shapeId) {
      const cleared = [...active].filter(([, effect]) => shapeId === undefined || effect.shapeId === shapeId);
      for (const [key] of cleared) active.delete(key);
      for (const pageId of new Set(cleared.map(([, effect]) => effect.pageId))) wake(pageId);
    },
    getActive(pageId) {
      prune(performance.now());
      return [...active.values()].filter((effect) => effect.pageId === pageId);
    },
    paint(ctx, pageId, now, scale) {
      prune(now);
      let isRunning = false;
      for (const effect of active.values()) {
        if (effect.pageId !== pageId) continue;
        // (a shape can be gone or on another page by now)
        const shape = effect.kind === "shape" && doc.getPageOf(effect.shapeId) === pageId && doc.getShape(effect.shapeId);
        const bounds = shape ? doc.schema.bounds(shape) : effect.bounds;
        if (!bounds) continue;
        isRunning = true;
        ctx.save();
        animations[effect.type]!.render(ctx, {
          // (a frame's time can be a little before the call that started the animation)
          t: Math.max(0, (now - effect.startTime) / effect.duration),
          bounds,
          color: effect.color,
          scale,
        });
        ctx.restore();
      }
      return isRunning;
    },
  };
}

/**
 * Animations that show where a shape is, for `createDocument({ plugins })` and `doc.locate(id, { ping: true })`, or
 * where anything else is on a page: `doc.effects.pingBounds(bounds, pageId)`.
 * A type that is not known plays the default one.
 */
export const effectsPlugin = ({ defaultType = "ping", animations }: EffectsOptions = {}): DocumentPlugin => ({
  name: "effects",
  attach(doc) {
    const effects = createController(doc, defaultType, { ping, locateFlash, pulse, ...animations });
    return { effects, detach: () => effects.clear() };
  },
});
