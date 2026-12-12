import { identityByHash } from "./auth.js";

export class LiveOrders {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request) {
    if (request.method === "POST") {
      await Promise.allSettled(
        this.state.getWebSockets().map(async (socket) => {
          const user = await identityByHash(socket.deserializeAttachment(), this.env);
          if (user) socket.send("orders-changed");
          else socket.close(1008, "Session expired");
        }),
      );
      return new Response(null, { status: 204 });
    }

    const { 0: client, 1: server } = new WebSocketPair();
    server.serializeAttachment(request.headers.get("X-Session-Hash"));
    this.state.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketClose(socket, code) {
    if (code === 1006) socket.close();
    else socket.close(code);
  }
}
