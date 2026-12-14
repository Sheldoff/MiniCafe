(() => {
  if (typeof WebSocket !== "function") return;

  const status = document.querySelector("#connection");
  let device = crypto.randomUUID();
  try {
    device = localStorage.getItem("minicafe-presence-device") || device;
    localStorage.setItem("minicafe-presence-device", device);
  } catch {}

  const presence = document.createElement("button");
  presence.type = "button";
  presence.className = "presence-trigger";
  presence.setAttribute("aria-label", "Хто зараз онлайн");
  status.before(presence);
  presence.appendChild(status);
  presence.insertAdjacentHTML("beforeend",
    '<svg class="connection-cloud-icon" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M2 8.5a16 16 0 0 1 20 0M5.5 12a10.5 10.5 0 0 1 13 0M9 15.5a5 5 0 0 1 6 0"/><circle cx="12" cy="19" r="1" fill="currentColor" stroke="none"/></svg>');

  presence.addEventListener("click", async (event) => {
    event.stopPropagation();
    closeOrderDialog(true);
    const box = document.createElement("div");
    box.id = "orderDialog";
    box.className = "order-dialog";
    box.innerHTML = '<section class="order-dialog-card" role="dialog" aria-modal="true" aria-label="Хто онлайн"><h2>Хто онлайн</h2><ul class="presence-list" aria-live="polite"><li>Завантаження…</li></ul><button type="button" onclick="closeOrderDialog()">Закрити</button></section>';
    document.body.appendChild(box);
    openOrderDialog(box);
    box.querySelector("button").focus();
    const list = box.querySelector("ul");
    try {
      const response = await fetch("/api/live-staff?grouped=1", { cache: "no-store" });
      if (!response.ok) throw Error();
      const groups = await response.json();
      const icons = {
        phone: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>',
        tablet: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M11 18h2"/>',
        desktop: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M12 17v4m-4 0h8"/>',
      };
      list.innerHTML = groups.map((members) => {
        const items = members.map(({ name, kind }) =>
          '<li><svg width="18" height="18" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">' + (icons[kind] || icons.desktop) + '</svg> ' + esc(name) + '</li>'
        ).join("");
        const label = members.length > 1 ? "Спільна мережа" : "Окремий пристрій";
        return '<li class="presence-network"><ul aria-label="' + label + '">' + items + '</ul></li>';
      }).join("") || "<li>Немає підключених пристроїв</li>";
    } catch {
      list.textContent = "Не вдалося завантажити список";
    }
  });

  let socket, retryTimer, probeTimer, retryDelay = 1000;

  function showLive(active) {
    status.classList.toggle("connection-cloud-live", active);
    if (active) status.title = "Миттєва онлайн-синхронізація";
    else status.removeAttribute("title");
  }

  async function updateIndicator(current) {
    try {
      const response = await fetch("/api/live-staff?network=1", { cache: "no-store" });
      const count = response.ok ? (await response.json()).length : 0;
      if (socket === current) showLive(count >= 2);
    } catch {
      if (socket === current) showLive(false);
    }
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
    url.searchParams.set("device", device);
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
        updateIndicator(current);
        retryDelay = 1000;
        probeTimer = setTimeout(() => probe(current), 15000);
      } else if (data === "orders-changed") {
        refresh(true);
      }
    });
    current.addEventListener("error", () => reconnect(current));
    current.addEventListener("close", ({ code }) => reconnect(current, code));
  }

  window.addEventListener("online", () => {
    status.classList.remove("network-offline");
    connect();
  });
  window.addEventListener("offline", () => {
    status.classList.add("network-offline");
    disconnect();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) disconnect();
    else connect();
  });
  connect();
})();
