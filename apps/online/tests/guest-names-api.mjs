import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const base = process.env.CAFE_CLOUD_TEST_URL || "http://127.0.0.1:8791";
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base))
  throw Error("Disposable local D1 required");
// Earlier access-control scenarios deliberately revoke these local sessions.
const seed = spawnSync(
  process.execPath,
  [fileURLToPath(new URL("./seed-auth.mjs", import.meta.url))],
  {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    stdio: "pipe",
  },
);
assert.equal(seed.status, 0, "Local auth fixture setup failed");
const owner = {
  "Content-Type": "application/json",
  Origin: base,
  Cookie: "__Host-minicafe_session=" + "1".repeat(64),
  "X-CSRF-Token": "2".repeat(64),
};
const read = async (path, headers = owner) => {
  const r = await fetch(base + "/api/" + path, { headers });
  assert.equal(r.status, 200, path);
  return r.json();
};
const post = async (path, data, status = 200, headers = owner) => {
  const r = await fetch(base + "/api/" + path, {
      method: "POST",
      headers,
      body: JSON.stringify(data),
    }),
    j = await r.json();
  assert.equal(r.status, status, path + ": " + JSON.stringify(j));
  return j;
};
const original = await read("backup");
try {
  const fixture = structuredClone(original);
  Object.assign(fixture, {
    orders: [],
    sessions: [],
    calculator_expenses: [],
    locations: [],
    active_session: 0,
    issue_undo: {},
    next_guest_number: 1,
    next_guest_numbers: {},
  });
  for (const p of fixture.products) {
    delete p.stock;
    delete p.stock_by_cash;
    delete p.unavailable_at;
    p.sold_out = false;
    p.active = 1;
  }
  await post("restore", fixture);
  const product = fixture.products[0];
  const sale = (request, guest = "") => ({
    request,
    guest,
    items: [{ id: product.id, qty: 1 }],
    cash_given: 0,
    card_amount: product.price,
  });
  const duplicate = await Promise.all([
    post("order", sale("anonymous-once")),
    post("order", sale("anonymous-once")),
  ]);
  assert.equal(duplicate[0].id, duplicate[1].id);
  await Promise.all(
    Array.from({ length: 5 }, (_, n) =>
      post("order", sale("anonymous-parallel-" + n)),
    ),
  );
  let backup = await read("backup");
  assert.deepEqual(
    backup.orders.map((o) => o.guest).sort(),
    Array.from({ length: 6 }, (_, n) => "Гість №" + (n + 1)).sort(),
  );
  assert.equal(backup.next_guest_number, 7);
  await post("order", sale("named", "Олена"));
  await post("order", { ...sale("unpaid"), card_amount: 0 }, 400);
  assert.equal((await read("state")).next_guest_number, 7);
  const loc = {
    id: "cash",
    name: "Каса",
    kind: "cash",
    color: "#333333",
    targets: ["bar", "delivery"],
    guest_name_required: true,
  };
  await post("location/save", loc);
  await post("order", sale("required"), 400);
  await post("order", sale("required", "Іван"));
  assert.equal((await read("state")).next_guest_number, 7);
  await post("location/save", { ...loc, guest_name_required: false });
  backup = await read("backup");
  await post("restore", backup);
  await post("order", sale("after-restore"));
  assert.equal((await read("backup")).orders.at(-1).guest, "Гість №7");
  await post("location/save", { ...loc, guest_name_required: "false" }, 400);
  const extraCash = "loc-" + "ce".repeat(16);
  await post("location/save", {
    ...loc,
    id: extraCash,
    name: "Низ",
    guest_prefix: "низ ",
    guest_name_required: false,
  });
  const makeExtra = (request, guest = "") =>
    post("order", { ...sale(request, guest), location_id: extraCash });
  await Promise.all([makeExtra("own-one"), makeExtra("own-two")]);
  await makeExtra("own-name", "Олена");
  await makeExtra("own-one");
  const own = await read("card-payments?location_id=" + extraCash);
  assert.deepEqual(
    own.payments.map((p) => p.guest).sort(),
    ["низ 1", "низ 2", "Олена"].sort(),
  );
  assert(
    !(await read("card-payments?location_id=cash")).payments.some((p) =>
      p.guest.startsWith("низ "),
    ),
  );
  const scoped = {
    ...owner,
    Cookie: "__Host-minicafe_session=" + "3".repeat(64),
    "X-CSRF-Token": "4".repeat(64),
  };
  await post(
    "session/rename",
    { id: (await read("state")).active_session, name: "Нова назва" },
    403,
    scoped,
  );
  const sid = (await read("state")).active_session;
  await post("session/rename", { id: sid, name: "Ранкова зміна" });
  const stats = await read("stats?session=" + sid + "&live=1");
  assert.equal(stats.title, "Ранкова зміна");
  assert(stats.live.events.some((e) => e.cash_location === extraCash));
  await post("transaction/clear", {});
  assert.equal((await read("transactions")).payments.length, 0);
  assert.equal((await read("stats?session=" + sid)).revenue, stats.revenue);
  assert.equal(
    (await read("card-payments?location_id=" + extraCash)).payments.length,
    3,
  );
  const deferred = {
    ...sale("local-deferred", "Двоетапне замовлення"),
    card_amount: 0,
    defer_payment: true,
  };
  const sent = await post("order", deferred);
  assert.equal(sent.payment_pending, true);
  assert.equal((await post("order", deferred)).id, sent.id);
  await post("issue", { id: sent.id, route: product.route });
  const issued = (await read("state")).orders.find((o) => o.id === sent.id);
  assert.equal(issued.items[0].status, "delivered");
  assert.equal(issued.payment_pending, true);
  assert.equal((await read("stats?session=" + sid)).revenue, stats.revenue);
  const settle = {
    request: deferred.request,
    settle_payment: true,
    cash_given: product.price,
    card_amount: 0,
  };
  assert.equal((await post("order", settle)).id, sent.id);
  assert.equal((await post("order", settle)).id, sent.id);
  assert.equal((await read("stats?session=" + sid)).revenue, stats.revenue + product.price);
  const card = await post("order", { ...sale("close-card", "Оплата карткою"), cash_given: 0, card_amount: product.price });
  assert.ok((await read("card-payments")).payments.some((entry) => entry.id === card.id));
  const closedReport = await read("stats?session=" + sid);
  await post("session/end", {});
  assert.deepEqual((await read("card-payments")).payments, []);
  assert.ok(!(await read("state")).orders.some((entry) => entry.id === card.id));
  assert.equal((await read("stats?session=" + sid)).revenue, closedReport.revenue);
  const finished = await post("order", sale("session-delete-finished", "Готово"));
  const queued = await post("order", sale("session-delete-queued", "У черзі"));
  await post("issue", { id: finished.id, route: product.route });
  const deleteId = (await read("state")).active_session;
  await post("session/delete", { id: deleteId }, 400);
  await post("session/delete", { id: deleteId, confirm: true }, 403, {
    ...owner,
    Cookie: "__Host-minicafe_session=" + "3".repeat(64),
  });
  await post("session/delete", { id: deleteId, confirm: true });
  const remaining = await read("state");
  assert.equal(remaining.active_session, 0);
  assert.equal(remaining.sessions.some((entry) => entry.id === deleteId), false);
  assert.equal(remaining.orders.some((entry) => entry.id === finished.id), false);
  assert.equal(remaining.orders.find((entry) => entry.id === queued.id).stats_cleared, true);
  assert.equal((await read("stats?session=" + sid)).revenue, closedReport.revenue);
  const visitorName = "Двоетапне замовлення";
  const spent = (await read("state")).visitors.find((row) => row.name === visitorName).spent;
  assert(spent >= product.price);
  await post("visitor/rename", { name: visitorName, new_name: "Постійний відвідувач", aliases: ["Тестове коротке ім’я"] });
  await post("stats/clear", { confirm: true });
  assert.equal((await read("state")).visitors.find((row) => row.name === "Постійний відвідувач").spent, spent);
  const staff = await read("state", { Cookie: "__Host-minicafe_session=" + "3".repeat(64) });
  assert.deepEqual(staff.visitors.find((row) => row.name === "Постійний відвідувач"), { name: "Постійний відвідувач", aliases: ["Тестове коротке ім’я"] });
  await post("visitor/delete", { name: "Постійний відвідувач" });
  assert.equal((await read("state")).visitors.some((row) => row.name === "Постійний відвідувач"), false);
  console.log(
    "PASS local D1 numbering and deferred settlement: issue before payment, idempotent settlement, accurate revenue",
  );
} finally {
  await post("restore", original);
}
