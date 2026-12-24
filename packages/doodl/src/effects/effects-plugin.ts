import type { ActiveEffect, BaseShape, DocumentPlugin, DoodlDocument, EffectAnimation, EffectsController, EffectsOptions, PageId, ShapeId } from "../contracts";
import type { RepaintSource } from "../kernel/view-signal";
import { locateFlash, ping, pulse } from "./animations";

const isOver = ({ startTime, duration }: ActiveEffect, now: number): boolean => !(now < startTime + duration);

function createController<TShape extends BaseShape>(
  doc: DoodlDocument<TShape>,
  defaultType: string,
  animations: Readonly<Record<string, EffectAnimation>>
): EffectsController & RepaintSource {
  /** One per shape: a new one begins in the place of the old. */
  const active = new Map<ShapeId, ActiveEffect>();
  /** The views. */
  const listeners = new Set<(pageId: PageId) => void>();

  /** Has the page's views paint. */
  const wake = (pageId: PageId): void => {
    for (const listener of listeners) listener(pageId);
  };
  const prune = (now: number): void => {
    for (const [id, effect] of active) if (isOver(effect, now)) active.delete(id);
  };

  return {
    onRepaint(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    ping(shapeId, pageId, { type = defaultType, duration, color } = {}) {
      const now = performance.now();
      prune(now);
      const name = [type, defaultType].find((candidate) => Object.hasOwn(animations, candidate)) ?? "ping";
      const animation = animations[name]!;
      active.set(shapeId, {
        shapeId,
        pageId,
        type: name,
        startTime: now,
        duration: duration ?? animation.duration,
        color: color ?? animation.color,
      });
      wake(pageId);
    },
    clear(shapeId) {
      const cleared = [...active.values()].filter((effect) => shapeId === undefined || effect.shapeId === shapeId);
      for (const effect of cleared) active.delete(effect.shapeId);
      for (const pageId of new Set(cleared.map((effect) => effect.pageId))) wake(pageId);
    },
    getActive(pageId) {
      prune(performance.now());
      return [...active.values()].filter((effect) => effect.pageId === pageId);
    },
    paint(ctx, pageId, now, scale) {
      prune(now);
      let isRunning = false;
      for (const effect of active.values()) {
        const shape = effect.pageId === pageId && doc.getPageOf(effect.shapeId) === pageId && doc.getShape(effect.shapeId);
        if (!shape) continue;
        isRunning = true;
        ctx.save();
        animations[effect.type]!.render(ctx, {
          // (a frame's time can be a little before the call that started the animation)
          t: Math.max(0, (now - effect.startTime) / effect.duration),
          bounds: doc.schema.bounds(shape),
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
 * Animations that show where a shape is, for `createDocument({ plugins })` and `doc.locate(id, { ping: true })`.
 * A type that is not known plays the default one.
 */
export const effectsPlugin = ({ defaultType = "ping", animations }: EffectsOptions = {}): DocumentPlugin => ({
  name: "effects",
  attach(doc) {
    const effects = createController(doc, defaultType, { ping, locateFlash, pulse, ...animations });
    return { effects, detach: () => effects.clear() };
  },
});
