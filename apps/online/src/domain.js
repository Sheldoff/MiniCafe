import { liveSession } from "./live-stats.js";
import {
  validateCashStock,
  reconcileCashStock,
  changeStock,
  cashIds,
  stockForCash,
  checkStockBasis,
} from "./cash-stock.js";
import {
  locationById,
  validateLocation,
  applyRouting,
  inLocation,
  undoKey,
  checkLocationChange,
  availabilityCash,
} from "./locations.js";
// Money is integer kopiykas. Reducer works on a private snapshot; DB commit is atomic.
export const now = () =>
  new Date().toISOString().slice(0, 19).replace("T", " ");
export function fail(message, missing) {
  const error = new Error(message);
  if (missing !== undefined) error.missing = missing;
  throw error;
}
export function integer(value, min = 0, max = 100000000000) {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    fail("Некоректне числове значення");
  return value;
}
function text(value, limit, required = false) {
  if (typeof value !== "string") fail("Некоректний текст");
  const s = value.trim();
  if (s.length > limit || (required && !s))
    fail("Перевірте довжину та назву поля");
  return s;
}
export const find = (rows, id) =>
  rows.find((x) => x.id === id) || fail("Позицію не знайдено");
const routeCheck = (r) =>
  ["bar", "instant"].includes(r) || fail("Невідома видача");
const normalize = (s) => s.trim().replace(/\s+/g, " ").toLowerCase();
export const pending = (o) =>
  o.payment_pending === true ||
  o.items.some((i) => !["delivered", "cancelled"].includes(i.status));
function orderPayment(input, total, gift) {
  const cash = integer(input.cash_given);
  const card = integer(input.card_amount);
  if (gift && (cash || card)) fail("Подарунок має нульову оплату");
  if (cash + card < total) fail("Недостатня оплата", total - cash - card);
  return {
    cash_given: cash,
    card_amount: card,
    cash_amount: total - card,
    change: cash + card - total,
    total,
  };
}

export function validateProduct(p) {
  p.name = text(p.name, 100, true);
  p.category = text(p.category, 100, true);
  integer(p.price, 0, 100000000);
  routeCheck(p.route);
  p.active = p.active ? 1 : 0;
  if (
    p.unavailable_at !== undefined &&
    (!Array.isArray(p.unavailable_at) ||
      p.unavailable_at.length > 50 ||
      new Set(p.unavailable_at).size !== p.unavailable_at.length ||
      p.unavailable_at.some(
        (id) => typeof id !== "string" || !/^(cash|loc-[a-f0-9]{32})$/.test(id),
      ))
  )
    fail("Некоректна наявність каси");
  if (p.stock != null) integer(p.stock, -1000000, 1000000);
  if (p.stock_estimated !== undefined && typeof p.stock_estimated !== "boolean")
    fail("Некоректний режим залишку");
  validateCashStock(p);
  return p;
}
export function flags(i) {
  return Array.isArray(i.unit_issued) && i.unit_issued.length === i.qty
    ? [...i.unit_issued]
    : Array(i.qty).fill(i.status === "delivered");
}
function apply(i, values) {
  i.unit_issued = values;
  i.status = values.every(Boolean) ? "delivered" : "new";
}
function event(o, message) {
  o.events ||= [];
  o.events.push({ created: now(), message });
  o.events = o.events.slice(-64);
}
function session(d, name = "") {
  const id = d.nextSession++;
  d.sessions.push({
    id,
    name:
      text(name, 100) ||
      "Сесія " +
        new Date().toLocaleDateString("uk-UA", { timeZone: "Europe/Kyiv" }),
    started: now(),
    ended: null,
    next_order_number: 1,
  });
  d.active_session = id;
  for (const e of d.calculator_expenses)
    if (e.pending_session) {
      e.session_id = id;
      e.pending_session = false;
    }
  return id;
}
function numberSessionOrder(d, order, sessionId) {
  if (order.number_session_id === sessionId && order.session_number)
    return order.session_number;
  const current = find(d.sessions, sessionId);
  const number = current.next_order_number || 1;
  current.next_order_number = number + 1;
  order.number_session_id = sessionId;
  order.session_number = number;
  return number;
}
function requestId(id) {
  if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(id))
    fail("Некоректний номер запиту");
  return id;
}
function remember(d, route, order, units) {
  if (!units.length) return;
  d.issue_undo[route] ||= [];
  d.issue_undo[route].push({ order, units });
  d.issue_undo[route] = d.issue_undo[route].slice(-50);
}
export function undoAvailable(d, route) {
  return (d.issue_undo[route] || []).some((a) =>
    d.orders.some(
      (o) =>
        o.id === a.order &&
        a.units.some((u) => {
          const i = o.items.find((i) => i.id === u.id);
          return (
            i &&
            inLocation(i, route.split("@")[0], route.split("@")[1]) &&
            i.status !== "cancelled" &&
            flags(i)[u.unit]
          );
        }),
    ),
  );
}
const visitorKey = (name) => name.trim().toLowerCase();

