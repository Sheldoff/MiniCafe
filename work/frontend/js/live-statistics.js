let liveStatsTimer = null,
  liveStatsLast = null;
function liveChart(title, rows, key, currency, interval) {
  const rawMax = Math.max(0, ...rows.map((r) => r[key])),
    max = Math.max(1, rawMax);
  const label = (r) =>
    new Date(r.time).toLocaleString(
      "uk-UA",
      interval >= 86400
        ? { day: "2-digit", month: "2-digit" }
        : { hour: "2-digit", minute: "2-digit" },
    );
  return `<section class="live-card"><h3>${title}</h3>${rows.length ? `<div class="live-axis"><span>${currency ? money(rawMax) : rawMax}</span><span>0</span></div><div class="live-chart" style="--live-columns:${rows.length}">${rows.map((r, i) => `<div class="live-column" title="${esc(label(r))}: ${currency ? money(r[key]) : r[key]}"><span class="live-bar" role="img" aria-label="${esc(label(r))}: ${currency ? money(r[key]) : r[key]}" style="height:${(Math.max(0, r[key]) / max) * 100}%"></span><small>${i === 0 || i === rows.length - 1 || i % Math.max(1, Math.ceil(rows.length / 6)) === 0 ? esc(label(r)) : ""}</small></div>`).join("")}</div>` : '<p class="live-empty">Ще немає замовлень для графіка</p>'}</section>`;
}
function liveBars(title, rows, currency) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return `<section class="live-card"><h3>${title}</h3>${rows.length ? rows.map((r) => `<div class="live-breakdown"><div><span>${esc(r.name)}</span><b>${currency ? money(r.value) : r.value}</b></div><div class="live-track"><span style="width:${(Math.max(0, r.value) / max) * 100}%;${/^#[a-f0-9]{6}$/i.test(r.color || "") ? "background:" + r.color : ""}"></span></div>${r.hint ? `<small>${esc(r.hint)}</small>` : ""}</div>`).join("") : '<p class="live-empty">Дані з’являться після оформлення замовлень</p>'}</section>`;
}
function livePie(title, rows, currency) {
  const total = rows.reduce((sum, row) => sum + Math.max(0, row.value), 0);
  if (!total) return liveBars(title, rows, currency);
  let start = 0;
  const legend = rows.map((row, index) => {
    const color = `hsl(${(index * 137.508 + 20) % 360} 60% 46%)`;
    const end = start + (Math.max(0, row.value) / total) * 100;
    const segment = `${color} ${start}% ${end}%`;
    start = end;
    return { segment, row, color };
  });
  return `<section class="live-card"><h3>${title}</h3><div class="live-pie" aria-hidden="true" style="background:conic-gradient(${legend.map((entry) => entry.segment).join(",")})"></div><ul class="live-pie-legend">${legend.map(({ row, color }) => `<li><span style="background:${color}" aria-hidden="true"></span>${esc(row.name)} <b>${currency ? money(row.value) : row.value}</b></li>`).join("")}</ul></section>`;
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
