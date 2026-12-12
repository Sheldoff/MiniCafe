(() => {
  let socket, retryTimer, retryDelay = 1000;
  function connect() {
    if (socket || document.hidden || !navigator.onLine) return;
    clearTimeout(retryTimer);
    const url = new URL("/api/live-orders", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const current = new WebSocket(url);
    socket = current;
    current.addEventListener("open", () => {
      if (socket !== current) return;
      retryDelay = 1000;
      refresh(true);
    });
    current.addEventListener("message", ({ data }) => {
      if (socket === current && data === "orders-changed") refresh(true);
    });
    current.addEventListener("close", ({ code }) => {
      if (socket !== current) return;
      socket = null;
      if (code === 1008) return;
      retryTimer = setTimeout(connect, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 30000);
    });
  }

  if (typeof WebSocket !== "function") return;
  window.addEventListener("online", connect);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      connect();
      return;
    }
    clearTimeout(retryTimer);
    socket?.close();
    socket = null;
  });
  connect();
})();
