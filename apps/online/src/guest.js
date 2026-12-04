const $ = (s) => document.querySelector(s),
  escapeHtml = (s) =>
    String(s).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
const money = (n) =>
  new Intl.NumberFormat("uk-UA", { style: "currency", currency: "UAH" }).format(
    n / 100,
  );
let products = [],
  selection = {},
  submitting = false;
let lastCode = null;
let guestPaymentEnabled = false;
let paymentTimer = null,
  paymentRequest = null,
  pendingPayment = null;
function savePending(value) {
  pendingPayment = value;
  if (!value) paymentRequest = null;
  try {
    if (value)
      localStorage.setItem("minicafe-pending-payment", JSON.stringify(value));
    else localStorage.removeItem("minicafe-pending-payment");
  } catch {}
}
function activePayment() {
  if (
    pendingPayment &&
    (!Number.isFinite(pendingPayment.expires) ||
      pendingPayment.expires * 1000 <= Date.now() ||
      !/^[a-f0-9]{64}$/i.test(pendingPayment.token || "") ||
      !Number.isSafeInteger(pendingPayment.total) ||
      pendingPayment.total <= 0 ||
      typeof pendingPayment.reference !== "string")
  )
    savePending(null);
  return pendingPayment;
}
try {
  pendingPayment = JSON.parse(localStorage.getItem("minicafe-pending-payment"));
  activePayment();
} catch {
  savePending(null);
}
function showPayment(j) {
  clearTimeout(paymentTimer);
  const paymentUrl = new URL("https://send.monobank.ua/jar/5wkP16948Q");
  paymentUrl.searchParams.set("a", (j.total / 100).toFixed(2));
  let paymentCanOpen = false;
  const copyReference = async () => {
    try {
      await navigator.clipboard.writeText(j.reference);
      return true;
    } catch {}
    const field = document.createElement("textarea");
    field.value = j.reference;
    field.style.cssText = "position:fixed;opacity:0;left:0;top:0";
    $("#guestDialog").append(field);
    field.focus();
    field.select();
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {}
    field.remove();
    return copied;
  };
  showDialog(
    "Оплата замовлення",
    `<p class="payment-amount">${money(j.total)}</p><p>Натисніть «Оплатити»: сума вже буде заповнена, а код замовлення скопіюється.</p><p><strong>У банку вставте код у поле коментаря</strong> та підтвердьте переказ. Після оплати поверніться до меню — статус оновиться автоматично.</p><p id="paymentCopyStatus" role="status"></p><details id="paymentHelp"><summary>Код та допомога з оплатою</summary><p><input id="paymentReference" aria-label="Код оплати" readonly value="${escapeHtml(j.reference)}"></p><button id="copyPaymentReference">Копіювати код</button><p>Оплатіть до ${new Date(j.expires * 1000).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" })}. Переказ без цього коду в коментарі потрібно перевіряти з касиром.</p><a id="paymentManualLink" href="${escapeHtml(paymentUrl.href)}">Відкрити банку із сумою</a></details><p id="paymentStatus" role="status">Очікуємо оплату. Не переказуйте повторно.</p>`,
    `<button id="payInMono" class="primary" disabled>Оплатити ${money(j.total)}</button><button data-close>Пізніше</button>`,
  );
  $("#payInMono").onclick = async () => {
    const button = $("#payInMono");
    button.disabled = true;
    const copied = await copyReference();
    button.disabled = false;
    if (!paymentCanOpen) return;
    if (copied) {
      $("#paymentCopyStatus").textContent =
        "Код скопійовано. Вставте його в коментар у банку.";
      location.assign(paymentUrl.href);
    } else {
      $("#paymentHelp").open = true;
      $("#paymentReference").focus();
      $("#paymentReference").select();
      $("#paymentCopyStatus").textContent =
        "Браузер не дозволив копіювання. Скопіюйте виділений код і відкрийте банку за посиланням нижче.";
    }
  };
  $("#copyPaymentReference").onclick = async () => {
    if (await copyReference())
      $("#paymentCopyStatus").textContent =
        "Код скопійовано. Вставте його в коментар у банку.";
    else {
      $("#paymentReference").focus();
      $("#paymentReference").select();
    }
  };
  const check = async () => {
    if (pendingPayment?.token !== j.token || !$("#guestDialog").open) return;
    const label = $("#paymentStatus");
    try {
      const r = await fetch("/api/public/payment-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: j.token }),
      });
      const result = await r.json();
      if (label !== $("#paymentStatus") || !$("#guestDialog").open) return;
      if (!r.ok) {
        if (r.status === 404 || r.status === 410) {
          savePending(null);
          showDialog(
            "Оплата недоступна",
            "<p>Цей платіж більше недоступний.</p>",
            "<button data-close>Закрити</button>",
          );
          return;
        }
        throw Error();
      }
      paymentCanOpen =
        result.status === "waiting" && j.expires * 1000 > Date.now();
      const payButton = $("#payInMono");
      if (payButton) payButton.disabled = !paymentCanOpen;
      if (!paymentCanOpen) $("#paymentManualLink")?.setAttribute("hidden", "");
      const messages = {
        fulfilled: `Оплату підтверджено. Замовлення №${result.order_id} передано на приготування.`,
        paid: "Оплату підтверджено. Передаємо замовлення на приготування.",
        review:
          "Оплату отримано, але замовлення потребує перевірки касиром. Покажіть касиру код оплати. Не платіть повторно.",
        expired:
          "Час оплати минув. Якщо вже переказали кошти — зверніться до касира з кодом оплати. Не платіть повторно.",
      };
      if (label)
        label.textContent =
          messages[result.status] ||
          "Очікуємо оплату. Перевірка може тривати кілька хвилин. Не переказуйте повторно.";
      if (["fulfilled", "review", "expired"].includes(result.status)) {
        savePending(null);
        if (result.status !== "expired") {
          selection = {};
          drawMenu();
        }
        if (label) {
          $("#dialogActions").innerHTML =
            "<button data-close>Закрити</button><button data-new-order>Нове замовлення</button>";
        }
        return;
      }
    } catch {
      if (label)
        label.textContent =
          "Перевірка тимчасово недоступна. Не платіть повторно; зверніться до касира з кодом оплати.";
    }
    paymentTimer = setTimeout(check, 15000);
  };
  check();
}

