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
    !target.closest("#main") ||
    !!target.closest(
      "input,textarea,select,button,a,[contenteditable=true],.order-timeline-scroll,.report-table,.report-table-wrap",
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
      statisticsGestureBlocked(event.target) ||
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
    if (!touch || statisticsGestureBlocked(event.target) || statsTab !== g.tab)
      return;
    const dx = touch.clientX - g.x,
      dy = touch.clientY - g.y;
    if (
      Math.abs(dx) < Math.max(60, Math.min(100, innerWidth * 0.15)) ||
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
  const end = Math.floor(Date.parse(live.generated_at) / 60000) * 60000,
    start = end - 59 * 60000;
  const cashes = allLocations().filter((l) => l.kind === "cash");
  const list = (live.events || [])
    .filter((e) => {
      const at = Date.parse(e.created.replace(" ", "T") + "Z");
      return at >= start && at < end + 60000;
    })
    .sort((a, b) => b.created.localeCompare(a.created) || b.id - a.id);
  const time = (t) =>
    new Date(t).toLocaleTimeString("uk-UA", {
      hour: "2-digit",
      minute: "2-digit",
    });
  return `<section class="order-timeline"><h3>Замовлення · хвилинна лінійка</h3><div class="order-timeline-scroll" tabindex="0" aria-label="Хвилинна лінійка"><div class="minute-ruler"><div class="minute-ticks">${Array.from({ length: 60 }, (_, n) => `<time style="left:${(n / 60) * 100}%">${time(start + n * 60000)}</time>`).join("")}</div>${cashes
    .map((c, index) => {
      const bins = new Map();
      for (const e of live.events || []) {
        const at =
          Math.floor(Date.parse(e.created.replace(" ", "T") + "Z") / 60000) *
          60000;
        if (e.cash_location !== c.id || at < start || at > end) continue;
        const rows = bins.get(at) || [];
        rows.push(e);
        bins.set(at, rows);
      }
      return `<div class="minute-lane" data-popup-side="${index < cashes.length / 2 ? "above" : "below"}"><b>${esc(c.name)}</b>${[...bins].map(([at, orders]) => `<details data-timeline-slot="${c.id}-${at}" style="grid-column:${1 + (at - start) / 60000}"><summary aria-label="${orders.length} замовлень, ${time(at)}">${timelineProducts(orders)}</summary><div class="timeline-popup" popover="manual"><b>${time(at)}</b>${orders.map((e) => `<p><strong>${esc(e.guest || "Гість")}</strong> · №${e.id} · ${money(e.payment?.total ?? e.items.filter((i) => i.status !== "cancelled").reduce((total, i) => total + i.qty * i.price, 0))}</p>${e.items.map((i) => `<p>${i.qty} × ${esc(i.name)}${i.status === "cancelled" ? " · скасовано" : ""}</p>`).join("")}`).join("")}</div></details>`).join("")}</div>`;
    })
    .join(
      "",
    )}</div></div><p class="muted">Остання година · крок 1 хв · до 500 останніх чеків. Натисніть іконки, щоб переглянути позиції.</p><details class="minute-list"><summary>Замовлення за останню годину списком</summary><ol>${list.map((e) => `<li><b>${time(Date.parse(e.created.replace(" ", "T") + "Z"))}</b> · ${esc(locationInfo(e.cash_location)?.name || "Архівна каса")} · №${e.id} <span>${e.items.map((i) => `${i.qty} × ${esc(i.name)}${i.status === "cancelled" ? " (скасовано)" : ""}`).join(", ")}</span></li>`).join("")}</ol>${list.length ? "" : '<p class="muted">Замовлень немає</p>'}</details></section>`;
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
        Math.floor(Date.parse(e.created.replace(" ", "T") + "Z") / 300000) *
        300000,
      m = minutes.get(minute) || {
        time: new Date(minute).toISOString(),
        orders: 0,
        qty: 0,
        amount: 0,
        price: 0,
      };
    m.orders++;
    m.qty += e.items
      .filter((i) => i.status !== "cancelled")
      .reduce((n, i) => n + i.qty, 0);
    m.amount += e.items
      .filter((i) => i.status !== "cancelled")
      .reduce((n, i) => n + (i.price || 0) * i.qty, 0);
    m.price = m.qty ? m.amount / m.qty : 0;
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
  const last = Math.floor(Date.parse(r.live.generated_at) / 300000) * 300000;
  const first = Math.max(
    last - 11 * 300000,
    Math.min(last, ...[...minutes.values()].map((m) => Date.parse(m.time))),
  );
  for (let at = first; at <= last; at += 300000) {
    const key = at;
    timeRows.push(
      minutes.get(key) || {
        time: new Date(at).toISOString(),
        orders: 0,
        qty: 0,
        amount: 0,
        price: 0,
      },
    );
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
  return `<section class="live-card"><h3>Порівняння кас, видач і напоїв</h3><div class="row"><select aria-label="Групування" onchange="analyticsChanged('group',this.value)">${options(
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
    )}</select></div><p class="muted">Без скасованих позицій. Детальні порівняння — за останніми 500 чеками поточної сесії. Спільні видачі враховують спільне замовлення у кожному напрямку.</p></section>${liveBreakdown("comparison", "Порівняння", rows, ["amount", "price"].includes(analyticsMetric))}${liveChart("Час і " + { orders: "кількість замовлень", qty: "порції", amount: "сума", price: "ціна порції" }[analyticsMetric], timeRows, analyticsMetric, ["amount", "price"].includes(analyticsMetric), 300)}${liveBreakdown("drinks", "Напої", portions(drinkGroups), false)}${liveBreakdown("food", "Їжа", portions(foodGroups), false)}${liveBreakdown(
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
