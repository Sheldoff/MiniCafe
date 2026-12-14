let liveStatsTimer = null,
  liveStatsLast = null;
const chartMinute = 60000;
const chartClock = new Intl.DateTimeFormat("uk-UA", {
  hour: "2-digit",
  minute: "2-digit",
});

const sessionCurves = new Map();
const sessionCurveColors = [
  "#4477aa",
  "#228833",
  "#aa3377",
  "#aa6622",
  "#00838b",
  "#6943a5",
];
let sessionCurveBase = null;
let comparisonMetric = "orders";

function selectComparisonMetric(value) {
  comparisonMetric = value === "revenue" ? "revenue" : "orders";
  if (liveStatsLast) replaceStatistics(liveStatisticsMarkup(liveStatsLast.r));
}

function orderMinuteRows(events) {
  const bins = new Map();
  for (const event of events) {
    const at =
      Math.floor(
        Date.parse(
          (comparisonMetric === "revenue"
            ? event.paid_at || event.created
            : event.created
          ).replace(" ", "T") + "Z",
        ) / chartMinute,
      ) * chartMinute;
    if (!Number.isFinite(at)) continue;
    const quantity = event.items.reduce(
      (sum, item) => (item.status === "cancelled" ? sum : sum + item.qty),
      0,
    );
    const revenue = event.payment
      ? (event.payment.cash_amount || 0) + (event.payment.card_amount || 0)
      : event.items.reduce(
          (sum, item) =>
            item.status === "cancelled"
              ? sum
              : sum + item.qty * (item.price || 0),
          0,
        );
    const value = comparisonMetric === "revenue" ? revenue / 100 : quantity;
    bins.set(at, (bins.get(at) || 0) + value);
  }
  const rows = [];
  let previous;
  const row = (at, qty) => ({ time: new Date(at).toISOString(), qty });
  for (const at of [...bins.keys()].sort((a, b) => a - b)) {
    if (at - previous > 1440 * chartMinute)
      rows.push(row(previous + chartMinute, 0), row(at - chartMinute, 0));
    else
      for (let when = previous + chartMinute; when < at; when += chartMinute)
        rows.push(row(when, 0));
    rows.push(row(at, bins.get(at)));
    previous = at;
  }
  return rows;
}

function comparisonSessionName(id) {
  const sessions = data.sessions || [];
  const name = sessions.find((s) => s.id === id)?.name;
  if (!name) return "Сесія " + id;
  return sessions.some((s) => s.id !== id && s.name === name)
    ? name + " · #" + id
    : name;
}

async function addComparisonSession(select) {
  const id = Number(select.value);
  const base = sessionCurveBase;
  if (!id || id === base || sessionCurves.has(id)) return;
  select.disabled = true;
  try {
    const response = await fetch(
      "/api/stats?" + new URLSearchParams({ session: id, live: 1 }),
      {
        headers: auth,
        cache: "no-store",
      },
    );
    const report = await response.json();
    if (!response.ok) throw Error(report.error);
    if (
      sessionCurveBase !== base ||
      statsTab !== "online" ||
      view !== "history"
    )
      return;
    if (!report.live.events?.length)
      return toast("У вибраній сесії немає замовлень");
    sessionCurves.set(id, report.live.events);
    replaceStatistics(liveStatisticsMarkup(liveStatsLast.r));
  } catch (e) {
    toast(e.message);
  } finally {
    select.disabled = false;
    select.value = "";
  }
}

function removeComparisonSession(id) {
  sessionCurves.delete(id);
  if (liveStatsLast) replaceStatistics(liveStatisticsMarkup(liveStatsLast.r));
}

