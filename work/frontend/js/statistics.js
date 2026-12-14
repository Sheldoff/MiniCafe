const statisticsTabs = ["report", "visitors", "orders", "online"];

async function setItemStatus(id, status) {
  try {
    await post("status", { id, status });
  } catch (e) {
    toast(e.message);
  }
}

function localDay() {
  let d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}

function statQuery() {
  return statsSelection.startsWith("day:")
    ? "day=" +
        encodeURIComponent(statsSelection.slice(4)) +
        "&tz=" +
        -new Date().getTimezoneOffset()
    : "session=" + encodeURIComponent(statsSelection);
}

function statsFilter(value) {
  historyPage = 0;
  statsSelection = value;
  statistics();
}

let statsTabDirection = 1;
function statsTabChange(tab) {
  statsTabDirection =
    statisticsTabs.indexOf(tab) >= statisticsTabs.indexOf(statsTab) ? 1 : -1;
  statsTab = tab;
  statistics();
}

function statisticsHeading(current) {
  return `<div class="stats-heading"><h2>Статистика</h2></div>`;
}

async function statistics() {
  clearTimeout(liveStatsTimer);
  if (!hasServerState) return;
  let sessions = data.sessions || [],
    current = data.active_session || 0;
  if (
    !statsSelection ||
    (!statsSelection.startsWith("day:") &&
      !sessions.some((s) => String(s.id) === statsSelection))
  )
    statsSelection = current
      ? String(current)
      : sessions.length
        ? String(sessions[sessions.length - 1].id)
        : "day:" + localDay();
  const online = statsTab === "online";
  if (online && statsSelection.startsWith("day:"))
    statsSelection = current
      ? String(current)
      : sessions.length
        ? String(sessions.at(-1).id)
        : statsSelection;
  let today = "day:" + localDay(),
    serial = ++statsRequest;
  ++historyRequest;
  if (!document.querySelector("#statisticsContent"))
    document.querySelector("#main").innerHTML =
      `<div class="stats-tabs" role="group" aria-label="Вигляд статистики"><button onclick="statsTabChange('report')">Звіт</button><button onclick="statsTabChange('visitors')">Відвідувачі</button><button onclick="statsTabChange('orders')">Замовлення</button><button onclick="statsTabChange('online')">Онлайн</button></div><div class="stats-top">${statisticsHeading(current)}</div><div class="stats-select"><label class="stats-period"><select aria-label="Період статистики" onchange="statsFilter(this.value)"></select></label><form id="sessionNameForm" class="session-name-form"><label class="session-name-hidden">Назва сесії<input id="sessionName" maxlength="100" required autocomplete="off"></label><button type="submit" aria-label="Редагувати назву сесії" onclick="event.preventDefault();editSessionName()">✎</button></form><button class="stats-end-session" onclick="endSession()">Завершити сесію</button></div><div id="statisticsContent"><div class="stats-initial" aria-label="Завантаження статистики"></div></div>`;
  let header = document.querySelector(".stats-top");
  if (header.dataset.current !== String(current)) {
    header.innerHTML = statisticsHeading(current);
    header.dataset.current = String(current);
  }
  let select = document.querySelector(".stats-select select"),
    signature = JSON.stringify(sessions) + today + online;
  if (select.dataset.signature !== signature) {
    select.innerHTML = `${online ? "" : `<option value="${today}">Сьогодні · ${localDay()}</option>`}${[
      ...sessions,
    ]
      .reverse()
      .map(
        (s) =>
          `<option value="${s.id}">${esc(s.name)} · ${s.legacy ? "історія" : s.ended ? "завершена" : "відкрита"}</option>`,
      )
      .join("")}`;
    select.dataset.signature = signature;
  }
  select.value = statsSelection;
  const selectedSession = sessions.find((s) => String(s.id) === statsSelection),
    nameForm = document.querySelector("#sessionNameForm"),
    nameField = document.querySelector("#sessionName");
  nameForm.hidden = online || !selectedSession;
  if (
    selectedSession &&
    (nameField.dataset.session !== String(selectedSession.id) ||
      document.activeElement !== nameField)
  ) {
    nameField.value = selectedSession.name;
    nameField.dataset.session = String(selectedSession.id);
  }
  nameForm.onsubmit = async (e) => {
    e.preventDefault();
    if (!selectedSession) return;
    const b = nameForm.querySelector("button");
    b.disabled = true;
    try {
      await post("session/rename", {
        id: selectedSession.id,
        name: nameField.value,
      });
      toast("Назву збережено", true);
    } catch (error) {
      toast(error.message);
    } finally {
      b.disabled = false;
    }
  };
  document.querySelector(".stats-end-session").hidden = online || !current;
  select.disabled = online && !sessions.length;
  document.querySelector(".stats-select").hidden =
    statsTab === "visitors" || (online && !sessions.length);
  document.querySelectorAll(".stats-tabs button").forEach((button, i) => {
    let selected = statisticsTabs[i] === statsTab;
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  let content = document.querySelector("#statisticsContent");
  content.classList.add("stats-loading");
  content.setAttribute("aria-busy", "true");
  if (statsTab === "online") {
    liveStatistics(selectedSession?.id || 0, serial);
    return;
  }
  if (statsTab === "visitors") {
    renderVisitorDirectory();
    return;
  }
  if (statsTab === "orders") {
    historyCompact();
    return;
  }
  try {
    let r = await fetch("/api/stats?" + statQuery(), {
        headers: auth,
        cache: "no-store",
      }),
      report = await r.json();
    if (!r.ok) throw Error(report.error);
    if (serial !== statsRequest || view !== "history" || statsTab !== "report")
      return;
    statsCurrent = report;
    const deletable = selectedSession || sessions.find((s) => s.id === current);
    replaceStatistics(
      reportMarkup(report) +
        `<div class="report-actions"><p>Підсумки обраного періоду</p><div class="report-action-buttons"><button class="primary" aria-label="Завантажити статистику PDF" onclick="exportStatistics()">${settingsIconSvgs.download}Завантажити PDF</button>${deletable ? `<button class="remove" onclick="deleteStatisticsSession(${deletable.id}, this)">Видалити поточну сесію</button>` : ""}</div></div>`,
    );
  } catch (e) {
    if (serial === statsRequest && view === "history" && statsTab === "report")
      replaceStatistics('<p class="calc-invalid">' + esc(e.message) + "</p>");
  }
}

async function historyCompact() {
  let request = ++historyRequest,
    selection = statsSelection;
  try {
    let r = await fetch(
        "/api/history?" + statQuery() + "&page=" + historyPage,
        { headers: auth, cache: "no-store" },
      ),
      j = await r.json();
    if (!r.ok) throw Error(j.error);
    if (
      request !== historyRequest ||
      view !== "history" ||
      statsTab !== "orders" ||
      selection !== statsSelection
    )
      return;
    renderHistoryCompact(j.orders, j.total, j.has_next);
  } catch (e) {
    if (
      request === historyRequest &&
      selection === statsSelection &&
      view === "history" &&
      statsTab === "orders"
    )
      replaceStatistics('<p class="calc-invalid">' + esc(e.message) + "</p>");
  }
}

function renderHistoryCompact(orders, total, hasNext) {
  replaceStatistics(
    `<div class="stats-history-heading"><h3>Історія замовлень</h3><span>${total} усього</span></div><div class="history-compact">${orders.length ? orders.map((o) => `<details class="history-record" data-history-order="${o.id}"><summary><span class="grow"><b>${esc(o.guest || "Гість")} #${o.session_number ?? o.id}${o.gift ? " · 🎁" : ""}</b><small>${new Date(o.created.replace(" ", "T") + "Z").toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</small></span><b>${money(o.items.reduce((s, i) => s + i.price * i.qty, 0))}</b></summary><div class="history-body">${o.payment ? `<p class="tiny">Готівка: ${money(o.payment.cash_amount)} · Картка: ${money(o.payment.card_amount)} · Решта: ${money(o.payment.change)}</p>` : '<p class="tiny">Тип оплати до оновлення не записувався</p>'}${o.comment ? `<div class="order-note">${esc(o.comment)}</div>` : ""}${o.items.map((i) => `<div class="history-item"><span class="grow">${i.qty} × ${esc(i.name)}<small>${i.route === "bar" ? "Напій" : "Їжа"} · ${labels[i.status]}${i.note ? " · " + esc(i.note) : ""}</small></span><b>${money(i.price * i.qty)}</b>${!["delivered", "cancelled"].includes(i.status) ? `<button class="remove" onclick="cancelItem(${i.id})">Скасувати</button>` : `<button class="tiny" onclick="setItemStatus(${i.id},'new')">Повернути</button>`}</div>`).join("")}</div></details>`).join("") : '<div class="panel">За цей період замовлень немає</div>'}</div><div class="row page-controls" role="navigation" aria-label="Сторінки історії"><button onclick="historyPage--;historyCompact()" ${historyPage === 0 ? "disabled" : ""}>← Назад</button><span>Сторінка ${historyPage + 1} · Усього ${total}</span><button onclick="historyPage++;historyCompact()" ${hasNext ? "" : "disabled"}>Далі →</button></div>`,
  );
}

const reportChartMode = {
  categories: "table",
  drinks: "table",
  food: "table",
  payment: "table",
};
const reportSort = {};

function sortReportChart(key, field) {
  const previous = reportSort[key];
  reportSort[key] = {
    field,
    direction:
      previous?.field === field
        ? -previous.direction
        : field === "name"
          ? 1
          : -1,
  };
  replaceReportChart(key, '[data-report-sort="' + field + '"]');
}

function reportSortButton(key, field, label) {
  const sort = reportSort[key];
  const arrow =
    sort?.field === field ? (sort.direction === 1 ? " ↑" : " ↓") : "";
  return (
    '<button type="button" class="report-sort-button" data-report-sort="' +
    field +
    '" onclick="sortReportChart(\'' +
    key +
    "','" +
    field +
    "')\">" +
    label +
    arrow +
    "</button>"
  );
}

function reportChart(key, title, rows, total) {
  const mode = reportChartMode[key];
  const payment = key === "payment";
  const sort = reportSort[key];
  if (sort)
    rows = [...rows].sort(
      (a, b) =>
        sort.direction *
        (sort.field === "name"
          ? a.name.localeCompare(b.name, "uk")
          : a[sort.field] - b[sort.field]),
    );
  const headings = [
    ["name", "Назва"],
    ["qty", "Кількість"],
    ["amount", "Сума"],
  ];
  const sortControls = headings.map(([field, label]) =>
    reportSortButton(key, field, label),
  );
  const headingsMarkup = headings
    .map(([field], index) => {
      const direction =
        sort?.field === field
          ? sort.direction === 1
            ? "ascending"
            : "descending"
          : "none";
      return (
        '<th scope="col" aria-sort="' +
        direction +
        '">' +
        sortControls[index] +
        "</th>"
      );
    })
    .join("");
  const icons = {
    table: '<path d="M3 5h18v14H3zM3 10h18M9 10v9"/>',
    bars: '<path d="M4 20v-8m8 8V4m8 16v-6"/>',
    pie: '<path d="M12 3v9h9A9 9 0 1 1 12 3Zm3 0a9 9 0 0 1 6 6h-6Z"/>',
  };
  const labels = { table: "Таблиця", bars: "Смуги", pie: "Кругова діаграма" };
  const controls = Object.entries(icons)
    .map(
      ([id, icon]) =>
        `<button type="button" class="chart-mode" aria-label="${labels[id]}" title="${labels[id]}" aria-pressed="${id === mode}" onclick="selectReportChart('${key}','${id}')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${icon}</svg></button>`,
    )
    .join("");
  const values = rows.map((r) => ({
    name: r.name,
    value: payment ? r.amount : r.qty,
  }));
  const body =
    mode === "table"
      ? payment
        ? `<div class="metrics">${rows.map((r) => `<div class="metric"><span>${esc(r.name)}</span><b>${money(r.amount)}</b><small>${r.qty} оплат</small></div>`).join("")}</div>`
        : tableReport("", rows, total, headingsMarkup)
      : (mode === "pie" ? livePie : liveBars)(values, payment);
  return `<section class="live-card report-chart" data-report-chart="${key}"><div class="live-chart-heading"><h3>${title}</h3><div class="report-chart-modes" role="group" aria-label="${title} · вигляд">${controls}</div></div>${mode !== "table" || payment ? `<div class="report-sort-controls" aria-label="Сортування">${sortControls.join("")}</div>` : ""}${body}</section>`;
}

function selectReportChart(key, mode) {
  reportChartMode[key] = mode;
  replaceReportChart(key, '[aria-pressed="true"]');
}

function replaceReportChart(key, focusSelector) {
  if (!statsCurrent) return;
  const card = document.querySelector(`[data-report-chart="${key}"]`);
  if (!card) return;
  const fragment = document.createElement("template");
  fragment.innerHTML = reportMarkup(statsCurrent);
  const replacement = fragment.content.querySelector(
    `[data-report-chart="${key}"]`,
  );
  card.replaceWith(replacement);
  replacement.querySelector(focusSelector)?.focus({ preventScroll: true });
}

function reportMarkup(r) {
  let group = (title, metrics, css = "") =>
    `<section class="report-group ${css}"><h3>${title}</h3><div class="metrics">${metrics.map(([name, value, hint, expenseId]) => (value && typeof value === "object" ? `<div class="metric balance-metric"><span>${esc(name)}</span><div class="balance-values"><div><span>Уся каса</span><b>${money(value.gross)}</b></div><div><span>Після витрат</span><b>${money(value.net)}</b></div></div></div>` : hint === "max-check" ? `<button type="button" class="metric report-check" onclick="showLargestCheck()"><span>${esc(name)}</span><b>${value}</b></button>` : expenseId ? `<button type="button" class="metric report-expense" data-expense="${esc(expenseId)}" data-session="${r.session_id ?? ""}" onclick="editReportExpense(this)"><span>${esc(name)}</span><b>${value}</b></button>` : `<div class="metric"><span>${esc(name)}</span><b>${value}</b>${hint ? `<small>${hint}</small>` : ""}</div>`)).join("")}</div></section>`;
  return `<section id="reportDocument" class="report-document"><h2>${esc(r.title)}</h2>${group("Гроші", [["Їжа", money(r.calculator_expenses ?? r.expenses ?? 0)], ...(r.expense_details || []).map((e) => [e.note || "Додаткові витрати", money(e.cost), "", e.id]), ["Усього витрачено", money(r.expenses || 0)], ["Виручка після витрат", { gross: r.revenue, net: r.revenue - (r.expenses || 0) }]], "report-finances" + (r.revenue - (r.expenses || 0) < 0 ? " report-negative" : ""))}<button class="expense-add" onclick="additionalExpenseDialog(${Number.isInteger(r.session_id) ? r.session_id : "null"})">＋ Додаткові витрати</button>${reportChart("payment", "Оплата", [{ name: "Готівкою", amount: r.cash, qty: r.cash_count || 0 }, { name: "Карткою", amount: r.card, qty: r.card_count || 0 }, ...(r.unknown ? [{ name: "Невідомий тип", amount: r.unknown, qty: 0 }] : [])])}${group(
    "Замовлення та чеки",
    [
      ["Усього замовлень", r.order_count],
      ["Із них подарункових", r.gift_count || 0],
      [
        "Найменший чек (без подарунків)",
        r.check_count === 0 ? "—" : money(r.min_check),
      ],
      [
        "Найбільший чек",
        money(r.max_check),
        r.max_check_order ? "max-check" : "",
      ],
      [
        "Середній чек (без подарунків)",
        r.check_count === 0 ? "—" : money(r.avg_check),
      ],
    ],
  )}<section class="report-group"><h3>Час роботи</h3><div class="report-times"><p>Перше замовлення: <b>${timeText(r.first_order)}</b></p><p>Останнє замовлення: <b>${timeText(r.last_order)}</b></p><p>Час між ними: <b>${durationText(r.duration_seconds)}</b></p></div></section>${reportChart("categories", "Продажі за категоріями", r.categories || [])}${reportChart("drinks", "Напої", r.drinks, r.drinks_amount)}${reportChart("food", "Їжа", r.food, r.food_amount)}${r.cancelled ? `<p>Скасовані позиції: ${money(r.cancelled)}</p>` : ""}<details class="report-explanation"><summary>Як рахується статистика</summary><p class="report-note">${esc(r.note)}</p></details></section>`;
}

function showLargestCheck() {
  const check = statsCurrent?.max_check_order;
  if (!check) return;
  closeOrderDialog(true);
  const box = document.createElement("div");
  box.id = "orderDialog";
  box.className = "order-dialog";
  box.innerHTML =
    '<section class="order-dialog-card" role="dialog" aria-modal="true" aria-label="Найбільший чек"><h2>Найбільший чек</h2><p><strong>' +
    esc(check.guest || "Гість") +
    "</strong> · " +
    money(statsCurrent.max_check) +
    "</p><ul>" +
    check.items
      .map((item) => "<li>" + item.qty + " × " + esc(item.name) + "</li>")
      .join("") +
    '</ul><button type="button" onclick="closeOrderDialog()">Закрити</button></section>';
  document.body.appendChild(box);
  openOrderDialog(box);
  box.querySelector("button").focus();
}

function editReportExpense(button) {
  if (document.querySelector("#orderDialog")) return;
  additionalExpenseDialog(
    Number(button.dataset.session) || null,
    button.dataset.expense,
  );
}

document.addEventListener("pointerdown", (event) => {
  const button = event.target.closest?.(".report-expense");
  if (!button || event.button !== 0 || !event.isPrimary) return;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
    if (button.isConnected) editReportExpense(button);
  }, 500);
  const cancel = () => {
    clearTimeout(timer);
    controller.abort();
  };
  for (const type of ["pointerup", "pointercancel"])
    document.addEventListener(type, cancel, { signal: controller.signal });
  document.addEventListener(
    "pointermove",
    (move) => {
      if (
        Math.hypot(move.clientX - event.clientX, move.clientY - event.clientY) >
        12
      )
        cancel();
    },
    { signal: controller.signal },
  );
});

