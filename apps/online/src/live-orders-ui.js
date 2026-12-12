(() => {
  if (typeof WebSocket !== "function") return;

  const status = document.querySelector("#connection");
  let socket, retryTimer, probeTimer, retryDelay = 1000;

  function showLive(active) {
    status.classList.toggle("connection-cloud-live", active);
    if (active) status.title = "Миттєва онлайн-синхронізація";
    else status.removeAttribute("title");
  }

  function disconnect() {
    const current = socket;
    socket = null;
    clearTimeout(retryTimer);
    clearTimeout(probeTimer);
    showLive(false);
    if (current && current.readyState < WebSocket.CLOSING) current.close();
  }

  function reconnect(current, code) {
    if (socket !== current) return;
    disconnect();
    if (code === 1008 || document.hidden || !navigator.onLine) return;
    retryTimer = setTimeout(connect, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 30000);
  }

  function probe(current) {
    if (socket !== current || current.readyState !== WebSocket.OPEN) return;
    current.send("ping");
    probeTimer = setTimeout(() => reconnect(current), 5000);
  }

  function connect() {
    if (socket || document.hidden || !navigator.onLine) return;
    clearTimeout(retryTimer);
    const url = new URL("/api/live-orders", location.href);
    url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
    const current = new WebSocket(url);
    socket = current;
    probeTimer = setTimeout(() => reconnect(current), 5000);
    current.addEventListener("open", () => {
      if (socket !== current) return;
      clearTimeout(probeTimer);
      probe(current);
      refresh(true);
    });
    current.addEventListener("message", ({ data }) => {
      if (socket !== current) return;
      if (data === "pong") {
        clearTimeout(probeTimer);
        showLive(true);
        retryDelay = 1000;
        probeTimer = setTimeout(() => probe(current), 15000);
      } else if (data === "orders-changed") {
        refresh(true);
      }
    });
    current.addEventListener("error", () => reconnect(current));
    current.addEventListener("close", ({ code }) => reconnect(current, code));
  }

  window.addEventListener("online", connect);
  window.addEventListener("offline", disconnect);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) disconnect();
    else connect();
  });
  connect();
})();
