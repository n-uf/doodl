// For the browser tests: three local relays (see `relay.mjs`), so that the real library connects without the network.
// A test reads their addresses with `inject("relays")`.
import { startRelay } from "./relay.mjs";

export default async function setup({ provide }) {
  const relays = await Promise.all([20, 60, 100].map((delay) => startRelay({ delay })));
  provide("relays", relays.map(({ url }) => url));
  return () => Promise.all(relays.map((relay) => relay.close()));
}
