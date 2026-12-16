import { validateCashStock } from "./cash-stock.js";
import { validateLocation } from "./locations.js";
import { fail, integer, validateProduct, visitorAliases } from "./domain.js";

export function restoreData(before, input) {
  if (input.format !== "minicafe-android-1")
    fail("Невідомий формат резервної копії");
  const d = structuredClone(input);
  for (const [key, max] of [
    ["products", 2000],
    ["orders", 10000],
    ["sessions", 10000],
  ]) {
    if (!Array.isArray(d[key]) || d[key].length > max)
      fail("Некоректна колекція: " + key);
    const ids = new Set();
    for (const row of d[key]) {
      integer(row.id, key === "sessions" ? 0 : 1);
      if (ids.has(row.id)) fail("Повторні ID");
      ids.add(row.id);
    }
  }
  d.calculator_expenses ||= [];
  if (
    !Array.isArray(d.calculator_expenses) ||
    d.calculator_expenses.length > 10000
  )
    fail("Некоректні витрати");
  const date = (s) => {
    if (
      typeof s !== "string" ||
      !/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s) ||
      !Number.isFinite(Date.parse(s.replace(" ", "T") + "Z"))
    )
      fail("Некоректна дата");
  };
  const string = (s, max) => {
    if (typeof s !== "string" || s.length > max) fail("Некоректний текст");
  };
  for (const p of d.products) {
    validateProduct(p);
    if (p.image_file) fail("Копія без фото: експортуйте її штатною кнопкою");
    delete p.image_asset;
  }
  for (const s of d.sessions) {
    string(s.name, 100);
    date(s.started);
    if (s.ended) date(s.ended);
  }
  const sessionIds = new Set(d.sessions.map((s) => s.id)),
    itemIds = new Set(),
    requests = new Set();
  const validSession = (id) => {
    integer(id);
    if (id && !sessionIds.has(id)) fail("Невідома сесія");
  };
  let maxItem = 0,
    maxHistoricalProduct = 0;
  for (const o of d.orders) {
    string(o.request, 200);
    if (
      !o.request ||
      /[\u0000-\u001f\u007f]/.test(o.request) ||
      requests.has(o.request)
    )
      fail("Повторні запити замовлень");
    requests.add(o.request);
    validSession(o.session_id || 0);
    string(o.guest || "", 100);
    string(o.comment || "", 500);
    date(o.created);
    if (o.paid_at !== undefined) date(o.paid_at);
    if (o.payment_pending && (o.payment || o.session_id !== 0))
      fail("Некоректне замовлення до оплати");
    if (!Array.isArray(o.items) || !o.items.length || o.items.length > 100)
      fail("Некоректні позиції");
    for (const i of o.items) {
      integer(i.id, 1);
      if (itemIds.has(i.id)) fail("Повторні ID позицій");
      itemIds.add(i.id);
      maxItem = Math.max(maxItem, i.id);
      if (Number.isSafeInteger(i.product_id) && i.product_id > 0)
        maxHistoricalProduct = Math.max(maxHistoricalProduct, i.product_id);
      if (
        i.destinations !== undefined &&
        (!Array.isArray(i.destinations) ||
          !i.destinations.length ||
          i.destinations.length > 50 ||
          new Set(i.destinations.map((d) => d?.id)).size !==
            i.destinations.length ||
          i.destinations.some(
            (d) =>
              !d ||
              !/^(bar|delivery|loc-[a-f0-9]{32})$/.test(d.id) ||
              !["bar", "instant"].includes(d.route),
          ))
      )
        fail("Некоректні напрямки позиції");
      integer(i.qty, 1, 99);
      integer(i.price, 0, 100000000);
      string(i.name, 100);
      string(i.note || "", 300);
      if (
        !["bar", "instant"].includes(i.route) ||
        !["new", "making", "ready", "delivered", "cancelled"].includes(i.status)
      )
        fail("Некоректний стан позиції");
      if (
        i.unit_issued &&
        (!Array.isArray(i.unit_issued) ||
          i.unit_issued.length !== i.qty ||
          i.unit_issued.some((v) => typeof v !== "boolean"))
      )
        fail("Некоректні порції");
    }
    if (o.payment) {
      for (const k of ["cash_given", "card_amount", "change", "total"])
        integer(o.payment[k]);
      integer(o.payment.cash_amount, -100000000000, 100000000000);
      const total = o.items.reduce((s, i) => s + i.price * i.qty, 0),
        pay = o.payment;
      if (
        pay.total !== total ||
        pay.cash_amount + pay.card_amount !== total ||
        pay.cash_given - pay.cash_amount !== pay.change
      )
        fail("Некоректна оплата");
    }
    o.events = Array.isArray(o.events) ? o.events.slice(-64) : [];
  }
  const expenseIds = new Set();
  for (const e of d.calculator_expenses) {
    if (
      typeof e.id !== "string" ||
      !/^[A-Za-z0-9_-]{1,100}$/.test(e.id) ||
      expenseIds.has(e.id)
    )
      fail("Некоректний ID витрат");
    expenseIds.add(e.id);
    integer(e.cost, 1);
    string(e.note || "", 200);
    date(e.created);
    date(e.updated);
    validSession(e.session_id || 0);
    if (e.kind && e.kind !== "additional" && e.kind !== "calculator")
      fail("Некоректний тип витрат");
  }
  validSession(d.active_session || 0);
  d.nextProduct = Math.max(
    before.nextProduct,
    integer(d.nextProduct, 1, 2147483647),
    maxHistoricalProduct + 1,
    ...d.products.map((p) => p.id + 1),
  );
  d.nextOrder = Math.max(
    before.nextOrder,
    integer(d.nextOrder, 1, 2147483647),
    ...d.orders.map((o) => o.id + 1),
  );
  d.nextItem = Math.max(
    before.nextItem,
    integer(d.nextItem, 1, 2147483647),
    maxItem + 1,
  );
  d.nextSession = Math.max(
    before.nextSession,
    integer(d.nextSession, 1, 2147483647),
    ...d.sessions.map((s) => s.id + 1),
  );
  d.locations = Array.isArray(input.locations)
    ? input.locations
    : before.locations || [];
  if (
    d.locations.length > 50 ||
    new Set(d.locations.map((l) => l.id)).size !== d.locations.length
  )
    fail("Некоректні локації");
  d.locations = d.locations.map((l) => validateLocation(l, d.locations));
  for (const p of d.products) validateCashStock(p, d.locations);
  d.online_payment_enabled =
    typeof input.online_payment_enabled === "boolean"
      ? input.online_payment_enabled
      : before.online_payment_enabled !== false;
  d.next_guest_number = integer(d.next_guest_number ?? 1, 1, 1000000001);
  d.next_guest_numbers ||= {};
  if (
    typeof d.next_guest_numbers !== "object" ||
    Array.isArray(d.next_guest_numbers) ||
    Object.keys(d.next_guest_numbers).length > 1000
  )
    fail("Некоректні лічильники кас");
  for (const [id, number] of Object.entries(d.next_guest_numbers)) {
    if (!/^(cash|loc-[a-f0-9]{32})$/.test(id)) fail("Некоректна каса");
    integer(number, 1, 1000000001);
  }
  d.active_session ||= 0;
  d.issue_undo = {}; // Old undo entries are intentionally invalidated by full database replacement.
  if (d.visitors !== undefined) {
    if (!Array.isArray(d.visitors)) fail("Некоректний список відвідувачів");
    const names = new Set();
    for (const visitor of d.visitors) {
      string(visitor.name, 100);
      const key = visitor.name.trim().toLowerCase();
      if (!key || names.has(key)) fail("Некоректне ім’я відвідувача");
      names.add(key);
      integer(visitor.spent, 0, Number.MAX_SAFE_INTEGER);
      if (visitor.aliases !== undefined)
        visitor.aliases = visitorAliases(visitor.aliases);
      if (
        visitor.cash_locations !== undefined &&
        (!Array.isArray(visitor.cash_locations) ||
          visitor.cash_locations.some(
            (id) =>
              typeof id !== "string" || !/^(cash|loc-[a-f0-9]{32})$/.test(id),
          ))
      )
        fail("Некоректні каси відвідувача");
    }
  }
  d.versions = Object.fromEntries(
    Object.entries(before.versions).map(([k, v]) => [k, v + 1]),
  );
  d.expenses_version = (before.expenses_version || 0) + 1;
  d.revision = before.revision;
  // Keep only documented metadata; imported keys must not change server settings.
  const orderCounters = new Map(d.sessions.map((session) => [session.id, 1]));
  for (const order of d.orders) {
    const sid = order.number_session_id || order.session_id;
    const number = order.session_number;
    if (orderCounters.has(sid) && Number.isSafeInteger(number) && number > 0)
      orderCounters.set(sid, Math.max(orderCounters.get(sid), number + 1));
  }
  for (const order of [...d.orders].sort((a, b) => a.id - b.id)) {
    if (
      order.session_number ||
      !order.session_id ||
      !orderCounters.has(order.session_id)
    )
      continue;
    order.number_session_id = order.session_id;
    order.session_number = orderCounters.get(order.session_id);
    orderCounters.set(order.session_id, order.session_number + 1);
  }
  for (const row of d.sessions)
    row.next_order_number = Math.max(
      Number.isSafeInteger(row.next_order_number) ? row.next_order_number : 1,
      orderCounters.get(row.id),
    );
  if (d.service_closed_through !== undefined)
    d.service_closed_through = integer(d.service_closed_through, 0, d.nextOrder - 1);
  return Object.fromEntries(
    [
      "locations",
      "online_payment_enabled",
      "next_guest_number",
      "next_guest_numbers",
      "visitors",
      "nextProduct",
      "nextOrder",
      "service_closed_through",
      "nextItem",
      "nextSession",
      "active_session",
      "issue_undo",
      "versions",
      "expenses_version",
      "revision",
      "products",
      "orders",
      "sessions",
      "calculator_expenses",
    ].map((k) => [k, d[k]]),
  );
}