const quantity = (source, id) => source[id] || 0;
const selectionPayload = () =>
  JSON.stringify({
    items: products
      .filter((p) => selection[p.id])
      .map((p) => ({ id: p.id, qty: selection[p.id] })),
  });
const totals = (source) =>
  products.reduce(
    (r, p) => ({
      qty: r.qty + quantity(source, p.id),
      sum: r.sum + quantity(source, p.id) * p.price,
    }),
    { qty: 0, sum: 0 },
  );
function row(p) {
  const count = quantity(selection, p.id);
  return `<button type="button" class="menu-row" data-id="${p.id}" ${!p.available || count >= p.limit ? "disabled" : ""} aria-label="Додати ${escapeHtml(p.name)}. У кошику: ${count}">${p.image_url ? `<img class="guest-product-photo" src="${escapeHtml(p.image_url)}" alt="" loading="lazy" onerror="this.hidden=true">` : `<span class="guest-product-placeholder" aria-hidden="true">${p.route === "bar" ? "☕" : "🥐"}</span>`}<span class="item-name"><b>${escapeHtml(p.name)}</b><small>${money(p.price)}${p.available ? "" : " · Закінчилось"}</small></span>${count ? `<b class="quantity tile-quantity">${count}</b>` : ""}</button>`;
}
function changeQty(id, step) {
  const p = products.find((item) => item.id === id);
  if (!p || (step > 0 && !p.available)) return;
  const current = quantity(selection, id);
  selection[id] = Math.max(
    0,
    step < 0 ? current - 1 : Math.min(p.limit, current + 1),
  );
}
function drawSummary() {
  const t = totals(selection);
  $("#guestCount").textContent = t.qty;
  $("#guestTotal").textContent = money(t.sum);
}
function showCart() {
  const selected = products.filter((p) => quantity(selection, p.id));
  const total = totals(selection);
  const resume = guestPaymentEnabled && activePayment();
  const liveCode =
    lastCode?.payload === selectionPayload() && lastCode.until > Date.now();
  showDialog(
    "Кошик",
    selected
      .map((p) => {
        const count = quantity(selection, p.id);
        return `<div class="guest-cart-row" data-id="${p.id}"><span><b>${escapeHtml(p.name)}</b><small>${money(count * p.price)}</small></span><div class="qty-controls"><button type="button" data-step="-1" aria-label="Зменшити ${escapeHtml(p.name)}">−</button><b>${count}</b><button type="button" data-step="1" aria-label="Додати ${escapeHtml(p.name)}" ${!p.available || count >= p.limit ? "disabled" : ""}>+</button></div></div>`;
      })
      .join("") ||
      '<p class="guest-empty">Кошик порожній. Натисніть на позицію в меню, щоб додати її.</p>',
    `<div class="checkout-total"><span>Разом</span><strong>${money(total.sum)}</strong></div><button id="guestCodeSubmit" class="primary" ${!total.qty || submitting || resume ? "disabled" : ""}>${liveCode ? "Показати код" : "Закінчити замовлення"}</button>${guestPaymentEnabled && (resume || !liveCode) ? `<button id="guestSubmit" ${(!total.qty && !resume) || submitting ? "disabled" : ""}>${resume ? "Показати оплату" : "Оплатити онлайн"}</button>` : ""}`,
  );
}
$("#guestCart").onclick = showCart;
let menuRoute = "bar";
function drawMenu() {
  document
    .querySelectorAll("[data-menu-route]")
    .forEach((tab) =>
      tab.setAttribute(
        "aria-pressed",
        String(tab.dataset.menuRoute === menuRoute),
      ),
    );
  $("#foodList").innerHTML =
    products
      .filter(
        (p) => p.route === menuRoute && (p.available || p.active !== false),
      )
      .map(row)
      .join("") || '<p class="guest-empty">У цій вкладці ще немає позицій.</p>';
  drawSummary();
}
function showDialog(title, body, actions) {
  $("#guestDialogTitle").textContent = title;
  $("#dialogBody").innerHTML = body;
  $("#dialogActions").innerHTML = actions;
  if (!$("#guestDialog").open) $("#guestDialog").showModal();
}
$("#guestMenuTabs").onclick = (event) => {
  const tab = event.target.closest("[data-menu-route]");
  if (!tab) return;
  menuRoute = tab.dataset.menuRoute;
  drawMenu();
};
let swipeStart = null;
let ignoreMenuClickUntil = 0;
$("#guestMenu").addEventListener(
  "touchstart",
  (e) => {
    swipeStart =
      e.touches.length === 1
        ? { x: e.touches[0].clientX, y: e.touches[0].clientY }
        : null;
  },
  { passive: true },
);
$("#guestMenu").addEventListener("touchcancel", () => {
  swipeStart = null;
});
$("#guestMenu").addEventListener(
  "touchend",
  (e) => {
    const start = swipeStart;
    swipeStart = null;
    if (!start || e.touches.length || e.changedTouches.length !== 1) return;
    const touch = e.changedTouches[0];
    const dx = touch.clientX - start.x,
      dy = touch.clientY - start.y;
    if (Math.abs(dx) < 48 || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
    ignoreMenuClickUntil = performance.now() + 350;
    menuRoute = dx < 0 ? "instant" : "bar";
    drawMenu();
  },
  { passive: true },
);
$("#foodList").onclick = (e) => {
  const tile = e.target.closest("[data-id]");
  if (!tile || performance.now() < ignoreMenuClickUntil) return;
  const id = Number(tile.dataset.id);
  changeQty(id, 1);
  tile.outerHTML = row(products.find((p) => p.id === id));
  $("#foodList")
    .querySelector(`[data-id="${id}"]`)
    ?.focus({ preventScroll: true });
  drawSummary();
};
$("#dialogBody").onclick = (e) => {
  const line = e.target.closest("[data-id]"),
    button = e.target.closest("[data-step]");
  if (!line || !button) return;
  changeQty(Number(line.dataset.id), Number(button.dataset.step));
  drawMenu();
  showCart();
};
$("#dialogActions").onclick = (e) => {
  if (e.target.closest("[data-new-order]")) {
    lastCode = null;
    paymentRequest = null;
    savePending(null);
    clearTimeout(paymentTimer);
    selection = {};
    drawMenu();
    $("#guestDialog").close();
    return;
  }
  if (e.target.closest("#guestCodeSubmit")) submitGuestOrder("code");
  if (e.target.closest("#guestSubmit") && guestPaymentEnabled)
    submitGuestOrder("pay");
  if (e.target.closest("[data-close]")) $("#guestDialog").close();
};
$("#dialogClose").onclick = () => $("#guestDialog").close();
$("#guestDialog").addEventListener("close", () => clearTimeout(paymentTimer));
async function submitGuestOrder(mode) {
  const pending = activePayment();
  if (mode === "pay" && !guestPaymentEnabled) return;
  if (guestPaymentEnabled && pending) {
    if (mode === "pay") showPayment(pending);
    return;
  }
  if (submitting) return;
  if (!totals(selection).qty) {
    showDialog(
      "Оберіть позиції",
      "<p>Натисніть на позицію в меню, щоб додати її до кошика.</p>",
      "<button data-close>Зрозуміло</button>",
    );
    return;
  }
  submitting = true;
  showCart();
  try {
    const payload = selectionPayload();
    if (
      mode === "pay" &&
      (!paymentRequest || paymentRequest.payload !== payload)
    )
      paymentRequest = {
        payload,
        token: [...crypto.getRandomValues(new Uint8Array(32))]
          .map((v) => v.toString(16).padStart(2, "0"))
          .join(""),
      };
    let j;
    if (
      mode === "code" &&
      lastCode?.payload === payload &&
      lastCode.until > Date.now()
    )
      j = lastCode.result;
    else {
      const r = await fetch("/api/public/code", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...JSON.parse(payload),
          ...(mode === "pay" ? { payment_request: paymentRequest.token } : {}),
          mode: mode,
        }),
      });
      j = await r.json();
      if (!r.ok) throw Error(j.error);
      if (j.payment) {
        savePending(j);
        showPayment(j);
        return;
      }
      lastCode = {
        payload,
        result: j,
        until: Date.now() + j.expires_in * 1000,
      };
    }
    showDialog(
      "Код замовлення",
      `<p>Назвіть код на касі. Касир перевірить замовлення та прийме оплату.</p><strong class="code">${escapeHtml(j.code)}</strong><p>Разом: ${money(j.total)} · Код до ${new Date(lastCode.until).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" })}.</p>`,
      '<button class="primary" data-close>Зрозуміло</button><button data-new-order>Нове замовлення</button>',
    );
  } catch (e) {
    showDialog(
      "Не вдалося оформити",
      `<p>${escapeHtml(e.message)}</p>`,
      "<button data-close>Повернутися</button>",
    );
  } finally {
    submitting = false;
    drawSummary();
  }
}
(async () => {
  try {
    const r = await fetch("/api/public/menu");
    const j = await r.json();
    if (!r.ok) throw Error(j.error);
    products = j.products;
    guestPaymentEnabled = !!j.online_payment;
    if (!j.accepting || !products.length) {
      $("#guestStatus").textContent = j.accepting
        ? "Меню формується"
        : "Меню тимчасово недоступне";
      return;
    }
    $("#guestStatus").hidden = true;
    $("#guestMenu").hidden = false;
    $("#guestCart").hidden = false;
    drawMenu();
  } catch {
    $("#guestStatus").textContent =
      "Не вдалося завантажити меню. Оновіть сторінку.";
  }
})();

setInterval(async () => {
  if (document.hidden) return;
  try {
    const r = await fetch("/api/public/menu");
    if (!r.ok) return;
    const menu = await r.json();
    const wasEnabled = guestPaymentEnabled;
    guestPaymentEnabled = !!menu.online_payment;
    if (
      $("#guestDialog").open &&
      $("#guestDialogTitle").textContent === "Кошик"
    )
      showCart();
    if (wasEnabled && !guestPaymentEnabled && $("#paymentStatus"))
      $("#guestDialog").close();
  } catch {}
}, 15000);