function visitorName(order, locations) {
  if (typeof order.visitor_name === "string") return order.visitor_name;
  const guest = (order.guest || "").trim();
  if (!guest || guest === "Гість") return "";
  const prefixes = [
    "Гість №",
    ...locations
      .map((l) => l.guest_prefix)
      .filter((p) => typeof p === "string"),
  ];
  if (
    prefixes.some(
      (prefix) =>
        guest.startsWith(prefix.trimStart()) &&
        /^\d+$/.test(guest.slice(prefix.trimStart().length)),
    )
  )
    return "";
  return guest.replace(/ · №\d+$/, "");
}

function addVisitor(rows, name, amount, location = "cash") {
  if (!name || !Number.isSafeInteger(amount) || amount <= 0) return;
  const key = visitorKey(name);
  const visitor = rows.find((row) => visitorKey(row.name) === key);
  if (visitor) {
    visitor.spent += amount;
    visitor.cash_locations ||= [];
    if (!visitor.cash_locations.includes(location))
      visitor.cash_locations.push(location);
  } else rows.push({ name, spent: amount, cash_locations: [location] });
}

export function visitorDirectory(d) {
  if (Array.isArray(d.visitors)) return d.visitors;
  const rows = [];
  for (const order of d.orders || [])
    if (!order.gift && !order.payment_pending)
      addVisitor(
        rows,
        visitorName(order, d.locations || []),
        order.payment?.total,
        order.cash_location || "cash",
      );
  return rows;
}

export function tracksVisitors(path) {
  return [
    "order",
    "session/delete",
    "stats/clear",
    "visitor/create",
    "visitor/rename",
    "visitor/delete",
  ].includes(path);
}

export function visitorAliases(input) {
  if (!Array.isArray(input) || input.length > 20)
    fail("Вкажіть до 20 варіантів імені");
  return [...new Set(input.map((alias) => text(alias, 100, true)))];
}