async function endSession() {
  if (
    !confirm(
      "Завершити поточну сесію? Наступна почнеться автоматично після оформлення нового замовлення.",
    )
  )
    return;
  try {
    await post("session/end", {});
    statistics();
  } catch (e) {
    toast(e.message);
  }
}

async function deleteStatisticsSession(id, button) {
  const session = (data.sessions || []).find((entry) => entry.id === id);
  if (!session || button.disabled) return;
  if (
    !confirm(
      "Видалити сесію «" +
        session.name +
        "» та її звіт? Невидані замовлення залишаться на видачі.",
    )
  )
    return;
  button.disabled = true;
  try {
    await post("session/delete", { id, confirm: true });
    if (statsSelection === String(id)) statsSelection = "day:" + localDay();
    historyPage = 0;
    if (view === "history") statistics();
    toast("Сесію видалено");
  } catch (error) {
    toast(error.message);
  } finally {
    button.disabled = false;
  }
}

function exportStatistics() {
  if (!statsCurrent) return;
  const link =
    "/api/report.pdf?" + statQuery() + "&key=" + encodeURIComponent(token);
  if (window.CafeNative) {
    location.href = link;
    return;
  }
  let a = document.createElement("a");
  a.href = link;
  a.download = "MiniCafe-report.pdf";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function additionalExpenseDialog(session, id) {
  if (additionalExpenseBusy) return;
  let existing = id
    ? (data.additional_expenses || []).find((e) => e.id === id)
    : null;
  if (id && !existing)
    return toast("Витрати вже недоступні. Оновіть сторінку.");
  closeOrderDialog(true);
  let fromCalculator = view === "calculator",
    sid = existing
      ? existing.session_id
      : Number.isInteger(session)
        ? session
        : data.active_session || null,
    found = (data.sessions || []).find((s) => s.id === sid),
    request =
      "extra-" +
      Date.now().toString(36) +
      "-" +
      Math.random().toString(36).slice(2);
  let box = document.createElement("div");
  box.id = "orderDialog";
  box.className = "order-dialog";
  box.innerHTML = `<section class="order-dialog-card" role="dialog" aria-modal="true" aria-label="Додаткові витрати"><h2>Додаткові витрати</h2><p class="muted">${esc(found ? found.name : "Наступна сесія — після першого замовлення")}</p><label>Сума, грн<input data-money id="extraCost" type="number" inputmode="decimal" enterkeyhint="done" min="0.01" step="0.01" placeholder="0,00" value="${existing ? (existing.cost / 100).toFixed(2) : ""}"></label><label>Опис (необов’язково)<input id="extraNote" maxlength="200" enterkeyhint="done" placeholder="Наприклад, кава" value="${esc(existing?.note || "")}"></label><p id="extraError" class="calc-invalid" role="status"></p><div class="row"><button onclick="closeOrderDialog()">Скасувати</button>${existing ? '<button id="extraDelete" class="remove">Видалити</button>' : ""}<button id="extraSave" class="primary">Зберегти</button></div></section>`;
  document.body.appendChild(box);
  openOrderDialog(box);
  decorateMoneyFields();
  if (existing)
    box.querySelector("#extraDelete").onclick = async () => {
      if (additionalExpenseBusy || !confirm("Видалити ці додаткові витрати?"))
        return;
      additionalExpenseBusy = true;
      try {
        await post("expenses/delete", { id: existing.id });
        calculatorDraft.extraIds = (calculatorDraft.extraIds || []).filter(
          (id) => id !== existing.id,
        );
        saveCalculatorDraft();
        if (view === "calculator") calculatorExtras();
        closeOrderDialog();
        if (view === "history") await statistics();
        toast("Витрати видалено");
      } catch (e) {
        toast(e.message);
      } finally {
        additionalExpenseBusy = false;
      }
    };
  box.querySelector("#extraSave").onclick = async () => {
    if (additionalExpenseBusy) return;
    let cost = moneyCents(box.querySelector("#extraCost"));
    if (!cost || cost < 0 || cost > 100000000000) {
      showFieldError(
        box.querySelector("#extraCost"),
        "Вкажіть суму більше нуля",
        box.querySelector("#extraError"),
      );
      return;
    }
    additionalExpenseBusy = true;
    box.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try {
      let note = box.querySelector("#extraNote").value,
        result = await post(
          existing ? "expenses/update" : "expenses",
          existing
            ? { id: existing.id, cost, note }
            : { request, cost, note, session_id: sid },
        );
      if (fromCalculator) {
        calculatorDraft.extraIds = calculatorDraft.extraIds || [];
        if (!calculatorDraft.extraIds.includes(result.id))
          calculatorDraft.extraIds.push(result.id);
        saveCalculatorDraft();
        calculatorExtras();
      }
      await savedFeedback(box.querySelector("#extraSave"));
      closeOrderDialog();
      if (view === "history") await statistics();
      toast("Додаткові витрати збережено", true);
    } catch (e) {
      if (box.isConnected) {
        box.querySelector("#extraError").textContent = e.message;
        box.querySelectorAll("button").forEach((b) => (b.disabled = false));
      }
    } finally {
      additionalExpenseBusy = false;
    }
  };
}

function replaceStatistics(html) {
  let box = document.querySelector("#statisticsContent");
  if (!box || view !== "history") return;
  let key = statsTab + "|" + statsSelection + "|" + historyPage,
    same = box.dataset.contentKey === key,
    old = box.querySelector(".stats-pane"),
    before = [...box.querySelectorAll(".report-finances .metric b")].map(
      (e) => e.textContent,
    );
  if (same && box.dataset.markup === html) {
    box.classList.remove("stats-loading");
    box.removeAttribute("aria-busy");
    return;
  }
  box.dataset.markup = html;
  const openSlots = same
    ? [...box.querySelectorAll("[data-timeline-slot][open]")].map(
        (el) => el.dataset.timelineSlot,
      )
    : [];
  const timelineScroll = same
    ? box.querySelector(".order-timeline-scroll")?.scrollLeft || 0
    : 0;
  const expandedPanels = [".live-data", ".stats-maintenance"].filter(
    (selector) => same && box.querySelector(selector)?.open,
  );
  let previousRows = same
    ? new Map(
        [...box.querySelectorAll(".history-record[data-history-order]")].map(
          (e) => [e.dataset.historyOrder, e.getBoundingClientRect()],
        ),
      )
    : new Map();
  let expandedHistory = same
    ? [
        ...box.querySelectorAll(".history-record[open][data-history-order]"),
      ].map((e) => e.dataset.historyOrder)
    : [];
  box.querySelectorAll(".stats-content-ghost").forEach((e) => e.remove());
  let ghost = old && !same ? cleanGhost(old.cloneNode(true)) : null;
  box.innerHTML = '<div class="stats-pane">' + html + "</div>";
  const timelineScroller = box.querySelector(".order-timeline-scroll");
  if (timelineScroller)
    timelineScroller.scrollLeft = same
      ? timelineScroll
      : timelineScroller.scrollWidth - timelineScroller.clientWidth;
  box.querySelectorAll("[data-timeline-slot]").forEach((el) => {
    if (openSlots.includes(el.dataset.timelineSlot)) el.open = true;
  });
  expandedPanels.forEach((selector) =>
    box.querySelector(selector)?.setAttribute("open", ""),
  );
  box.querySelectorAll(".history-record[data-history-order]").forEach((e) => {
    if (expandedHistory.includes(e.dataset.historyOrder)) e.open = true;
    if (same) {
      let previous = previousRows.get(e.dataset.historyOrder),
        next = e.getBoundingClientRect();
      if (!previous) appear(e, 160);
      else if (previous.top !== next.top)
        motion(
          e,
          [
            { transform: `translateY(${previous.top - next.top}px)` },
            { transform: "translateY(0)" },
          ],
          160,
        );
    }
  });
  box.dataset.contentKey = key;
  box.classList.remove("stats-loading");
  box.removeAttribute("aria-busy");
  let pane = box.firstElementChild;
  if (ghost) {
    ghost.className = "stats-content-ghost";
    box.appendChild(ghost);
    let direction = statsTabDirection;
    motion(
      pane,
      [
        { opacity: 0, transform: `translateX(${direction * 28}px)` },
        { opacity: 1, transform: "translateX(0)" },
      ],
      240,
    );
    let a = motion(
      ghost,
      [
        { opacity: 1, transform: "translateX(0)" },
        { opacity: 0, transform: `translateX(${-direction * 28}px)` },
      ],
      240,
    );
    a?.finished.then(
      () => ghost.remove(),
      () => ghost.remove(),
    );
  } else if (!old) {
    if (document.querySelector("#main").viewEntrance?.playState !== "running")
      appear(pane, 140, false);
  } else if (same)
    box
      .querySelectorAll(".report-finances .metric b")
      .forEach((e, i) => highlightAmount(e, before[i]));
}

let visitorSearch = "";
function renderVisitorDirectory() {
  const rows = [...(data.visitors || [])].sort((a, b) =>
    a.name.localeCompare(b.name, "uk"),
  );
  const search = document.querySelector("#visitorSearch");
  if (!search)
    replaceStatistics(
      `<section class="panel visitor-list" aria-label="Відвідувачі"><div class="visitor-toolbar"><input type="search" id="visitorSearch" placeholder="Пошук за іменем" aria-label="Пошук за іменем" autocomplete="off" value="${esc(visitorSearch)}" oninput="visitorSearch=this.value;renderVisitorDirectory()"><button type="button" class="primary" onclick="renameVisitor()">Додати</button></div><div id="visitorRows" class="visitor-rows"></div></section>`,
    );
  const query = visitorSearch.trim().toLocaleLowerCase("uk-UA");
  document.querySelector("#visitorRows").innerHTML =
    rows
      .filter(({ name }) => name.toLocaleLowerCase("uk-UA").includes(query))
      .map(
        ({ name }) =>
          `<div class="visitor-list-row"><button class="visitor-list-name" type="button" data-visitor-name="${esc(name)}" onclick="visitorDetails(this.dataset.visitorName)">${esc(name)}</button><button type="button" data-visitor-name="${esc(name)}" aria-label="Змінити ім’я ${esc(name)}" onclick="renameVisitor(this.dataset.visitorName)">✎</button><button type="button" data-visitor-name="${esc(name)}" aria-label="Видалити ім’я ${esc(name)}" onclick="deleteVisitor(this.dataset.visitorName)">×</button></div>`,
      )
      .join("") || '<p class="muted">Відвідувачів не знайдено.</p>';
  const content = document.querySelector("#statisticsContent");
  content.classList.remove("stats-loading");
  content.setAttribute("aria-busy", "false");
}

async function visitorDetails(name) {
  const visitor = (data.visitors || []).find((row) => row.name === name);
  if (!visitor) return;
  closeOrderDialog(true);
  const box = document.createElement("div");
  box.id = "orderDialog";
  box.className = "order-dialog";
  box.innerHTML = `<section class="order-dialog-card" role="dialog" aria-modal="true" aria-label="Деталі відвідувача"><h2>${esc(visitor.name)}</h2><p>Загальна сума покупок <strong>${money(visitor.spent)}</strong></p><div class="visitor-order-details" aria-live="polite"></div><button type="button" onclick="closeOrderDialog()">Закрити</button></section>`;
  document.body.appendChild(box);
  openOrderDialog(box);
  box.querySelector("button").focus();
  if (!window.CafeCloud) return;
  const body = box.querySelector(".visitor-order-details");
  body.textContent = "Завантаження покупок…";
  try {
    const response = await fetch(
      "/api/visitor/details?" + new URLSearchParams({ name }),
      { headers: auth, cache: "no-store" },
    );
    const detail = await response.json();
    if (!response.ok) throw Error(detail.error);
    body.innerHTML = detail.orders.length
      ? `<h3>Збережені замовлення</h3><div class="visitor-orders">${detail.orders
          .map((o) => {
            const date = new Date(
              o.created.replace(" ", "T") + "Z",
            ).toLocaleString("uk-UA");
            return `<details><summary><span>${esc(date)}${o.number ? " · #" + o.number : ""}</span><strong>${o.gift ? "Подарунок" : o.payment ? money(o.payment.total) : "—"}</strong></summary><small>${esc(locationInfo(o.cash)?.name || "Каса")}</small><ul>${o.items.map((i) => `<li>${i.qty} × ${esc(i.name)}</li>`).join("")}</ul>${o.payment ? `<small>Готівкою ${money(o.payment.cash_amount)} · Карткою ${money(o.payment.card_amount)}</small>` : ""}</details>`;
          })
          .join(
            "",
          )}</div>${detail.more ? "<small>Показано останні 50 замовлень</small>" : ""}`
      : "<p>Збережених замовлень немає</p>";
  } catch (e) {
    body.textContent = e.message || "Не вдалося завантажити покупки";
  }
}

function renameVisitor(name = "") {
  const title = name ? "Змінити ім’я" : "Додати відвідувача";
  const aliases =
    (data.visitors || []).find((visitor) => visitor.name === name)?.aliases ||
    [];
  closeOrderDialog(true);
  const box = document.createElement("div");
  box.id = "orderDialog";
  box.className = "order-dialog";
  box.innerHTML = `<form class="order-dialog-card" role="dialog" aria-modal="true" aria-label="${title}"><h2>${title}</h2><label>Ім’я<input name="visitor" required maxlength="100" autocomplete="off" value="${esc(name)}"></label><label>Варіанти імені, по одному в рядку<textarea name="aliases" maxlength="2020" rows="3">${esc(aliases.join("\n"))}</textarea></label><div class="row"><button type="button" onclick="closeOrderDialog()">Скасувати</button><button class="primary" type="submit">Зберегти</button></div></form>`;
  document.body.appendChild(box);
  openOrderDialog(box);
  const form = box.querySelector("form");
  form.elements.visitor.focus();
  form.onsubmit = async (event) => {
    event.preventDefault();
    const button = form.querySelector('[type="submit"]');
    if (button.disabled) return;
    button.disabled = true;
    try {
      await post(name ? "visitor/rename" : "visitor/create", {
        name,
        new_name: form.elements.visitor.value,
        aliases: [
          ...new Set(
            form.elements.aliases.value
              .split(/\r?\n/)
              .map((alias) => alias.trim())
              .filter(Boolean),
          ),
        ],
      });
      closeOrderDialog();
    } catch (error) {
      toast(error.message);
    } finally {
      button.disabled = false;
    }
  };
}

async function deleteVisitor(name) {
  if (!confirm("Видалити «" + name + "» зі списку відвідувачів?")) return;
  try {
    await post("visitor/delete", { name });
  } catch (error) {
    toast(error.message);
  }
}
