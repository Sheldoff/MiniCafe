let cardPaymentHost = null,
  cardPaymentRows = [],
  cardPaymentSerial = 0;
const hidingCardPayments = new Set();
function drawCardPayments(error = "") {
  if (!cardPaymentHost?.isConnected) return;
  cardPaymentHost.innerHTML =
    (cardPaymentRows.length
      ? cardPaymentRows
          .map(
            (p) =>
              `<div class="card-payment-row" data-card-payment="${p.id}"><span><b>${esc(p.guest || "Гість")}</b><strong>${money(p.amount)}</strong></span><button class="card-payment-remove" type="button" aria-label="Видалити зі списку оплату ${money(p.amount)}" onclick="hideCardPayment(${p.id})" ${hidingCardPayments.has(p.id) ? "disabled" : ""}>×</button></div>`,
          )
          .join("")
      : error
        ? ""
        : '<p class="muted">Поки немає оплат карткою</p>') +
    (error
      ? `<p role="status">${esc(error)} <button onclick="loadCardPayments()">Повторити</button></p>`
      : "");
}

async function loadCardPayments() {
  const host = document.querySelector("#cardPaymentHistory");
  if (!host || view !== "cash") return;
  if (host !== cardPaymentHost) {
    cardPaymentHost = host;
    cardPaymentRows = [];
    host.textContent = "Завантажуємо оплати…";
  }
  const cashId = activeLocation || "cash";
  const serial = ++cardPaymentSerial;
  try {
    const r = await fetch(
      "/api/card-payments?location_id=" + encodeURIComponent(cashId),
      { headers: auth, cache: "no-store" },
    );
    const result = await r.json();
    if (!r.ok) throw Error(result.error || "Не вдалося завантажити оплати");
    if (
      cashId !== (activeLocation || "cash") ||
      serial !== cardPaymentSerial ||
      host !== cardPaymentHost ||
      !host.isConnected
    )
      return;
    cardPaymentRows = result.payments.slice(0, 3);
    drawCardPayments();
  } catch (e) {
    if (serial === cardPaymentSerial && host === cardPaymentHost)
      drawCardPayments("Не вдалося завантажити оплати. " + e.message);
  }
}
async function hideCardPayment(id) {
  if (hidingCardPayments.has(id)) return;
  hidingCardPayments.add(id);
  drawCardPayments();
  try {
    await post("card-payment/hide", {
      id,
      location_id: activeLocation || "cash",
    });
    await loadCardPayments();
    toast("Оплату прибрано зі списку");
  } catch (e) {
    toast(e.message);
  } finally {
    hidingCardPayments.delete(id);
    drawCardPayments();
  }
}