export function mutate(
  d,
  path,
  input,
  { anonymousOnlinePayment = false } = {},
) {
  const p = d.products,
    orders = d.orders;
  let result = { ok: true };
  const changed = new Set();
  if (tracksVisitors(path)) d.visitors = visitorDirectory(d);
  if (path === "visitor/create") {
    const name = text(input.new_name, 100, true);
    if (d.visitors.some((row) => visitorKey(row.name) === visitorKey(name)))
      fail("Таке ім’я вже є");
    d.visitors.push({
      name,
      spent: 0,
      cash_locations: cashIds(d.locations),
      aliases: visitorAliases(input.aliases ?? []),
    });
    changed.add("visitors");
  } else if (path === "visitor/rename" || path === "visitor/delete") {
    const key = visitorKey(text(input.name, 100, true));
    const index = d.visitors.findIndex((row) => visitorKey(row.name) === key);
    if (index < 0) fail("Відвідувача не знайдено");
    if (path === "visitor/delete") d.visitors.splice(index, 1);
    else {
      const name = text(input.new_name, 100, true);
      if (
        d.visitors.some(
          (row, i) => i !== index && visitorKey(row.name) === visitorKey(name),
        )
      )
        fail("Таке ім’я вже є");
      const visitor = d.visitors[index];
      if (visitor.name !== name)
        visitor.history_names = [...new Set([...(visitor.history_names || []), visitor.name])].slice(-100);
      visitor.name = name;
      if (input.aliases !== undefined)
        d.visitors[index].aliases = visitorAliases(input.aliases);
    }
    changed.add("visitors");
  } else if (path === "cash-stock/update") {
    const cash = input.location_id || "cash";
    const locations = cashIds(d.locations);
    if (
      !locations.includes(cash) ||
      !Array.isArray(input.items) ||
      input.items.length > 500
    )
      fail("Перевірте касу та позиції");
    for (const item of input.items) {
      const product = find(p, integer(item.id, 1));
      const current = stockForCash(product, cash) ?? null;
      const stock = integer(item.stock, 0, 1000000);
      if (current !== item.previous)
        fail("Залишок змінився. Відкрийте список повторно.");
      if (product.stock_by_cash) {
        product.stock_by_cash[cash] = stock;
        product.stock = Object.values(product.stock_by_cash).reduce(
          (sum, count) => sum + count,
          0,
        );
        integer(product.stock, 0, 1000000);
      } else if (product.stock == null || locations.length > 1 || product.stock_overrides?.[cash] !== undefined) {
        product.stock_overrides ||= {};
        product.stock_overrides[cash] = stock;
      } else product.stock = stock;
      validateCashStock(product, d.locations);
    }
    changed.add("products");
  } else if (path === "product") {
    let product = input.id
      ? find(p, integer(input.id, 1))
      : { id: d.nextProduct++, sold_out: false };
    if (input.id) checkStockBasis(product, input.stock_basis);
    if (!input.id) p.push(product);
    Object.assign(
      product,
      validateProduct({
        ...product,
        name: input.name,
        category: input.category,
        price: input.price,
        route: input.route,
        active: input.active ?? true,
      }),
    );
    if ("stock_estimated" in input) {
      if (typeof input.stock_estimated !== "boolean")
        fail("Некоректний режим залишку");
      product.stock_estimated = input.stock_estimated;
    }
    if ("stock" in input) {
      if (input.stock === null) delete product.stock;
      else
        product.stock = integer(
          input.stock,
          product.stock_estimated ? -1000000 : 0,
          1000000,
        );
    }
    if ("stock_by_cash" in input) {
      if (input.stock_by_cash === null) delete product.stock_by_cash;
      else {
        product.stock_by_cash = structuredClone(input.stock_by_cash);
        delete product.stock_overrides;
        validateCashStock(product, d.locations || []);
      }
    } else reconcileCashStock(product, d.locations || []);
    if ("image" in input) product.image = input.image;
    result.id = product.id;
    changed.add("products");
  } else if (path === "delete-product") {
    find(p, input.id);
    d.products = p.filter((p) => p.id !== input.id);
    changed.add("products");
  } else if (path === "availability") {
    if (typeof input.sold_out !== "boolean") fail("Некоректна наявність");
    const product = find(p, input.id),
      cash = availabilityCash(
        d.locations,
        input.location_id || (product.route === "bar" ? "bar" : "delivery"),
      );
    if (cash) {
      const ids = new Set(product.unavailable_at || []);
      if (input.sold_out) ids.add(cash);
      else ids.delete(cash);
      product.unavailable_at = [...ids];
    } else product.sold_out = input.sold_out;
    changed.add("products");
  } else if (path === "location/save") {
    d.locations ||= [];
    const row = validateLocation(input, d.locations),
      index = d.locations.findIndex((l) => l.id === row.id);
    if (index >= 0 && d.locations[index].kind !== row.kind)
      checkLocationChange(row.id, d.locations, orders);
    if (index < 0) d.locations.push(row);
    else d.locations[index] = row;
    for (const product of p) reconcileCashStock(product, d.locations || []);
    changed.add("products");
    changed.add("locations");
  } else if (path === "location/delete") {
    if (["cash", "bar", "delivery"].includes(input.id))
      fail("Основні локації видаляти не можна");
    if (!(d.locations || []).some((l) => l.id === input.id))
      fail("Локацію не знайдено");
    checkLocationChange(input.id, d.locations, orders);
    d.locations = d.locations.filter((l) => l.id !== input.id);
    for (const product of p) reconcileCashStock(product, d.locations || []);
    changed.add("products");
    changed.add("locations");
  } else if (path === "settings/update") {
    if (typeof input.online_payment_enabled !== "boolean")
      fail("Некоректне налаштування");
    d.online_payment_enabled = input.online_payment_enabled;
    changed.add("locations");
  } else if (path === "expenses/delete") {
    const old = d.calculator_expenses.find((e) => e.id === input.id);
    if (old && old.kind !== "additional") fail("Це не додаткові витрати");
    if (old) {
      d.calculator_expenses = d.calculator_expenses.filter(
        (e) => e.id !== input.id,
      );
      d.expenses_version++;
      changed.add("expenses");
    }
  } else if (path === "transaction/clear") {
    for (const o of orders)
      if (o.payment?.card_amount > 0) o.transaction_history_hidden = true;
    changed.add("orders");
  } else if (path === "transaction/hide") {
    const o = find(orders, integer(input.id, 1));
    if (!(o.payment?.card_amount > 0)) fail("Карткову оплату не знайдено");
    o.transaction_history_hidden = true;
    changed.add("orders");
  } else if (path === "card-payment/hide") {
    const order = find(orders, integer(input.id, 1));
    if (order.gift || !order.payment || order.payment.card_amount <= 0)
      fail("Карткову оплату не знайдено");
    if (!order.card_history_hidden) {
      order.card_history_hidden = true;
      changed.add("orders");
    }
  } else if (path === "order") {
    const idempotency = requestId(input.request);
    const existing = orders.find((o) => o.request === idempotency);
    if (existing) {
      if (!existing.payment_pending || input.settle_payment !== true)
        return {
          result: {
            id: existing.id,
            session_number: existing.session_number,
            ...(existing.payment_pending ? { payment_pending: true } : {}),
          },
          changed,
        };
      if (existing.id <= (d.service_closed_through || 0)) fail("Сесію цього замовлення завершено");
      if ((existing.cash_location || "cash") !== (input.location_id || "cash"))
        fail("Інша каса");
      for (const item of existing.items)
        if (item.status === "cancelled") item.price = 0;
      const total = existing.items.reduce(
        (sum, item) => sum + item.price * item.qty,
        0,
      );
      existing.payment = orderPayment(input, total, existing.gift);
      if (!existing.gift)
        addVisitor(
          d.visitors,
          visitorName(existing, d.locations || []),
          total,
          existing.cash_location || "cash",
        );
      existing.session_id = d.active_session || session(d);
      numberSessionOrder(d, existing, existing.session_id);
      existing.paid_at = now();
      delete existing.payment_pending;
      delete existing.stats_cleared;
      for (const key of ["orders", "sessions", "expenses"]) {
        changed.add(key);
        d.versions[key] = (d.versions[key] || 0) + 1;
      }
      return {
        result: {
          id: existing.id,
          session_number: existing.session_number,
          payment_pending: false,
        },
        changed,
      };
    }
    if (input.settle_payment === true) fail("Замовлення до оплати не знайдено");
    const deferred = input.defer_payment === true && !input.gift;
    if (deferred && input.public_code !== undefined)
      fail("Для гостьового коду потрібна оплата");
    if (
      !Array.isArray(input.items) ||
      !input.items.length ||
      input.items.length > 100
    )
      fail("Додайте позиції");
    const id = d.nextOrder++;
    const items = input.items.map((row) => {
      const product = find(p, integer(row.id, 1));
      const qty = integer(row.qty, 1, 99);
      if (
        !product.active ||
        product.sold_out ||
        product.unavailable_at?.includes(input.location_id || "cash")
      )
        fail("Позиція недоступна на цій касі");
      const price =
        row.unit_price === undefined
          ? product.price
          : integer(row.unit_price, 0, 100000000);
      changeStock(
        product,
        input.location_id || "cash",
        -qty,
        d.locations || [],
      );
      return {
        id: d.nextItem++,
        order_id: id,
        product_id: product.id,
        name: product.name,
        category: product.category,
        route: product.route,
        qty,
        price: input.gift ? 0 : price,
        catalog_price: product.price,
        requested_price: price,
        status: "new",
        note: text(row.note || "", 300),
      };
    });
    const total = items.reduce((n, i) => n + i.price * i.qty, 0);
    const payment = deferred ? null : orderPayment(input, total, input.gift);
    const cashId = input.location_id || "cash",
      cashier = locationById(d.locations || [], cashId);
    let guest = text(input.guest || "", 100);
    const namedVisitor = guest;
    if (payment && !input.gift)
      addVisitor(d.visitors, namedVisitor, total, input.location_id || "cash");
    if (
      !guest &&
      !anonymousOnlinePayment &&
      locationById(d.locations || [], input.location_id || "cash")
        ?.guest_name_required
    )
      fail("Вкажіть ім’я гостя");
    if (
      input.number_guest !== undefined &&
      typeof input.number_guest !== "boolean"
    )
      fail("Некоректне налаштування номера гостя");
    let guestNumber;
    if (input.number_guest ?? !guest) {
      d.next_guest_numbers ||= {};
      const number = integer(
        d.next_guest_numbers[cashId] ??
          (cashId === "cash" ? (d.next_guest_number ?? 1) : 1),
        1,
        1000000000,
      );
      guestNumber = number;
      const suffix = " · №" + number;
      guest = guest
        ? guest.slice(0, 100 - suffix.length) + suffix
        : (cashier?.guest_prefix ?? "Гість №") + number;
      d.next_guest_numbers[cashId] = number + 1;
      if (cashId === "cash") d.next_guest_number = number + 1;
    }
    if (!guest) guest = "Гість";
    const numberSession = d.active_session || (deferred ? 0 : session(d));
    const sid = deferred ? 0 : numberSession;
    orders.push({
      id,
      request: idempotency,
      session_id: sid,
      created: now(),
      guest,
      visitor_name: namedVisitor,
      gift: !!input.gift,
      comment: text(input.comment || "", 500),
      place: "",
      items,
      events: [],
      ...(deferred ? { payment_pending: true } : { payment }),
    });
    const saved = orders.at(-1);
    applyRouting(saved, input, d.locations || []);
    result = {
      id,
      ...(numberSession
        ? { session_number: numberSessionOrder(d, saved, numberSession) }
        : {}),
      ...(deferred ? { payment_pending: true } : {}),
      ...(input.number_guest ? { guest_number: guestNumber } : {}),
    };
    ["orders", "products", "sessions", "expenses"].forEach((x) =>
      changed.add(x),
    );
  } else if (["issue", "issue-unit", "issue-item"].includes(path)) {
    routeCheck(input.route);
    const o = find(orders, input.order ?? input.id);
    const units = [];
    const selected = path === "issue" ? o.items : [find(o.items, input.id)];
    for (const i of selected) {
      if (
        !inLocation(i, input.route, input.location_id) ||
        i.status === "cancelled"
      ) {
        if (path !== "issue") fail("Позиція іншої видачі");
        continue;
      }
      const values = flags(i),
        delivered = path === "issue" ? true : input.delivered;
      if (typeof delivered !== "boolean") fail("Некоректний стан видачі");
      const indexes =
        path === "issue-unit"
          ? [integer(input.unit, 0, i.qty - 1)]
          : values.map((_, n) => n);
      for (const n of indexes) {
        if (delivered && !values[n]) units.push({ id: i.id, unit: n });
        values[n] = delivered;
      }
      apply(i, values);
    }
    remember(d, undoKey(input.route, input.location_id), o.id, units);
    event(o, "Оновлено видачу");
    changed.add("orders");
  } else if (path === "undo-issue") {
    routeCheck(input.route);
    const stack = d.issue_undo[undoKey(input.route, input.location_id)] || [];
    let restored = false;
    while (stack.length && !restored) {
      const action = stack.pop(),
        o = orders.find((o) => o.id === action.order);
      if (!o) continue;
      for (const u of action.units) {
        const i = o.items.find((i) => i.id === u.id);
        if (
          !i ||
          !inLocation(i, input.route, input.location_id) ||
          i.status === "cancelled"
        )
          continue;
        const values = flags(i);
        if (values[u.unit]) {
          values[u.unit] = false;
          apply(i, values);
          restored = true;
        }
      }
      if (restored) event(o, "Останню видачу повернуто");
    }
    if (!restored) fail("Немає виданих позицій для повернення");
    changed.add("orders");
  } else if (path === "status") {
    if (
      !["new", "making", "ready", "delivered", "cancelled"].includes(
        input.status,
      )
    )
      fail("Невідомий статус");
    const o =
      orders.find((o) => o.items.some((i) => i.id === input.id)) ||
      fail("Позицію не знайдено");
    const i = find(o.items, input.id),
      product = p.find((p) => p.id === i.product_id);
    if (
      i.status !== input.status &&
      (i.status === "cancelled" || input.status === "cancelled") &&
      product &&
      stockForCash(product, o.cash_location || "cash") != null
    ) {
      changeStock(
        product,
        o.cash_location || "cash",
        input.status === "cancelled" ? i.qty : -i.qty,
        d.locations || [],
      );
      changed.add("products");
    }
    delete i.unit_issued;
    i.status = input.status;
    event(o, `${i.name} → ${i.status}`);
    changed.add("orders");
  } else if (path === "session/end") {
    d.service_closed_through = d.nextOrder - 1;
    d.issue_undo = {};
    if (d.active_session) find(d.sessions, d.active_session).ended = now();
    d.active_session = 0;
    changed.add("sessions");
  } else if (path === "session/rename") {
    find(d.sessions, integer(input.id, 1)).name = text(input.name, 100, true);
    changed.add("sessions");
  } else if (path === "session/delete") {
    if (input.confirm !== true) fail("Підтвердьте видалення сесії");
    const id = integer(input.id, 1);
    find(d.sessions, id);
    const removed = new Set();
    d.orders = orders.filter((order) => {
      if (order.session_id !== id) return true;
      if (pending(order)) {
        order.stats_cleared = true;
        order.session_id = 0;
        return true;
      }
      removed.add(order.id);
      return false;
    });
    for (const [route, entries] of Object.entries(d.issue_undo || {}))
      d.issue_undo[route] = entries.filter(
        (entry) => !removed.has(entry.order),
      );
    d.sessions = d.sessions.filter((entry) => entry.id !== id);
    d.calculator_expenses = d.calculator_expenses.filter(
      (entry) => entry.session_id !== id,
    );
    if (d.active_session === id) d.active_session = 0;
    d.expenses_version++;
    ["orders", "sessions", "expenses"].forEach((key) => changed.add(key));
  } else if (path === "session/start") {
    if (d.active_session) fail("Спочатку завершіть сесію");
    result.id = session(d, input.name || "");
    ["sessions", "expenses"].forEach((x) => changed.add(x));
  } else if (path === "expenses" || path === "expenses/update") {
    const id = requestId(path === "expenses" ? input.request : input.id);
    const cost = integer(input.cost, 1),
      note = text(input.note || "", 200);
    const existing = d.calculator_expenses.find((e) => e.id === id);
    if (path === "expenses/update") {
      if (!existing || existing.kind !== "additional")
        fail("Витрати не знайдено");
      Object.assign(existing, { cost, note, updated: now() });
    } else if (existing) {
      if (
        existing.kind !== "additional" ||
        existing.cost !== cost ||
        existing.note !== note
      )
        fail("Номер витрат уже використано");
      return { result: { ok: true, id }, changed };
    } else {
      const sid = input.session_id ?? d.active_session;
      if (input.session_id != null || sid) find(d.sessions, integer(sid));
      d.calculator_expenses.push({
        id,
        kind: "additional",
        cost,
        note,
        created: now(),
        updated: now(),
        session_id: sid,
        pending_session: input.session_id == null && !sid,
      });
    }
    d.expenses_version++;
    result.id = id;
    changed.add("expenses");
  } else if (path === "calculate-menu") {
    if (
      input.confirm !== true ||
      !Array.isArray(input.items) ||
      !input.items.length ||
      input.items.length > 100
    )
      fail("Підтвердьте позиції");
    const names = new Set(),
      touched = new Set();
    result = { ok: true, created: 0, updated: 0, ids: [] };
    for (const row of input.items) {
      const name = text(row.name, 100, true),
        norm = normalize(name);
      if (names.has(norm)) fail("Повторна позиція");
      names.add(norm);
      const price = integer(row.price, 0, 100000000),
        stock = integer(row.stock, 1, 1000000);
      if (price % 500) fail("Ціна має бути кратна 5 грн");
      let product = row.id
        ? find(p, row.id)
        : p.find((p) => p.route === "instant" && normalize(p.name) === norm);
      if (
        product &&
        (product.route !== "instant" || normalize(product.name) !== norm)
      )
        fail("Виберіть позицію знову");
      if (!product) {
        product = {
          id: d.nextProduct++,
          name,
          category: "Їжа",
          route: "instant",
          active: 1,
          sold_out: false,
        };
        p.push(product);
        result.created++;
      } else result.updated++;
      if (touched.has(product.id)) fail("Повторна позиція");
      touched.add(product.id);
      Object.assign(product, { price, stock });
      reconcileCashStock(product, d.locations || []);
      result.ids.push(product.id);
    }
    if (input.calculation_id !== undefined || input.cost !== undefined) {
      const id = requestId(input.calculation_id),
        cost = integer(input.cost, 1);
      let e = d.calculator_expenses.find((e) => e.id === id);
      if (e?.kind === "additional") fail("Номер розрахунку вже використано");
      if (!e) {
        e = {
          id,
          created: now(),
          session_id: d.active_session,
          pending_session: !d.active_session,
        };
        d.calculator_expenses.push(e);
      }
      Object.assign(e, { cost, updated: now() });
      d.expenses_version++;
      changed.add("expenses");
    }
    changed.add("products");
  } else if (path === "stats/clear") {
    if (input.confirm !== true) fail("Підтвердьте очищення");
    d.orders = orders
      .filter(pending)
      .map((o) => ({ ...o, stats_cleared: true, session_id: 0 }));
    d.sessions = [];
    d.calculator_expenses = [];
    d.active_session = 0;
    d.issue_undo = {};
    d.expenses_version++;
    ["orders", "sessions", "expenses"].forEach((x) => changed.add(x));
  } else fail("Невідома дія");
  for (const key of changed) d.versions[key] = (d.versions[key] || 0) + 1;
  return { result, changed };
}

