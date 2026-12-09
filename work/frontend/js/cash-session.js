function setLocationColor(color) {
  if (!/^#[a-f0-9]{6}$/i.test(color)) return;
  const native = document.querySelector("#locationColor");
  if (!native) return;
  native.value = color;
  const hex = document.querySelector("#locationColorHex");
  hex.value = color.toUpperCase();
  hex.setCustomValidity("");
  for (const [n, channel] of ["R", "G", "B"].entries()) {
    const input = document.querySelector("#color" + channel);
    input.value = parseInt(color.slice(1 + n * 2, 3 + n * 2), 16);
    input.setCustomValidity("");
  }
  const preview = document.querySelector("#locationColorPreview");
  preview.style.background = color;
  preview.style.color = locationTextColor(color);
}
function bindLocationColor() {
  document.querySelector("#locationColor").oninput = (e) =>
    setLocationColor(e.target.value);
  const hex = document.querySelector("#locationColorHex");
  hex.oninput = () => {
    const color = "#" + hex.value.replace(/^#/, "");
    hex.setCustomValidity(
      /^#[a-f0-9]{6}$/i.test(color)
        ? ""
        : "Введіть 6 цифр HEX, наприклад #78563F",
    );
    if (hex.checkValidity()) setLocationColor(color);
  };
  for (const channel of ["R", "G", "B"])
    document.querySelector("#color" + channel).oninput = () => {
      const fields = ["R", "G", "B"].map((c) =>
        document.querySelector("#color" + c),
      );
      if (fields.some((field) => !field.value || !field.checkValidity()))
        return;
      setLocationColor(
        "#" +
          fields
            .map((field) => Number(field.value).toString(16).padStart(2, "0"))
            .join(""),
      );
    };
}
function orderTimeline(live) {
  const interval = 300000;
  const end = Math.floor(Date.parse(live.generated_at) / interval) * interval;
  const start = end - 11 * interval;
  const events = (live.events || []).filter(
    (event) => Date.parse(event.created.replace(" ", "T") + "Z") >= start,
  );
  const cashes = allLocations().filter((l) => l.kind === "cash");
  for (const event of events)
    if (!cashes.some((c) => c.id === event.cash_location))
      cashes.push({ id: event.cash_location, name: "Архівна каса" });
  const time = (at) =>
    new Date(at).toLocaleTimeString("uk-UA", {
      hour: "2-digit",
      minute: "2-digit",
    });
  const buckets = Array.from({ length: 12 }, (_, n) => start + n * interval);
  return `<section class="order-timeline"><h3>Що замовляють · остання година</h3><div class="order-timeline-scroll" tabindex="0" aria-label="Таймлайн замовлень по касах"><div class="order-timeline-grid"><span class="timeline-cash-label">Каса / час</span>${buckets.map((at) => `<time>${time(at)}</time>`).join("")}${cashes
    .map(
      (cash) =>
        `<b class="timeline-cash-label">${esc(cash.name)}</b>${buckets
          .map((at) => {
            const orders = events.filter(
              (e) =>
                e.cash_location === cash.id &&
                Math.floor(
                  Date.parse(e.created.replace(" ", "T") + "Z") / interval,
                ) *
                  interval ===
                  at,
            );
            if (!orders.length)
              return '<div class="timeline-slot is-empty"><span aria-label="Немає замовлень">—</span></div>';
            const products = new Map();
            for (const o of orders)
              for (const i of o.items)
                if (i.status !== "cancelled")
                  products.set(i.name, (products.get(i.name) || 0) + i.qty);
            const lines = [...products].map(
              ([name, qty]) => `${qty} × ${name}`,
            );
            return `<details class="timeline-slot" data-timeline-slot="${esc(cash.id)}-${at}"><summary><b>${orders.length} зам.</b><span>${esc(lines.slice(0, 2).join(", ") || "Скасовано")}</span></summary><div>${lines.map((line) => `<p>${esc(line)}</p>`).join("")}<small>Чеки: ${orders.map((o) => "№" + o.id).join(", ")}</small></div></details>`;
          })
          .join("")}`,
    )
    .join(
      "",
    )}</div></div><p class="muted tiny">Крок — 5 хвилин. Натисніть блок для всіх позицій. Показано до 500 останніх замовлень сесії.</p></section>`;
}

// Swipe only after a deliberate horizontal gesture. Scrollable timelines,
// tables, editable fields, controls and the device edge keep their own gestures.
let statisticsGesture = null,
  statisticsClickUntil = 0;
function statisticsGestureBlocked(target) {
  return (
    view !== "history" ||
    busy ||
    document.body.classList.contains("drawer-open") ||
    !!document.querySelector("#orderDialog") ||
    !target.closest?.("#main") ||
    !!target.closest(
      "input,textarea,select,button:not(.stats-tabs button),a,[contenteditable=true],.live-line-scroll,.order-timeline-scroll,.report-table,.report-table-wrap",
    )
  );
}
document.addEventListener(
  "touchstart",
  (event) => {
    statisticsGesture = null;
    if (event.touches.length !== 1 || statisticsGestureBlocked(event.target))
      return;
    const touch = event.touches[0];
    if (touch.clientX < 24 || touch.clientX > innerWidth - 24) return;
    statisticsGesture = {
      x: touch.clientX,
      y: touch.clientY,
      id: touch.identifier,
      tab: statsTab,
      started: performance.now(),
      axis: null,
    };
  },
  { capture: true, passive: true },
);
document.addEventListener(
  "touchmove",
  (event) => {
    const g = statisticsGesture;
    if (!g) return;
    if (
      event.touches.length !== 1 ||
      view !== "history" ||
      statsTab !== g.tab
    ) {
      statisticsGesture = null;
      return;
    }
    const touch = [...event.touches].find((t) => t.identifier === g.id);
    if (!touch) return;
    const dx = touch.clientX - g.x,
      dy = touch.clientY - g.y;
    if (!g.axis && Math.max(Math.abs(dx), Math.abs(dy)) > 12)
      g.axis =
        Math.abs(dx) > Math.abs(dy) * 1.5
          ? "horizontal"
          : Math.abs(dy) > Math.abs(dx) * 1.2
            ? "vertical"
            : null;
    if (g.axis === "horizontal") {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },
  { capture: true, passive: false },
);
document.addEventListener(
  "touchend",
  (event) => {
    const g = statisticsGesture;
    statisticsGesture = null;
    if (!g || g.axis !== "horizontal") return;
    event.preventDefault();
    event.stopImmediatePropagation();
    statisticsClickUntil = Date.now() + 350;
    const touch = [...event.changedTouches].find((t) => t.identifier === g.id);
    if (!touch || view !== "history" || statsTab !== g.tab) return;
    const dx = touch.clientX - g.x,
      dy = touch.clientY - g.y;
    if (
      Math.abs(dx) < Math.max(44, Math.min(80, innerWidth * 0.13)) ||
      Math.abs(dx) < Math.abs(dy) * 1.5 ||
      performance.now() - g.started > 1200
    )
      return;
    const tabs = statisticsTabs,
      n = tabs.indexOf(g.tab) + (dx < 0 ? 1 : -1);
    if (n >= 0 && n < tabs.length) statsTabChange(tabs[n]);
  },
  { capture: true, passive: false },
);
document.addEventListener(
  "touchcancel",
  () => {
    statisticsGesture = null;
  },
  { capture: true, passive: true },
);
document.addEventListener(
  "click",
  (event) => {
    if (
      view === "history" &&
      Date.now() < statisticsClickUntil &&
      event.target.closest("#main")
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },
  true,
);
window.addEventListener("resize", () => {
  statisticsGesture = null;
});

function editSessionName() {
  const id = Number(statsSelection),
    session = data.sessions.find((s) => s.id === id);
  if (!session) return;
  closeOrderDialog(true);
  const box = document.createElement("div");
  box.id = "orderDialog";
  box.className = "order-dialog";
  box.innerHTML = `<form class="order-dialog-card" role="dialog" aria-modal="true" aria-label="Назва сесії"><h2>Назва сесії</h2><input id="editSessionTitle" aria-label="Назва сесії" maxlength="100" required value="${esc(session.name)}"><div class="row"><button type="button" onclick="closeOrderDialog()">Скасувати</button><button class="primary">Зберегти</button></div></form>`;
  document.body.append(box);
  openOrderDialog(box);
  box.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    try {
      await post("session/rename", {
        id,
        name: box.querySelector("input").value,
      });
      closeOrderDialog();
      statistics();
    } catch (error) {
      toast(error.message);
    }
  };
}
function timelineProducts(orders) {
  return orders
    .flatMap((order) =>
      order.items.flatMap((item) => {
        const drink = item.route === "bar";
        const name = item.name.toLocaleLowerCase("uk-UA");
        const icon = !drink
          ? "🥐"
          : /матч|чай|зелений/.test(name)
            ? "🍵"
            : /сік|лимонад|айс|фреш/.test(name)
              ? "🥤"
              : "☕";
        return Array.from(
          { length: item.qty },
          () =>
            `<span class="timeline-product${item.status === "cancelled" ? " timeline-cancelled" : ""}" title="${esc(item.name)}" aria-hidden="true">${icon}</span>`,
        );
      }),
    )
    .join("");
}

function minuteTimeline(live) {
  const list = [...(live.events || [])].sort(
    (a, b) => b.created.localeCompare(a.created) || b.id - a.id,
  );
  if (!list.length)
    return '<section class="order-timeline"><h3>Хвилинна лінійка</h3><p>У цій сесії ще немає замовлень.</p></section>';
  const minute = (order) =>
    Math.floor(Date.parse(order.created.replace(" ", "T") + "Z") / 60000);
  const start = minute(list.at(-1)),
    end = minute(list[0]),
    columns = end - start + 1;
  const step = Math.max(1, Math.ceil(columns / 600));
  const ticks = Array.from(
    { length: Math.ceil((columns - 1) / step) },
    (_, index) => index * step,
  );
  ticks.push(columns - 1);
  const cashes = allLocations().filter((l) => l.kind === "cash");
  for (const order of list)
    if (!cashes.some((cash) => cash.id === order.cash_location))
      cashes.push({ id: order.cash_location, name: "Архівна каса" });
  const time = (t) =>
    new Date(t).toLocaleTimeString("uk-UA", {
      hour: "2-digit",
      minute: "2-digit",
    });
  return `<section class="order-timeline" aria-label="Хвилинна лінійка"><div class="order-timeline-scroll" tabindex="0" aria-label="Хвилинна лінійка"><div class="minute-ruler" style="--minutes:${columns}"><div class="minute-ticks">${ticks.map((n) => `<time style="left:${(n / columns) * 100}%">${time((start + n) * 60000)}</time>`).join("")}</div>${cashes
    .map((c, index) => {
      const bins = new Map();
      for (const e of list) {
        const at = minute(e);
        if (e.cash_location !== c.id || at < start || at > end) continue;
        const rows = bins.get(at) || [];
        rows.push(e);
        bins.set(at, rows);
      }
      const rows = Math.max(
        1,
        ...[...bins.values()].map((orders) =>
          Math.ceil(
            orders.reduce(
              (sum, order) =>
                sum + order.items.reduce((n, item) => n + item.qty, 0),
              0,
            ) / 3,
          ),
        ),
      );
      return `<div class="minute-lane" style="min-height:${32 + rows * 24}px" data-popup-side="${index < cashes.length / 2 ? "above" : "below"}"><b>${esc(c.name)}</b>${[...bins].map(([at, orders]) => `<details data-timeline-slot="${c.id}-${at}" style="left:${((at - start) / columns) * 100}%"><summary aria-label="${orders.length} замовлень, ${time(at * 60000)}">${timelineProducts(orders)}</summary><div class="timeline-popup" popover="manual"><b>${time(at * 60000)}</b>${orders.map((e) => `<p><strong>${esc(e.guest || "Гість")}</strong> · №${e.id} · ${money(e.payment?.total ?? e.items.filter((i) => i.status !== "cancelled").reduce((total, i) => total + i.qty * i.price, 0))}</p>${e.items.map((i) => `<p>${i.qty} × ${esc(i.name)}${i.status === "cancelled" ? " · скасовано" : ""}</p>`).join("")}`).join("")}</div></details>`).join("")}</div>`;
    })
    .join(
      "",
    )}</div></div><p class="muted">Від першого до останнього замовлення · крок 1 хв. Натисніть іконки, щоб переглянути позиції.</p>${sessionOrdersTable(list, time)}</section>`;
}

function sessionOrdersTable(orders, time) {
  return `<div class="minute-list"><button type="button" aria-expanded="false" aria-controls="sessionOrdersTable" onclick="toggleSessionOrders(this)">Замовлення сесії <span aria-hidden="true">⌄</span></button><div class="session-orders-reveal" id="sessionOrdersTable" inert><div><div class="report-table-wrap" role="region" aria-label="Замовлення сесії" tabindex="0"><table class="report-table session-orders-table"><thead><tr><th>Час</th><th>№</th><th>Каса</th><th>Гість</th><th>Позиції</th><th>Сума</th></tr></thead><tbody>${orders
    .map((e) => {
      const total =
        e.payment?.total ??
        e.items.reduce(
          (sum, item) =>
            sum + (item.status === "cancelled" ? 0 : item.qty * item.price),
          0,
        );
      const items = e.items
        .map(
          (item) =>
            item.qty +
            " × " +
            esc(item.name) +
            (item.status === "cancelled" ? " (скасовано)" : ""),
        )
        .join(", ");
      return `<tr><td data-label="Час">${time(Date.parse(e.created.replace(" ", "T") + "Z"))}</td><td data-label="№">${e.id}</td><td data-label="Каса">${esc(locationInfo(e.cash_location)?.name || "Архівна каса")}</td><td data-label="Гість">${esc(e.guest || "Гість")}</td><td data-label="Позиції">${items}</td><td data-label="Сума">${money(total)}</td></tr>`;
    })
    .join("")}</tbody></table></div></div></div></div>`;
}
function toggleSessionOrders(
  button,
  open = button.getAttribute("aria-expanded") === "false",
) {
  button.setAttribute("aria-expanded", String(open));
  button.nextElementSibling.inert = !open;
}

let analyticsGroup = "cash",
  analyticsMetric = "orders",
  analyticsSource = "all",
  paymentMetric = "amount";
function analyticsChanged(key, value) {
  if (key === "group") analyticsGroup = value;
  if (key === "metric") analyticsMetric = value;
  if (key === "source") analyticsSource = value;
  if (key === "payment") paymentMetric = value;
  if (liveStatsLast) replaceStatistics(liveStatisticsMarkup(liveStatsLast.r));
}
function interactiveAnalytics(r) {
  if (
    analyticsSource !== "all" &&
    !allLocations().some((l) => l.kind === "cash" && l.id === analyticsSource)
  )
    analyticsSource = "all";
  const events = (r.live.events || []).filter(
      (e) => analyticsSource === "all" || e.cash_location === analyticsSource,
    ),
    groups = new Map(),
    minutes = new Map();
  for (const e of events) {
    const minute =
        Math.floor(
          Date.parse(e.created.replace(" ", "T") + "Z") / chartMinute,
        ) * chartMinute,
      m = minutes.get(minute) || {
        time: new Date(minute).toISOString(),
        qty: 0,
      };
    for (const item of e.items) {
      if (item.status === "cancelled") continue;
      m.qty += item.qty;
    }
    minutes.set(minute, m);
    const keys = new Map();
    for (const i of e.items) {
      if (i.status === "cancelled") continue;
      const ids =
        analyticsGroup === "cash"
          ? [e.cash_location]
          : analyticsGroup === "delivery"
            ? (i.destinations || []).map((d) => d.id)
            : [i.name];
      for (const id of new Set(ids)) {
        if (analyticsGroup === "drinks" && i.route !== "bar") continue;
        const row = keys.get(id) || { qty: 0, amount: 0 };
        row.qty += i.qty;
        row.amount += (i.price || 0) * i.qty;
        keys.set(id, row);
      }
    }
    for (const [id, line] of keys) {
      const row = groups.get(id) || {
        name:
          locationInfo(id)?.name ||
          (analyticsGroup === "cash"
            ? "Архівна каса"
            : analyticsGroup === "delivery"
              ? "Архівна видача"
              : id),
        orders: 0,
        qty: 0,
        amount: 0,
      };
      row.orders++;
      row.qty += line.qty;
      row.amount += line.amount;
      groups.set(id, row);
    }
  }
  const timeRows = [];
  const zero = (at) => ({ time: new Date(at).toISOString(), qty: 0 });
  for (const at of [...minutes.keys()].sort((a, b) => a - b)) {
    const previous = Date.parse(timeRows.at(-1)?.time);
    if (at - previous > 1440 * chartMinute) {
      timeRows.push(zero(previous + chartMinute), zero(at - chartMinute));
    } else {
      for (let t = previous + chartMinute; t < at; t += chartMinute)
        timeRows.push(zero(t));
    }
    timeRows.push(minutes.get(at));
  }
  const options = (values, selected) =>
    values
      .map(
        ([id, label]) =>
          `<option value="${id}" ${id === selected ? "selected" : ""}>${label}</option>`,
      )
      .join("");
  const rows = [...groups.values()].map((g) => ({
    name: g.name,
    value:
      analyticsMetric === "price"
        ? g.qty
          ? g.amount / g.qty
          : 0
        : g[analyticsMetric],
  }));
  const drinkGroups = new Map(),
    foodGroups = new Map();
  for (const e of events)
    for (const i of e.items) {
      if (i.status === "cancelled") continue;
      const group = i.route === "bar" ? drinkGroups : foodGroups;
      group.set(i.name, (group.get(i.name) || 0) + i.qty);
    }
  const portions = (group) =>
    [...group].map(([name, value]) => ({ name, value }));
  const totals =
    analyticsSource === "all"
      ? {
          cash: r.cash,
          card: r.card,
          cash_count: r.cash_count,
          card_count: r.card_count,
        }
      : events.reduce(
          (v, e) => {
            v.cash += e.payment?.cash_amount || 0;
            v.card += e.payment?.card_amount || 0;
            v.cash_count +=
              (e.payment?.cash_given ?? e.payment?.cash_amount ?? 0) > 0
                ? 1
                : 0;
            v.card_count += e.payment?.card_amount > 0 ? 1 : 0;
            return v;
          },
          { cash: 0, card: 0, cash_count: 0, card_count: 0 },
        );
  const payments =
    paymentMetric === "amount"
      ? [
          { name: "Готівка", value: totals.cash },
          { name: "Картка", value: totals.card },
        ]
      : [
          { name: "Готівка", value: totals.cash_count },
          { name: "Картка", value: totals.card_count },
        ];
  return `${liveBreakdown(
    "comparison",
    "Порівняння",
    rows,
    ["amount", "price"].includes(analyticsMetric),
    `<div class="row"><select aria-label="Групування" onchange="analyticsChanged('group',this.value)">${options(
      [
        ["cash", "Каси"],
        ["delivery", "Видачі / бариста"],
        ["drinks", "Напої"],
        ["products", "Усі позиції"],
      ],
      analyticsGroup,
    )}</select><select aria-label="Показник" onchange="analyticsChanged('metric',this.value)">${options(
      [
        ["orders", "Замовлення"],
        ["qty", "Порції"],
        ["amount", "Сума"],
        ["price", "Ціна порції"],
      ],
      analyticsMetric,
    )}</select><select aria-label="Каса для порівняння" onchange="analyticsChanged('source',this.value)"><option value="all">Усі каси</option>${allLocations()
      .filter((l) => l.kind === "cash")
      .map(
        (l) =>
          `<option value="${l.id}" ${analyticsSource === l.id ? "selected" : ""}>${esc(l.name)}</option>`,
      )
      .join(
        "",
      )}</select></div><p class="muted">Без скасованих позицій. Детальні порівняння — за чеками вибраної сесії. Спільні видачі враховують спільне замовлення у кожному напрямку.</p>`,
  )}${liveChart(timeRows)}${liveBreakdown("drinks", "Напої", portions(drinkGroups), false)}${liveBreakdown("food", "Їжа", portions(foodGroups), false)}${liveBreakdown(
    "payment",
    "Оплата",
    payments,
    paymentMetric === "amount",
    `<select aria-label="Показник оплати" onchange="analyticsChanged('payment',this.value)">${options(
      [
        ["amount", "Сума"],
        ["count", "Кількість оплат"],
      ],
      paymentMetric,
    )}</select>`,
  )}`;
}

function positionTimelinePopup(slot) {
  const panel = slot.querySelector(".timeline-popup");
  const anchor = slot.querySelector("summary").getBoundingClientRect();
  const above = slot.closest(".minute-lane").dataset.popupSide === "above";
  panel.style.left =
    Math.max(8, Math.min(anchor.left, innerWidth - panel.offsetWidth - 8)) +
    "px";
  panel.style.top =
    Math.max(
      8,
      Math.min(
        above ? anchor.top - panel.offsetHeight - 8 : anchor.bottom + 8,
        innerHeight - panel.offsetHeight - 8,
      ),
    ) + "px";
}
document.addEventListener(
  "toggle",
  (event) => {
    const slot = event.target;
    if (!slot.matches?.("[data-timeline-slot]")) return;
    const panel = slot.querySelector(".timeline-popup");
    if (!slot.open) {
      panel.hidePopover?.();
      return;
    }
    document.querySelectorAll("[data-timeline-slot][open]").forEach((other) => {
      if (other !== slot) other.open = false;
    });
    panel.showPopover?.();
    positionTimelinePopup(slot);
  },
  true,
);
document.addEventListener("pointerdown", (event) => {
  if (event.target.closest?.("[data-timeline-slot]")) return;
  document
    .querySelectorAll("[data-timeline-slot][open]")
    .forEach((slot) => (slot.open = false));
});
document.addEventListener(
  "scroll",
  (event) => {
    if (event.target.closest?.(".timeline-popup")) return;
    document
      .querySelectorAll("[data-timeline-slot][open]")
      .forEach(positionTimelinePopup);
  },
  true,
);
