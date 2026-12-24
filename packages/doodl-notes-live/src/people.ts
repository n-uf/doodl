/**
 * Who is in a session: what each browser says of its person, and how they are told apart. Pure data.
 *
 * "Host" is who started it. The session does not depend on them: everyone holds all the notes, so it goes on when the
 * host leaves, for as long as somebody is there. What only they can do is remove someone. Their browser proves that it is
 * the host's (see `makeRoom` in `memory.ts`); all else here is what someone typed, or what their browser says.
 */

export interface Person {
  /** Stays the same over a reload (the connection's own name for a browser does not). */
  id: string;
  name: string;
  /** An index in `PEOPLE_COLORS`. */
  color: number;
  /** Never taken from a message: only a proof makes it true for someone else. */
  host: boolean;
  /** When they joined, by their own clock: it only decides who keeps a colour or a guest's number that two people have. */
  since: number;
  /** The page is not in front of them. */
  away: boolean;
}

export const MAX_NAME_CHARS = 40;

/** Each carries white letters at 4.5:1 or more. */
export const PEOPLE_COLORS = ["#2f5bea", "#c2410c", "#15803d", "#9333ea", "#be185d", "#0e7490", "#a16207", "#4b5563"] as const;

/** A name as it is shown. */
export const cleanName = (raw: unknown): string => cleanLine(raw, MAX_NAME_CHARS);

/** Words from another browser as they are shown: one line, nothing that cannot be seen or turns the text, no towers of accents, not too long. */
export function cleanLine(raw: unknown, most: number): string {
  if (typeof raw !== "string") return "";
  // (U+2800 is the empty Braille pattern: a sign by its class, and nothing to see.)
  const line = raw.slice(0, most * 10).replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}⠀\s]+/gu, " ").replace(/(\p{M}{3})\p{M}+/gu, "$1").trim();
  return [...line].slice(0, most).join("").trim();
}

/** A person in a message from another browser. Undefined when it is not one. */
export function readPerson(raw: unknown): Person | undefined {
  const { id, name, color, since, away } = (raw ?? {}) as Record<string, unknown>;
  if (typeof id !== "string" || id === "" || id.length > 100 || typeof since !== "number" || !Number.isFinite(since)) return undefined;
  const known = Number.isInteger(color) && (color as number) >= 0 && (color as number) < PEOPLE_COLORS.length;
  return { id, name: cleanName(name) || "Guest", color: known ? (color as number) : 0, host: false, since, away: away === true };
}

const before = (a: Person, b: Person): number => a.since - b.since || (a.id < b.id ? -1 : 1);

/** The colour `me` should have: their own, unless someone who was there before has it and another one is free. */
export function pickColor(me: Person, others: readonly Person[]): number {
  if (!others.some((other) => other.color === me.color && before(other, me) < 0)) return me.color;
  const taken = new Set(others.map((other) => other.color));
  const free = PEOPLE_COLORS.findIndex((_, at) => !taken.has(at));
  return free < 0 ? me.color : free;
}

/** Someone who gave no name of their own. */
export const isGuest = (name: string): boolean => /^Guest(?: \d+)?$/.test(name);

/**
 * The name `me` should have. Someone who gave none is a guest with a number, the lowest that is free, and keeps it when
 * others leave. Two who took the same one at the same moment: the one who was there before keeps it.
 */
export function pickName(me: Person, others: readonly Person[]): string {
  if (!isGuest(me.name)) return me.name;
  if (me.name !== "Guest" && !others.some((other) => other.name === me.name && before(other, me) < 0)) return me.name;
  const taken = new Set(others.map((other) => other.name));
  let number = 1;
  while (taken.has(`Guest ${number}`)) number++;
  return `Guest ${number}`;
}

/**
 * What to call each of them, in the order this browser met them: two people called Ann are "Ann" and "Ann 2". (Not in the
 * order they say they joined: whoever takes another's name would say they were first. And "Host" is for the host.)
 */
export function namesOf(people: readonly Person[]): Map<Person, string> {
  const seen = new Map<string, number>();
  return new Map(
    people.map((person) => {
      const name = !person.host && /^host$/i.test(person.name) ? "Guest" : person.name;
      const same = name.normalize("NFKC").toLowerCase();
      const count = (seen.get(same) ?? 0) + 1;
      seen.set(same, count);
      return [person, count > 1 ? `${name} ${count}` : name];
    }),
  );
}

/** One or two letters for a disc. */
export function initials(name: string): string {
  const words = name.split(" ").filter(Boolean);
  const letters = words.length > 1 ? [words[0]!, words.at(-1)!] : words;
  return letters.map((word) => [...word][0]!.toLocaleUpperCase()).join("") || "?";
}
