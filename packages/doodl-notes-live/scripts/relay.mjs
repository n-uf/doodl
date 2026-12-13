// A small Nostr relay on this machine, for tests and scripts that should not need the public ones. It passes on what the
// library sends to whoever asked for that topic, and keeps nothing. `delay`: how long each message takes, in ms.
//
//   const relay = await startRelay();  // relay.url: ws://127.0.0.1:<port>
//   await relay.close();
import { WebSocketServer } from "ws";

export async function startRelay({ delay = 0 } = {}) {
  const server = new WebSocketServer({ host: "127.0.0.1", port: 0 });
  await new Promise((done) => server.once("listening", done));
  server.on("connection", (socket) => {
    const asked = new Map();
    socket.on("error", () => undefined);
    socket.on("message", (raw) => {
      let type, id, rest;
      try {
        [type, id, ...rest] = JSON.parse(String(raw));
      } catch {
        return;
      }
      if (type === "REQ") {
        asked.set(id, rest);
        socket.send(JSON.stringify(["EOSE", id]));
      } else if (type === "CLOSE") asked.delete(id);
      else if (type === "EVENT" && id && Array.isArray(id.tags)) {
        socket.send(JSON.stringify(["OK", id.id, true, ""]));
        const topics = id.tags.filter(([name]) => name === "x").map(([, topic]) => topic);
        setTimeout(() => {
          for (const other of server.clients) {
            for (const [sub, filters] of other.asked ?? []) {
              const wanted = filters.some((filter) => (!filter.kinds || filter.kinds.includes(id.kind)) && (filter["#x"] ?? []).some((topic) => topics.includes(topic)));
              if (wanted) other.send(JSON.stringify(["EVENT", sub, id]));
            }
          }
        }, delay);
      }
    });
    socket.asked = asked;
  });
  return {
    url: `ws://127.0.0.1:${server.address().port}`,
    close: () =>
      new Promise((done) => {
        for (const socket of server.clients) socket.terminate();
        server.close(() => done());
      }),
  };
}
