/** Definitions, models or painters by their shape type. Two of one type are an error. (Internal.) */
export function indexByType<TPart extends { readonly type: string }>(parts: readonly TPart[]): ReadonlyMap<string, TPart> {
  const byType = new Map<string, TPart>();
  for (const part of parts) {
    if (byType.has(part.type)) throw new Error(`doodl: two definitions of the shape type "${part.type}"`);
    byType.set(part.type, part);
  }
  return byType;
}
