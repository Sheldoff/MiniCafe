import { identityByHash } from "./auth.js";

export class LiveOrders {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/presence") {
      const grouped = url.searchParams.has("grouped");
      const devices = new Map();
      const network = request.headers.get("X-Presence-Network");
      await Promise.all(
        this.state.getWebSockets().map(async (socket) => {
          if (socket.readyState !== 1) return;
          const entry = socket.deserializeAttachment();
          if (!grouped && network && entry?.network !== network) return;
          const user = await identityByHash(entry?.session || entry, this.env);
          if (!user) return;
          const name =
            user.id === this.env.PRESENCE_ALIK_ID ||
            /^(алік|алик|alik)$/i.test(user.name.split(/\s+/)[0])
              ? "Алік"
              : user.name;
          const id = user.id + ":" + (entry?.device || entry);
          devices.set(id, {
            display: { name, kind: entry?.kind || "desktop" },
            network: entry?.network || id,
          });
        }),
      );
      const sorted = [...devices.values()].sort((a, b) => a.display.name.localeCompare(b.display.name, "uk"));
      if (!grouped) return Response.json(sorted.map(({ display }) => display));
      const groups = new Map();
      for (const entry of sorted) {
        if (!groups.has(entry.network)) groups.set(entry.network, []);
        groups.get(entry.network).push(entry.display);
      }
      return Response.json(
        [...groups].sort(([a], [b]) => Number(b === network) - Number(a === network)).map(([, members]) => members),
      );
    }
    if (request.method === "POST") {
      await Promise.allSettled(
        this.state.getWebSockets().map(async (socket) => {
          const entry = socket.deserializeAttachment();
          const user = await identityByHash(entry?.session || entry, this.env);
          if (user) socket.send("orders-changed");
          else socket.close(1008, "Session expired");
        }),
      );
      return new Response(null, { status: 204 });
    }

    const { 0: client, 1: server } = new WebSocketPair();
    server.serializeAttachment({
      session: request.headers.get("X-Session-Hash"),
      kind: request.headers.get("X-Device-Kind"),
      network: request.headers.get("X-Presence-Network"),
      device: new URL(request.url).searchParams.get("device") || crypto.randomUUID(),
    });
    this.state.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketClose(socket, code) {
    if (code === 1006) socket.close();
    else socket.close(code);
  }
}
