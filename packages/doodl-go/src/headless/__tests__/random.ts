/** Random cases that are the same in every run: a failure names its seed. */
export interface Random {
  /** From 0 up to and without 1. */
  next(): number;
  /** A whole number from `min` to `max`, both included. */
  int(min: number, max: number): number;
  chance(part: number): boolean;
  pick<T>(list: readonly T[]): T;
  /** Some of a list, in its order. */
  some<T>(list: readonly T[], part?: number): T[];
  shuffle<T>(list: readonly T[]): T[];
}

export function createRandom(seed: number): Random {
  let state = seed * 0x9e3779b1;
  // (mulberry32)
  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const random: Random = {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    chance: (part) => next() < part,
    pick: (list) => list[random.int(0, list.length - 1)]!,
    some: (list, part = 0.5) => list.filter(() => next() < part),
    shuffle: (list) => list.map((item) => ({ item, at: next() })).sort((a, b) => a.at - b.at).map(({ item }) => item),
  };
  return random;
}

/** Runs a property on `count` cases. */
export function forAll(count: number, check: (random: Random, seed: number) => void): void {
  for (let seed = 1; seed <= count; seed++) {
    try {
      check(createRandom(seed), seed);
    } catch (error) {
      if (error instanceof Error) error.message = `(seed ${seed}) ${error.message}`;
      throw error;
    }
  }
}
