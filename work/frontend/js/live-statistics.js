let liveStatsTimer = null,
  liveStatsLast = null;
const chartMinute = 60000;
const chartClock = new Intl.DateTimeFormat("uk-UA", {
  hour: "2-digit",
  minute: "2-digit",
});

function liveChart(rows) {
  const heading = "<h3>Замовлення</h3>";
  if (!rows.length)
    return (
      '<section class="live-card live-time-card">' +
      heading +
      '<p class="live-empty">Ще немає замовлень для графіка</p></section>'
    );
  const from = Date.parse(rows[0].time),
    to = Date.parse(rows.at(-1).time);
  const duration = (to - from) / chartMinute;
  const timeStep =
    (duration <= 8 ? 2 : Math.max(5, Math.ceil(duration / 20) * 5)) *
    chartMinute;
  const first = Math.floor(from / timeStep) * timeStep;
  const last = Math.max(first + timeStep, Math.ceil(to / timeStep) * timeStep);
  const highest = rows.reduce((max, row) => Math.max(max, row.qty), 0);
  const countStep = highest <= 8 ? 2 : Math.max(5, Math.ceil(highest / 20) * 5);
  const max = Math.max(countStep, Math.ceil(highest / countStep) * countStep);
  const xFor = (at) => (100 * (at - first)) / (last - first);
  const yFor = (qty) => 100 * (1 - qty / max);
  const points = rows.map((row) => ({
    x: xFor(Date.parse(row.time)),
    y: yFor(row.qty),
  }));
  const curve = points
    .map((point, i) => {
      if (!i) {
        if (points.length === 1)
          return `M${Math.max(0, point.x - 1)} ${point.y}H${Math.min(100, point.x + 1)}`;
        return `M${point.x} ${point.y}`;
      }
      const prev = points[i - 1],
        middle = (prev.x + point.x) / 2;
      return `C${middle} ${prev.y} ${middle} ${point.y} ${point.x} ${point.y}`;
    })
    .join(" ");
  const timeTicks = Array.from(
    { length: (last - first) / timeStep + 1 },
    (_, i) => first + i * timeStep,
  );
  const countTicks = Array.from(
    { length: max / countStep + 1 },
    (_, i) => i * countStep,
  );
  return `<section class="live-card live-time-card">${heading}<div class="live-chart-units">Позиції, шт.</div><div class="live-chart-layout" role="img" aria-label="Замовлені позиції за хвилину"><div class="live-chart-counts">${countTicks.map((q) => `<span style="top:${yFor(q)}%">${q}</span>`).join("")}</div><div class="live-chart-plot"><svg class="live-line" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${timeTicks.map((at) => `<path class="live-chart-grid" d="M${xFor(at)} 0V100"/>`).join("")}${countTicks.map((q) => `<path class="live-chart-grid" d="M0 ${yFor(q)}H100"/>`).join("")}<path d="M0 0V100H100" fill="none" stroke="currentColor" vector-effect="non-scaling-stroke"/><path d="${curve}" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><div class="live-chart-times">${timeTicks.map((at) => `<span style="left:${xFor(at)}%">${chartClock.format(at)}</span>`).join("")}</div></div></div><div class="live-chart-units live-chart-time-unit">Час</div></section>`;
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
  return `${rows.length ? rows.map((r) => `<div class="live-breakdown"><div><span>${esc(r.name)}</span><b>${currency ? money(r.value) : r.value} · ${liveShare(r.value, total)}</b></div><div class="live-track"><span style="width:${(Math.max(0, r.value) / max) * 100}%;${/^#[a-f0-9]{6}$/i.test(r.color || "") ? "background:" + r.color : ""}"></span></div>${r.hint ? `<small>${esc(r.hint)}</small>` : ""}</div>`).join("") : '<p class="live-empty">Дані з’являться після оформлення замовлень</p>'}`;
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
  return `<div class="live-pie-layout"><div class="live-pie" aria-hidden="true" style="background:conic-gradient(${legend.map((entry) => entry.segment).join(",")})"></div><ul class="live-pie-legend">${legend.map(({ row, color }) => `<li><span style="background:${color}" aria-hidden="true"></span>${esc(row.name)} <b>${currency ? money(row.value) : row.value} · ${liveShare(row.value, total)}</b></li>`).join("")}</ul></div>`;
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
