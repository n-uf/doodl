/** Making a shape, and telling whether something is one. */
import type { BaseShape, ShapeInit, ShapeStyle } from "../../contracts";
import { normalizeAngle } from "../../kernel/geometry";
import { generateShapeId } from "../../kernel/ids";
import { DEFAULT_STYLE } from "../../kernel/styles";

export const isNumber = (value: unknown): value is number => Number.isFinite(value);

export const isPoint = (value: unknown): boolean => {
  const { x, y } = (value ?? {}) as { readonly x?: unknown; readonly y?: unknown };
  return isNumber(x) && isNumber(y);
};

/** Whether `raw` has the type, an id and a style, all `numbers`, and is `true` for `isOwn`. */
export function isShape<TShape extends BaseShape>(raw: unknown, type: TShape["type"], numbers: readonly (keyof TShape)[], isOwn?: (shape: TShape) => boolean): boolean {
  const shape = raw as TShape | null | undefined;
  return (
    shape?.type === type &&
    !!shape.id &&
    typeof shape.id === "string" &&
    !!shape.style &&
    typeof shape.style === "object" &&
    numbers.every((name) => isNumber(shape[name])) &&
    isNumber((shape as { readonly rotation?: number }).rotation ?? 0) &&
    (!isOwn || isOwn(shape))
  );
}

/** The shape of an `init`, with what it leaves out. */
export function makeShape<TShape extends BaseShape>(type: TShape["type"], init: ShapeInit<TShape>, style: ShapeStyle = DEFAULT_STYLE): TShape {
  const { rotation } = init as { readonly rotation?: number };
  return {
    ...init,
    id: init.id ?? generateShapeId(),
    type,
    style: init.style ?? style,
    ...(rotation !== undefined && { rotation: normalizeAngle(rotation) }),
  } as unknown as TShape;
}