function comparisonControls(id) {
  if (!id) return "";
  const options = (data.sessions || []).filter(
    (s) => s.id !== id && !sessionCurves.has(s.id),
  );
  return `<div class="session-curve-controls"><label>Порівняти сесію <select onchange="addComparisonSession(this)" ${options.length && sessionCurves.size < sessionCurveColors.length ? "" : "disabled"}><option value="">Обрати сесію</option>${options.map((s) => `<option value="${s.id}">${esc(comparisonSessionName(s.id))}</option>`).join("")}</select></label>${sessionCurves.size ? `<ul class="session-curve-legend"><li><i style="background:var(--accent)"></i>${esc(comparisonSessionName(id))}</li>${[...sessionCurves.keys()].map((key, index) => `<li><i style="background:${sessionCurveColors[index]}"></i>${esc(comparisonSessionName(key))}<button type="button" aria-label="Вилучити сесію ${esc(comparisonSessionName(key))}" onclick="removeComparisonSession(${key})">×</button></li>`).join("")}</ul>` : ""}</div>`;
}

function liveChart(rows, sessionId) {
  if (sessionCurveBase !== sessionId) {
    sessionCurveBase = sessionId;
    sessionCurves.clear();
  }
  const controls = comparisonControls(sessionId);
  const relative = sessionCurves.size > 0;
  const series = [
    { rows, color: "var(--accent)" },
    ...[...sessionCurves.values()].map((events, index) => ({
      rows: orderMinuteRows(
        events.filter(
          (e) =>
            analyticsSource === "all" || e.cash_location === analyticsSource,
        ),
      ),
      color: sessionCurveColors[index],
    })),
  ].filter((line) => line.rows.length);
  if (relative) {
    for (const line of series) {
      const origin = Date.parse(line.rows[0].time);
      line.rows = line.rows.map((row) => ({
        ...row,
        time: new Date(Date.parse(row.time) - origin).toISOString(),
      }));
    }
  }
  const revenue = comparisonMetric === "revenue";
  const heading = `<div class="live-chart-heading"><h3>Графіки порівняння</h3><select aria-label="Що порівнювати" onchange="selectComparisonMetric(this.value)"><option value="orders" ${revenue ? "" : "selected"}>Замовлення</option><option value="revenue" ${revenue ? "selected" : ""}>Виручка</option></select></div>`;
  if (!series.length)
    return (
      '<section class="live-card live-time-card">' +
      heading +
      '<p class="live-empty">Ще немає замовлень для графіка</p>' +
      controls +
      "</section>"
    );
  const from = Math.min(...series.map((line) => Date.parse(line.rows[0].time))),
    to = Math.max(...series.map((line) => Date.parse(line.rows.at(-1).time)));
  const duration = (to - from) / chartMinute;
  const timeStep =
    (duration <= 8 ? 2 : Math.max(5, Math.ceil(duration / 20) * 5)) *
    chartMinute;
  const span = to - from;
  const highest = series.reduce(
    (max, line) =>
      line.rows.reduce((highest, row) => Math.max(highest, row.qty), max),
    0,
  );
  const countStep = highest <= 8 ? 2 : Math.max(5, Math.ceil(highest / 20) * 5);
  const max = Math.max(countStep, Math.ceil(highest / countStep) * countStep);
  const xFor = (at) => (span ? (100 * (at - from)) / span : 50);
  const yFor = (qty) => 100 * (1 - qty / max);
  const curveFor = (values) => {
    const points = values.map((row) => ({
      x: xFor(Date.parse(row.time)),
      y: yFor(row.qty),
    }));
    return points
      .map((point, i) => {
        if (!i) {
          if (points.length === 1) return `M0 ${point.y}H100`;
          return `M${point.x} ${point.y}`;
        }
        const prev = points[i - 1],
          middle = (prev.x + point.x) / 2;
        return `C${middle} ${prev.y} ${middle} ${point.y} ${point.x} ${point.y}`;
      })
      .join(" ");
  };
  const timeTicks = [from];
  if (span) {
    for (
      let at = Math.ceil(from / timeStep) * timeStep;
      at < to;
      at += timeStep
    ) {
      const x = xFor(at);
      if (x >= 12 && x <= 88) timeTicks.push(at);
    }
    timeTicks.push(to);
  }
  const countTicks = Array.from(
    { length: max / countStep + 1 },
    (_, i) => i * countStep,
  );
  return `<section class="live-card live-time-card">${heading}<div class="live-chart-units">${revenue ? "Виручка, грн" : "Позиції, шт."}</div><div class="live-chart-layout" role="img" aria-label="${revenue ? "Виручка за хвилину" : "Замовлені позиції за хвилину"}"><div class="live-chart-counts">${countTicks.map((q) => `<span style="top:${yFor(q)}%">${q}</span>`).join("")}</div><div class="live-chart-plot"><svg class="live-line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${timeTicks.map((at) => `<path class="live-chart-grid" d="M${xFor(at)} 0V100"/>`).join("")}${countTicks.map((q) => `<path class="live-chart-grid" d="M0 ${yFor(q)}H100"/>`).join("")}<path d="M0 0V100H100" fill="none" stroke="currentColor" vector-effect="non-scaling-stroke"/>${series.map((line) => `<path d="${curveFor(line.rows)}" fill="none" stroke="${line.color}" stroke-width="2" vector-effect="non-scaling-stroke"/>`).join("")}</svg><div class="live-chart-times">${timeTicks.map((at) => `<span style="left:${xFor(at)}%">${relative ? Math.round(at / chartMinute) : chartClock.format(at)}</span>`).join("")}</div></div></div><div class="live-chart-units live-chart-time-unit">${relative ? (revenue ? "Хвилини від першої оплати" : "Хвилини від першого замовлення") : "Час"}</div>${controls}</section>`;
}
function liveShare(value, total) {
  return (total > 0 ? Math.max(0, value) / total : 0).toLocaleString("uk-UA", {
    style: "percent",
    maximumFractionDigits: 1,
  });
}
const liveChartModes = new Set();
function chartHeading(title, key) {
  const pie = liveChartModes.has(key);
  const icon = pie
    ? '<path d="M4 20V12m8 8V4m8 16v-6"/>'
    : '<path d="M12 3v9h9A9 9 0 1 1 12 3Zm3 0a9 9 0 0 1 6 6h-6Z"/>';
  return `<div class="live-chart-heading"><h3>${esc(title)}</h3><button type="button" class="chart-mode" aria-label="${esc(title)} · ${pie ? "Показати смуги" : "Показати кругову діаграму"}" aria-pressed="${pie}" onclick="toggleLiveChart('${key}')"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${icon}</svg></button></div>`;
}
function toggleLiveChart(key) {
  const selector = `[data-chart-card="${key}"]`;
  const height = document.querySelector(selector)?.offsetHeight;
  if (liveChartModes.has(key)) liveChartModes.delete(key);
  else liveChartModes.add(key);
  if (liveStatsLast) replaceStatistics(liveStatisticsMarkup(liveStatsLast.r));
  const card = document.querySelector(selector);
  if (!card) return;
  const button = card.querySelector(".chart-mode");
  button.focus({ preventScroll: true });
  if (height) {
    motion(
      card,
      [
        { height: height + "px", overflow: "hidden" },
        { height: card.offsetHeight + "px", overflow: "hidden" },
      ],
      240,
    );
    motion(
      button.querySelector("svg"),
      [
        { opacity: 0, transform: "rotate(-35deg) scale(.72)" },
        { opacity: 1, transform: "none" },
      ],
      240,
    );
  }
}
function liveBreakdown(key, title, rows, currency, controls = "") {
  const chart = liveChartModes.has(key) ? livePie : liveBars;
  return `<section class="live-card" data-chart-card="${key}">${chartHeading(title, key)}${controls}${chart(rows, currency)}</section>`;
}
function liveBars(rows, currency) {
  const total = rows.reduce((sum, row) => sum + Math.max(0, row.value), 0);
  const max = Math.max(1, ...rows.map((r) => r.value));
  return `${rows.length ? rows.map((r) => `<div class="live-breakdown"><div><span>${esc(r.name)}</span><b>${currency ? money(r.value) : r.value + "шт"} ${liveShare(r.value, total)}</b></div><div class="live-track"><span style="width:${(Math.max(0, r.value) / max) * 100}%;${/^#[a-f0-9]{6}$/i.test(r.color || "") ? "background:" + r.color : ""}"></span></div>${r.hint ? `<small>${esc(r.hint)}</small>` : ""}</div>`).join("") : '<p class="live-empty">Дані з’являться після оформлення замовлень</p>'}`;
}
function livePie(rows, currency) {
  const total = rows.reduce((sum, row) => sum + Math.max(0, row.value), 0);
  if (!total) return liveBars(rows, currency);
  // Paul Tol’s Bright qualitative palette, with a labeled legend.
  const palette = [
    "#4477aa",
    "#ee6677",
    "#228833",
    "#ccbb44",
    "#66ccee",
    "#aa3377",
    "#bbbbbb",
  ];
  let start = 0;
  const legend = rows.map((row, index) => {
    const color = palette[index % palette.length];
    const end = start + (Math.max(0, row.value) / total) * 100;
    const segment = `${color} ${start}% ${end}%`;
    start = end;
    return { segment, row, color };
  });
  return `<div class="live-pie-layout"><div class="live-pie" aria-hidden="true" style="background:conic-gradient(${legend.map((entry) => entry.segment).join(",")})"></div><ul class="live-pie-legend">${legend.map(({ row, color }) => `<li><span style="background:${color}" aria-hidden="true"></span>${esc(row.name)} <b>${currency ? money(row.value) : row.value + "шт"} ${liveShare(row.value, total)}</b></li>`).join("")}</ul></div>`;
}
function liveStatisticsMarkup(r, error = "") {
  const l = r.live,
    at = new Date(l.generated_at).toLocaleTimeString("uk-UA", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  const status =
    r.session_id === data.active_session
      ? "Оновлено: " + at + " · кожні 15 с"
      : "Завершена сесія";
  return `<section class="live-dashboard"><p class="live-status ${error ? "is-stale" : ""}" role="status">${error ? esc(error) : status}</p>${minuteTimeline(l)}${interactiveAnalytics(r)}</section>`;
}
async function liveStatistics(current, serial) {
  clearTimeout(liveStatsTimer);
  if (!current) {
    replaceStatistics(
      '<div class="panel live-empty"><h3>Немає відкритої сесії</h3><p>Графіки з’являться після початку нової сесії.</p></div>',
    );
  } else {
    const controller = new AbortController(),
      timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(
        "/api/stats?session=" + current + "&live=1",
        { headers: auth, cache: "no-store", signal: controller.signal },
      );
      if (response.status === 401 || response.status === 403) {
        const error = Error("Доступ до статистики обмежено");
        error.auth = true;
        throw error;
      }
      const r = await response.json();
      if (!response.ok) throw Error(r.error);
      if (
        serial !== statsRequest ||
        view !== "history" ||
        statsTab !== "online" ||
        String(current) !== statsSelection
      )
        return;
      liveStatsLast = { current, r };
      replaceStatistics(liveStatisticsMarkup(r));
    } catch (e) {
      if (
        serial !== statsRequest ||
        view !== "history" ||
        statsTab !== "online"
      )
        return;
      if (e.auth) {
        liveStatsLast = null;
        replaceStatistics(
          '<div class="panel"><p role="status">Доступ до статистики обмежено. Перевірте авторизацію.</p></div>',
        );
        return;
      }
      const message =
        e.name === "AbortError"
          ? "Сервер не відповів; повторюємо оновлення"
          : "Не вдалося оновити дані";
      replaceStatistics(
        liveStatsLast?.current === current
          ? liveStatisticsMarkup(liveStatsLast.r, message)
          : `<div class="panel"><p role="status">${message}</p><button onclick="statistics()">Повторити</button></div>`,
      );
    } finally {
      clearTimeout(timeout);
    }
  }
  if (
    current === data.active_session &&
    serial === statsRequest &&
    view === "history" &&
    statsTab === "online"
  )
    liveStatsTimer = setTimeout(() => {
      if (
        view === "history" &&
        statsTab === "online" &&
        document.visibilityState === "visible"
      )
        statistics();
    }, 15000);
}
document.addEventListener("visibilitychange", () => {
  if (
    document.visibilityState === "visible" &&
    view === "history" &&
    statsTab === "online"
  )
    statistics();
});
