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
const cashMenu = new URLSearchParams(location.search).get("cash") || "";
const menuEndpoint =
  "/api/public/menu" +
  (cashMenu ? "?cash=" + encodeURIComponent(cashMenu) : "");
const orderStorageKey =
  "minicafe-guest-order" + (cashMenu ? ":" + cashMenu : "");
const paymentStorageKey =
  "minicafe-pending-payment" + (cashMenu ? ":" + cashMenu : "");
const wholeMoney = new Intl.NumberFormat("uk-UA", { maximumFractionDigits: 0 });
const cartMoney = (n) => wholeMoney.format(n / 100) + " грн";
const lockedMessage =
  "Замовлення вже оформлено. Щоб змінити позиції, почніть нове замовлення.";
let hintTimer;
function showLockedHint() {
  const hint = $("#guestHint");
  hint.hidden = false;
  hint.textContent = lockedMessage;
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    hint.hidden = true;
    hint.textContent = "";
  }, 4000);
}
let products = [],
  selection = {},
  submitting = false;
let lastCode = null;
try {
  const saved = JSON.parse(sessionStorage.getItem(orderStorageKey));
  if (saved?.result?.code && Number.isFinite(saved.until) && saved.selection) {
    lastCode = saved;
    selection = saved.selection;
  }
} catch {}
function saveCode(value) {
  lastCode = value;
  try {
    if (value) sessionStorage.setItem(orderStorageKey, JSON.stringify(value));
    else sessionStorage.removeItem(orderStorageKey);
  } catch {}
}
let guestPaymentEnabled = false;
let paymentTimer = null,
  paymentRequest = null,
  pendingPayment = null;
