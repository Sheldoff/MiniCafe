import assert from "node:assert/strict";
import { once } from "node:events";
import WebSocket from "ws";

const base = process.env.CAFE_CLOUD_TEST_URL || "http://127.0.0.1:8791";
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base))
  throw Error("Local test URL required");

const cookie = (digit) => "__Host-minicafe_session=" + digit.repeat(64);
const connect = (digit, origin = base) =>
  new WebSocket(base.replace(/^http:/, "ws:") + "/api/live-orders", {
    handshakeTimeout: 5000,
    headers: { Origin: origin, ...(digit ? { Cookie: cookie(digit) } : {}) },
  });

async function rejected(digit, origin) {
  const socket = connect(digit, origin);
  try {
    const [, response] = await once(socket, "unexpected-response");
    response.resume();
    return response.statusCode;
  } finally {
    socket.on("error", () => {});
    socket.terminate();
  }
}

assert.equal(await rejected(null), 401);
assert.equal(await rejected("4", "https://example.invalid"), 403);

async function api(path, digit, body) {
  const response = await fetch(base + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Cookie: cookie(digit),
      Origin: base,
      "X-CSRF-Token": "2".repeat(64),
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  assert.equal(response.status, 200, JSON.stringify(data));
  return data;
}

const cashier = connect("3");
const bar = connect("4");
const secondCashier = connect("3");
try {
  await Promise.all([once(cashier, "open"), once(bar, "open"), once(secondCashier, "open")]);
  const staff = await api("live-staff", "4");
  assert.equal(staff.length, 3);
  assert.ok(staff.every(({kind}) => kind === "desktop"));
  const grouped = await api("live-staff?grouped=1", "4");
  assert.deepEqual(grouped, [staff]);
  const pong = once(cashier, "message", { signal: AbortSignal.timeout(5000) });
  cashier.send("ping");
  assert.equal(String((await pong)[0]), "pong");
  const state = await api("state", "3");
  const drink = state.products.find((p) => p.route === "bar" && p.active);
  const arrived = once(bar, "message", { signal: AbortSignal.timeout(5000) });
  const order = await api("order", "3", {
    request: crypto.randomUUID(),
    guest: "Local WebSocket test",
    cash_given: drink.price,
    card_amount: 0,
    items: [{ id: drink.id, qty: 1 }],
  });
  assert.equal(String((await arrived)[0]), "orders-changed");
  assert.ok((await api("state", "4")).orders.some((o) => o.id === order.id));
  const detail = await api("visitor/details?name=Local%20WebSocket%20test", "1");
  assert.ok(detail.orders.some((o) => o.items.some((i) => i.name === drink.name)));
  const issued = once(cashier, "message", { signal: AbortSignal.timeout(5000) });
  await api("issue", "4", { id: order.id, route: "bar" });
  assert.equal(String((await issued)[0]), "orders-changed");
  console.log("PASS online live notifications, session and origin checks");
} finally {
  cashier.terminate();
  bar.terminate();
  secondCashier.terminate();
}
