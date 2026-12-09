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
  const first = Date.parse(rows[0].time),
    last = Date.parse(rows.at(-1).time);
  const intervals = (last - first) / chartMinute;
  const max = rows.reduce((highest, row) => Math.max(highest, row.qty), 1);
  const xFor = (at) =>
    intervals ? 36 + (294 * (at - first)) / (last - first) : 183;
  const points = rows.map((row) => {
    const at = Date.parse(row.time);
    return {
      at,
      x: xFor(at),
      y: 153 - (122 * row.qty) / max,
      qty: row.qty,
    };
  });
  const tickCount = Math.min(3, intervals);
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => {
    const at =
      first +
      (tickCount ? Math.round((intervals * i) / tickCount) : 0) * chartMinute;
    return `<path class="live-chart-grid" d="M${xFor(at)} 29V158"/><text x="${xFor(at)}" y="171" text-anchor="middle">${chartClock.format(at)}</text>`;
  }).join("");
  const dots = points
    .map(
      ({ at, x, y, qty }) =>
        `<circle cx="${x}" cy="${y}" r="6" data-minute="${at}" data-qty="${qty}" ${qty || points.length === 1 ? 'tabindex="0" role="button"' : ""} aria-label="${chartClock.format(at)} · ${qty} шт."></circle>`,
    )
    .join("");
  const yTicks = Array.from({ length: Math.min(4, max) + 1 }, (_, i) =>
    Math.round((i * max) / Math.min(4, max)),
  )
    .map((value) => {
      const y = 153 - (122 * value) / max;
      return `<path class="live-chart-grid" d="M32 ${y}H332"/><text x="28" y="${y + 4}" text-anchor="end">${value}</text>`;
    })
    .join("");
  const curve = points
    .map((p, i) => {
      if (!i)
        return points.length === 1 ? `M${p.x - 3} ${p.y}h6` : `M${p.x} ${p.y}`;
      const prev = points[i - 1],
        middle = (prev.x + p.x) / 2;
      return `C${middle} ${prev.y} ${middle} ${p.y} ${p.x} ${p.y}`;
    })
    .join(" ");
  return `<section class="live-card live-time-card">${heading}<div class="live-line-scroll"><svg class="live-line" viewBox="0 0 352 192" preserveAspectRatio="none" role="group" aria-label="Кількість замовлених позицій за хвилину" data-first="${first}" data-last="${last}" onclick="showLiveChartPoint(this,event)" onkeydown="showLiveChartPoint(this,event)"><text x="36" y="18">Кількість позицій, шт.</text>${ticks}${yTicks}<path d="M36 29V153H332" fill="none" stroke="currentColor" vector-effect="non-scaling-stroke"/><path d="${curve}" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/>${dots}<text x="332" y="189" text-anchor="end">Час · 1 хв</text><circle class="live-chart-selected" r="5" hidden></circle></svg></div><p class="live-chart-value" aria-live="polite">Натисніть на графік, щоб переглянути дані за хвилину.</p></section>`;
}
function showLiveChartPoint(svg, event) {
  if (event.type === "keydown" && !["Enter", " "].includes(event.key)) return;
  const circle = event.target.closest("[data-minute]");
  const first = Number(svg.dataset.first),
    last = Number(svg.dataset.last);
  let at = circle ? Number(circle.dataset.minute) : first;
  if (!circle && first !== last) {
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const local = point.matrixTransform(svg.getScreenCTM().inverse());
    const offset = Math.min(1, Math.max(0, (local.x - 36) / 294));
    at =
      first + Math.round((offset * (last - first)) / chartMinute) * chartMinute;
  }
  event.preventDefault();
  selectLiveMinute(svg, at);
}
function selectLiveMinute(svg, at) {
  const first = Number(svg.dataset.first),
    last = Number(svg.dataset.last);
  if (at < first || at > last) return;
  const dot = svg.querySelector('[data-minute="' + at + '"]');
  const selected = svg.querySelector(".live-chart-selected");
  selected.setAttribute(
    "cx",
    dot?.getAttribute("cx") || 36 + (294 * (at - first)) / (last - first),
  );
  selected.setAttribute("cy", dot?.getAttribute("cy") || 153);
  selected.removeAttribute("hidden");
  const card = svg.closest(".live-time-card");
  card.dataset.activeMinute = at;
  card.querySelector(".live-chart-value").textContent =
    chartClock.format(at) + " · " + (dot?.dataset.qty || 0) + " шт.";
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
