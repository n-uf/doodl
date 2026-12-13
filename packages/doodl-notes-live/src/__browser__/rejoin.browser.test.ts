/**
 * The real connection, over relays on this machine: someone whose page said it may go, and stayed (a mail link, a
 * download), is with everyone again a moment later. In a group of three, the one whose connection name sorts highest was
 * shut out by the library's `scale()` until they reloaded (review r13).
 */

import { afterEach, expect, inject, it } from "vitest";
import type { enter } from "./person";

declare module "vitest" {
  export interface ProvidedContext {
    relays: string[];
  }
}

type Person = ReturnType<typeof enter> & { name: string; window: Window };
const frames: HTMLIFrameElement[] = [];
const people: Person[] = [];
afterEach(() => {
  for (const { room } of people.splice(0)) room.leave();
  for (const frame of frames.splice(0)) frame.remove();
});

const random = (): string => Math.random().toString(36).slice(2);

async function person(key: { id: string; key: string }): Promise<Person> {
  const frame = document.createElement("iframe");
  frames.push(frame);
  document.body.append(frame);
  const window = frame.contentWindow!;
  const script = window.document.createElement("script");
  script.type = "module";
  script.textContent = `window.person = import("${new URL("./person.ts", import.meta.url).pathname}");`;
  window.document.head.append(script);
  // (A module script runs a moment later.)
  const loaded = window as unknown as { person?: Promise<{ enter: typeof enter }> };
  while (!loaded.person) await new Promise((done) => setTimeout(done, 10));
  const { enter: join } = await loaded.person;
  const made = join(inject("relays"), key);
  const one = { ...made, name: await made.room.self(), window };
  people.push(one);
  return one;
}

const until = async (check: () => boolean, ms: number): Promise<number> => {
  const from = Date.now();
  while (!check()) {
    if (Date.now() - from > ms) throw new Error(`not within ${ms} ms: ${people.map(({ name, peers }) => `${name.slice(0, 4)} sees ${peers.size}`).join(", ")}`);
    await new Promise((done) => setTimeout(done, 50));
  }
  return Date.now() - from;
};
const together = (): boolean => people.every(({ name, peers }) => people.every((other) => other.name === name || peers.has(other.name)));

it("in a group of three, the one whose connection name sorts highest comes back after a mail link, twice", async () => {
  const key = { id: random(), key: random() };
  for (let i = 0; i < 3; i++) await person(key);
  await until(together, 20_000);
  const [highest] = [...people].sort((a, b) => (a.name < b.name ? 1 : -1));
  for (let time = 0; time < 2; time++) {
    // (As soon after connecting as the review saw it fail: three seconds.)
    await new Promise((done) => setTimeout(done, 3000));
    highest!.window.dispatchEvent(new Event("beforeunload"));
    await until(() => highest!.peers.size === 0, 2000);
    await until(together, 12_000);
  }
}, 60_000);
