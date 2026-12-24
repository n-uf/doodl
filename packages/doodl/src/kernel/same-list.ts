/** Whether two lists hold the same things in the same order. (Internal.) */
export const isSameList = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((item, i) => item === b[i]);
