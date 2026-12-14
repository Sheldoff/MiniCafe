import { identityByHash } from "./auth.js";

export class LiveOrders {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request) {
    if (new URL(request.url).pathname === "/presence") {
      const devices = new Map();
      const network = request.headers.get("X-Presence-Network");
      await Promise.all(
        this.state.getWebSockets().map(async (socket) => {
          if (socket.readyState !== 1) return;
          const entry = socket.deserializeAttachment();
          if (network && entry?.network !== network) return;
          const user = await identityByHash(entry?.session || entry, this.env);
          if (!user) return;
          const name =
            user.id === this.env.PRESENCE_ALIK_ID ||
            /^(алік|алик|alik)$/i.test(user.name.split(/\s+/)[0])
              ? "Алік"
              : user.name;
          devices.set(user.id + ":" + (entry?.device || entry), {
            name,
            kind: entry?.kind || "desktop",
          });
        }),
      );
      return Response.json([...devices.values()].sort((a, b) => a.name.localeCompare(b.name, "uk")));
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