export function selected(o, params) {
  if (o.stats_cleared || o.payment_pending) return false;
  if (params.has("session"))
    return o.session_id === Number(params.get("session")) && !o.pending_session;
  const offset = Math.max(-840, Math.min(840, Number(params.get("tz")) || 0));
  return (
    new Date(
      Date.parse((o.paid_at || o.created).replace(" ", "T") + "Z") +
        offset * 60000,
    )
      .toISOString()
      .slice(0, 10) === params.get("day")
  );
}
export function report(d, params) {
  const orders = d.orders.filter((o) => selected(o, params));
  const sid = params.has("session") ? Number(params.get("session")) : null;
  const r = {
    title:
      sid === null
        ? `Сьогодні · ${params.get("day")}`
        : d.sessions.find((s) => s.id === sid)?.name || `Сесія №${sid}`,
    session_id: sid,
    day: params.get("day"),
    revenue: 0,
    expenses: 0,
    calculator_expenses: 0,
    additional_expenses: 0,
    cash: 0,
    card: 0,
    unknown: 0,
    cash_count: 0,
    card_count: 0,
    cancelled: 0,
    order_count: orders.length,
    gift_count: 0,
    check_count: 0,
    min_check: 0,
    max_check: 0,
    avg_check: 0,
    first_order: "",
    last_order: "",
    drinks_amount: 0,
    food_amount: 0,
    drinks: [],
    food: [],
    categories: [],
    expense_groups: [],
    expense_details: [],
    note: "Подарунки не входять у найменший та середній чек. Скасування позиції не реєструє повернення коштів. Решта віднімається від готівки. Витрати — за обраний період.",
  };
  const checks = [],
    category = new Map(),
    drinks = new Map(),
    food = new Map();
  const sum = (map, name, i) => {
    const v = map.get(name) || { name, qty: 0, amount: 0 };
    v.qty += i.qty;
    v.amount += i.price * i.qty;
    map.set(name, v);
  };
  for (const o of orders) {
    const total = o.items.reduce((s, i) => s + i.price * i.qty, 0);
    r.revenue += total;
    if (!r.max_check_order || total > r.max_check) {
      r.max_check = total;
      r.max_check_order = {
        guest: o.guest || "",
        items: o.items.filter((i) => i.status !== "cancelled").map(({name, qty}) => ({name, qty})),
      };
    }
    if (o.gift) r.gift_count++;
    else checks.push(total);
    if (!r.first_order || o.created < r.first_order) r.first_order = o.created;
    if (o.created > r.last_order) r.last_order = o.created;
    if (o.payment) {
      r.cash += o.payment.cash_amount;
      r.card += o.payment.card_amount;
      if (o.payment.cash_given > 0) r.cash_count++;
      if (o.payment.card_amount > 0) r.card_count++;
    } else r.unknown += total;
    for (const i of o.items) {
      if (i.status === "cancelled") {
        r.cancelled += i.price * i.qty;
        continue;
      }
      sum(category, i.category || (i.route === "bar" ? "Напої" : "Їжа"), i);
      sum(i.route === "bar" ? drinks : food, i.name, i);
      r[i.route === "bar" ? "drinks_amount" : "food_amount"] += i.price * i.qty;
    }
  }
  const groups = new Map();
  for (const e of d.calculator_expenses.filter((e) => selected(e, params))) {
    r.expenses += e.cost;
    r[
      e.kind === "additional" ? "additional_expenses" : "calculator_expenses"
    ] += e.cost;
    if (e.kind !== "additional") continue;
    r.expense_details.push(e);
    const label =
      text(e.note || "", 200).replace(/\s+/g, " ") || "Додаткові витрати";
    const key = label.toLowerCase(),
      group = groups.get(key) || { note: label, cost: 0 };
    group.cost += e.cost;
    groups.set(key, group);
  }
  r.expense_groups = [...groups.values()];
  r.net_revenue = r.revenue - r.expenses;
  r.check_count = checks.length;
  if (checks.length) {
    r.min_check = Math.min(...checks);
    r.avg_check = Math.round(checks.reduce((a, b) => a + b, 0) / checks.length);
  }
  r.duration_seconds = r.first_order
    ? (Date.parse(r.last_order.replace(" ", "T") + "Z") -
        Date.parse(r.first_order.replace(" ", "T") + "Z")) /
      1000
    : 0;
  if (params.get("live") === "1")
    r.live = liveSession(
      orders,
      sid === d.active_session,
      d.sessions.find((entry) => entry.id === sid)?.ended,
    );
  r.categories = [...category.values()];
  r.drinks = [...drinks.values()];
  r.food = [...food.values()];
  return r;
}