function savePending(value) {
  pendingPayment = value;
  if (!value) paymentRequest = null;
  try {
    if (value) localStorage.setItem(paymentStorageKey, JSON.stringify(value));
    else localStorage.removeItem(paymentStorageKey);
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
  pendingPayment = JSON.parse(localStorage.getItem(paymentStorageKey));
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
  return `<button type="button" class="menu-row" data-id="${p.id}" ${!lastCode && (!p.available || count >= p.limit) ? "disabled" : ""} aria-label="Додати ${escapeHtml(p.name)}. У кошику: ${count}">${p.image_url ? `<img class="guest-product-photo" src="${escapeHtml(p.image_url)}" alt="" loading="lazy" onerror="this.hidden=true">` : `<span class="guest-product-placeholder" aria-hidden="true">${p.route === "bar" ? "☕" : "🥐"}</span>`}<span class="item-name"><b>${escapeHtml(p.name)}</b><small>${money(p.price)}${p.available ? "" : " · Закінчилось"}</small></span>${count ? `<b class="quantity tile-quantity">${count}</b>` : ""}</button>`;
}
function changeQty(id, step) {
  if (lastCode) {
    showLockedHint();
    return false;
  }
  if (submitting) return false;
  const p = products.find((item) => item.id === id);
  if (!p || (step > 0 && !p.available)) return false;
  const current = quantity(selection, id);
  selection[id] = Math.max(
    0,
    step < 0 ? current - 1 : Math.min(p.limit, current + 1),
  );
  return true;
}
function drawSummary() {
  const t = totals(selection);
  $("#guestCount").textContent = t.qty;
  $("#guestTotal").textContent = cartMoney(lastCode?.result.total ?? t.sum);
}
function showCart() {
  if (lastCode) return showCode();
  const selected = products.filter((p) => quantity(selection, p.id));
  const total = totals(selection);
  const resume = guestPaymentEnabled && activePayment();
  showDialog(
    "Кошик",
    selected
      .map((p) => {
        const count = quantity(selection, p.id);
        return `<div class="guest-cart-row" data-id="${p.id}"><span><b>${escapeHtml(p.name)}</b><small>${cartMoney(count * p.price)}</small></span><div class="qty-controls"><button type="button" data-step="-1" aria-label="Зменшити ${escapeHtml(p.name)}">−</button><b>${count}</b><button type="button" data-step="1" aria-label="Додати ${escapeHtml(p.name)}" ${!p.available || count >= p.limit ? "disabled" : ""}>+</button></div></div>`;
      })
      .join("") ||
      '<p class="guest-empty">Кошик порожній. Натисніть на позицію в меню, щоб додати її.</p>',
    `<div class="checkout-total"><span>Разом</span><strong>${cartMoney(total.sum)}</strong></div><button id="guestCodeSubmit" class="primary" ${!total.qty || submitting || resume ? "disabled" : ""}>Закінчити замовлення</button>${guestPaymentEnabled ? `<button id="guestSubmit" ${(!total.qty && !resume) || submitting ? "disabled" : ""}>${resume ? "Показати оплату" : "Оплатити онлайн"}</button>` : ""}`,
    "cart",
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
function showDialog(title, body, actions, view = "") {
  $("#guestDialog").dataset.view = view;
  $("#dialogClose").hidden = view === "code" || view === "confirm";
  $("#guestDialogTitle").textContent = title;
  $("#dialogBody").innerHTML = body;
  $("#dialogActions").innerHTML = actions;
  if (!$("#guestDialog").open) $("#guestDialog").showModal();
  if (view === "code" || view === "confirm")
    $("#dialogActions button")?.focus();
}
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
let menuAnimation;
let countAnimation;

function switchMenu(route) {
  if (route === menuRoute) return;
  const offset = route === "instant" ? 24 : -24;
  menuRoute = route;
  drawMenu();
  const tabs = $("#guestMenuTabs");
  if (
    tabs.getBoundingClientRect().top <
    $("header").getBoundingClientRect().bottom
  )
    tabs.scrollIntoView({ block: "start" });
  menuAnimation?.cancel();
  if (!reducedMotion.matches) {
    menuAnimation = $("#foodList").animate(
      [
        { opacity: 0.35, transform: "translateX(" + offset + "px)" },
        { opacity: 1, transform: "translateX(0)" },
      ],
      { duration: 220, easing: "ease-out" },
    );
  }
}

$("#guestMenuTabs").onclick = (event) => {
  const tab = event.target.closest("[data-menu-route]");
  if (tab) switchMenu(tab.dataset.menuRoute);
};

let swipe = null;
document.addEventListener(
  "touchstart",
  (event) => {
    swipe = null;
    if (
      $("#guestMenu").hidden ||
      $("#guestDialog").open ||
      event.touches.length !== 1
    )
      return;
    const touch = event.touches[0];
    swipe = {
      id: touch.identifier,
      x: touch.clientX,
      y: touch.clientY,
      horizontal: false,
    };
  },
  { passive: true },
);
document.addEventListener(
  "touchmove",
  (event) => {
    if (!swipe || event.touches.length !== 1) {
      swipe = null;
      return;
    }
    const touch = event.touches[0];
    const dx = Math.abs(touch.clientX - swipe.x);
    const dy = Math.abs(touch.clientY - swipe.y);
    if (!swipe.horizontal && Math.max(dx, dy) >= 10) {
      if (dx < dy * 1.5) {
        swipe = null;
        return;
      }
      swipe.horizontal = true;
    }
    if (swipe.horizontal && event.cancelable) event.preventDefault();
  },
  { passive: false },
);
document.addEventListener(
  "touchcancel",
  () => {
    swipe = null;
  },
  { passive: true },
);
document.addEventListener(
  "touchend",
  (event) => {
    const start = swipe;
    swipe = null;
    if (!start || event.touches.length || $("#guestDialog").open) return;
    const touch = event.changedTouches[0];
    if (!touch || touch.identifier !== start.id) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (Math.abs(dx) < 48 || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
    if (event.cancelable) event.preventDefault();
    switchMenu(dx < 0 ? "instant" : "bar");
  },
  { passive: false },
);

function animateAdd(tile) {
  if (reducedMotion.matches) return;
  tile.animate([{ transform: "scale(0.96)" }, { transform: "scale(1)" }], {
    duration: 210,
    easing: "ease-out",
  });
  countAnimation?.cancel();
  countAnimation = $("#guestCount").animate(
    [
      { transform: "scale(1)" },
      { transform: "scale(1.35)", offset: 0.4 },
      { transform: "scale(1)" },
    ],
    { duration: 260, easing: "ease-out" },
  );
}

$("#foodList").onclick = (e) => {
  const tile = e.target.closest("[data-id]");
  if (!tile) return;
  const id = Number(tile.dataset.id);
  if (!changeQty(id, 1)) return;
  const p = products.find((p) => p.id === id);
  const count = quantity(selection, id);
  let badge = tile.querySelector(".tile-quantity");
  if (!badge) {
    badge = document.createElement("b");
    badge.className = "quantity tile-quantity";
    tile.append(badge);
  }
  badge.textContent = count;
  tile.setAttribute("aria-label", "Додати " + p.name + ". У кошику: " + count);
  tile.disabled = count >= p.limit;
  drawSummary();
  animateAdd(tile);
};
$("#dialogBody").onclick = (e) => {
  const line = e.target.closest("[data-id]"),
    button = e.target.closest("[data-step]");
  if (!line || !button) return;
  if (!changeQty(Number(line.dataset.id), Number(button.dataset.step))) return;
  drawMenu();
  showCart();
};
$("#dialogActions").onclick = (e) => {
  if (e.target.closest("[data-new-order]") && lastCode) {
    showDialog(
      "Почати нове замовлення?",
      "<p>Кошик буде очищено, а поточний код більше не відображатиметься тут.</p>",
      '<button class="primary" data-confirm-order>Підтвердити</button><button data-keep-order>Скасувати</button>',
      "confirm",
    );
    return;
  }
  if (e.target.closest("[data-keep-order]")) return showCode();
  if (e.target.closest("[data-new-order], [data-confirm-order]")) {
    saveCode(null);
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
$("#guestDialog").addEventListener("click", (event) => {
  const dialog = event.currentTarget;
  if (event.target !== dialog) return;
  const rect = dialog.getBoundingClientRect();
  if (
    event.clientX < rect.left ||
    event.clientX >= rect.right ||
    event.clientY < rect.top ||
    event.clientY >= rect.bottom
  )
    dialog.close();
});
$("#guestDialog").addEventListener("close", () => clearTimeout(paymentTimer));
function showCode() {
  const { result, until } = lastCode;
  const expiry = new Date(until).toLocaleTimeString("uk-UA", {
    hour: "2-digit",
    minute: "2-digit",
  });
  showDialog(
    "Код замовлення",
    `<p>Назвіть код на касі. Касир перевірить замовлення та прийме оплату.</p><strong class="code">${escapeHtml(result.code)}</strong><p class="guest-code-meta"><span>Разом: ${cartMoney(result.total)}</span><span>Код діє до ${expiry}</span></p>`,
    '<button class="primary" data-new-order>Нове замовлення</button>',
    "code",
  );
}
async function submitGuestOrder(mode) {
  if (lastCode) return showCode();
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
    const r = await fetch("/api/public/code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...JSON.parse(payload),
        ...(mode === "pay" ? { payment_request: paymentRequest.token } : {}),
        mode,
        ...(cashMenu ? { cash: cashMenu } : {}),
      }),
    });
    const j = await r.json();
    if (!r.ok) throw Error(j.error);
    if (j.payment) {
      savePending(j);
      if (
        $("#guestDialogTitle").textContent === "Кошик" &&
        $("#guestDialog").open
      )
        showPayment(j);
      return;
    }
    saveCode({ result: j, until: Date.now() + j.expires_in * 1000, selection });
    drawMenu();
    showCode();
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
    const r = await fetch(menuEndpoint);
    const j = await r.json();
    if (!r.ok) throw Error(j.error);
    products = j.products;
    $("#guestMenuLabel").textContent = j.menu_title || "";
    $("#guestMenuLabel").hidden = !j.menu_title;
    if (/^#[0-9a-f]{6}$/i.test(j.menu_color || "")) {
      const rgb = [1, 3, 5]
        .map((i) => parseInt(j.menu_color.slice(i, i + 2), 16) / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      const light = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
      document.documentElement.style.setProperty("--header", j.menu_color);
      document.documentElement.style.setProperty(
        "--header-text",
        light > 0.179 ? "#000" : "#fff",
      );
      $('meta[name="theme-color"]').content = j.menu_color;
    }
    guestPaymentEnabled = !cashMenu && !!j.online_payment;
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
    const r = await fetch(menuEndpoint);
    if (!r.ok) return;
    const menu = await r.json();
    const wasEnabled = guestPaymentEnabled;
    guestPaymentEnabled = !cashMenu && !!menu.online_payment;
    if (
      $("#guestDialog").open &&
      $("#guestDialogTitle").textContent === "Кошик"
    )
      showCart();
    if (wasEnabled && !guestPaymentEnabled && $("#paymentStatus"))
      $("#guestDialog").close();
  } catch {}
}, 15000);
