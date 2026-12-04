let liveStatsTimer = null,
  liveStatsLast = null;
function liveChart(rows) {
  const max = Math.max(1, ...rows.map((r) => r.qty));
  const timestamps = rows.map((r) => Date.parse(r.time));
  const span = Math.max(300000, timestamps.at(-1) - timestamps[0]);
  const points = rows.map((r, i) => ({
    x: 46 + (529 * (timestamps[i] - timestamps[0])) / span,
    y: 154 - (128 * r.qty) / max,
    label: new Date(r.time).toLocaleTimeString("uk-UA", {
      hour: "2-digit",
      minute: "2-digit",
    }),
    qty: r.qty,
  }));
  return `<section class="live-card"><h3>Час і кількість замовлених позицій</h3>${points.length ? `<div class="live-line-scroll"><svg class="live-line" viewBox="0 0 600 195" role="img" aria-label="Кількість замовлених позицій за п’ять хвилин"><text x="46" y="16">Кількість позицій</text><path d="M46 26V154H575" fill="none" stroke="currentColor"/><text x="39" y="30" text-anchor="end">${max}</text><text x="39" y="158" text-anchor="end">0</text><polyline points="${points.map((p) => p.x + "," + p.y).join(" ")}" fill="none" stroke="var(--accent)" stroke-width="2"/>${points.map((p, i) => `<circle cx="${p.x}" cy="${p.y}" r="3" fill="var(--accent)"><title>${p.label} · ${p.qty} шт.</title></circle>${i === 0 || i === points.length - 1 ? `<text x="${p.x}" y="172" text-anchor="middle">${p.label}</text>` : ""}`).join("")}<text x="575" y="189" text-anchor="end">Час · 5 хв</text></svg></div>` : '<p class="live-empty">Ще немає замовлень для графіка</p>'}</section>`;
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
  const active = document.activeElement;
  const old = [...document.querySelectorAll(".chart-mode")].indexOf(active);
  if (liveChartModes.has(key)) liveChartModes.delete(key);
  else liveChartModes.add(key);
  if (liveStatsLast) replaceStatistics(liveStatisticsMarkup(liveStatsLast.r));
  document.querySelectorAll(".chart-mode")[old]?.focus({ preventScroll: true });
}
function liveBreakdown(key, title, rows, currency, controls = "") {
  const chart = liveChartModes.has(key) ? livePie : liveBars;
  return `<section class="live-card">${chartHeading(title, key)}${controls}${chart(rows, currency)}</section>`;
}
function liveBars(rows, currency) {
  const total = rows.reduce((sum, row) => sum + Math.max(0, row.value), 0);
  const max = Math.max(1, ...rows.map((r) => r.value));
  return `${rows.length ? rows.map((r) => `<div class="live-breakdown"><div><span>${esc(r.name)}</span><b>${currency ? money(r.value) : r.value} · ${liveShare(r.value, total)}</b></div><div class="live-track"><span style="width:${(Math.max(0, r.value) / max) * 100}%;${/^#[a-f0-9]{6}$/i.test(r.color || "") ? "background:" + r.color : ""}"></span></div>${r.hint ? `<small>${esc(r.hint)}</small>` : ""}</div>`).join("") : '<p class="live-empty">Дані з’являться після оформлення замовлень</p>'}`;
}
function livePie(rows, currency) {
  const total = rows.reduce((sum, row) => sum + Math.max(0, row.value), 0);
  if (!total) return liveBars(rows, currency);
  let start = 0;
  const legend = rows.map((row, index) => {
    const color = `hsl(${(index * 137.508 + 20) % 360} 60% 46%)`;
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
