function cents(raw) {
  raw = String(raw).trim().replace(",", ".");
  if (!raw) return 0;
  if (!/^\d+(?:\.\d{0,2})?$/.test(raw)) return null;
  let [whole, part = ""] = raw.split("."),
    n = Number(whole) * 100 + Number((part + "00").slice(0, 2));
  return Number.isSafeInteger(n) && n <= 100000000000 ? n : null;
}

function highlightPay() {
  document
    .querySelectorAll("[data-pay]")
    .forEach((b) => b.classList.toggle("selected", b.dataset.pay === payMode));
}

function paymentValue(method) {
  let cash = moneyCents(document.querySelector("#received")),
    card = moneyCents(document.querySelector("#cardPaid")),
    total = orderTotal();
  if (alternativeCheckout()) {
    card = method === "card" ? total : 0;
    if (method === "card") cash = 0;
  }
  return {
    cash,
    card,
    total,
    valid: cash !== null && card !== null && cash + card >= total,
  };
}

function changeDueContent() {
  let out = document.querySelector("#change");
  if (!out) return;
  out.classList.remove("payment-error", "change-positive");
  document.querySelector(".payment-box").classList.remove("payment-blocked");
  let p = paidCheckout?.payment || paymentValue();
  document.querySelector("#paidSum").textContent = money(
    (p.cash ?? 0) + (p.card ?? 0),
  );
  if (!cart.length && !alternativeCheckout()) {
    out.textContent = "До сплати: —";
    return;
  }
  if (p.cash === null || p.card === null) {
    out.textContent = "Введіть коректну суму оплати";
    out.classList.add("payment-error");
    return;
  }
  let diff = cart.length ? p.cash + p.card - p.total : 0;
  out.textContent =
    diff < 0 ? "Не вистачає: " + money(-diff) : "Решта: " + money(diff);
  if (diff < 0) out.classList.add("payment-error");
  else if (diff > 0) out.classList.add("change-positive");
}

function selectPay(mode) {
  payMode = mode;
  mixedAuto = true;
  document.querySelector("#received").value = "";
  document.querySelector("#cardPaid").value =
    mode === "card" || mode === "mixed" ? (orderTotal() / 100).toFixed(2) : "";
  highlightPay();
  changeDue();
  if (mode !== "card") document.querySelector("#received").focus();
}

function paymentEdited(which) {
  let cashInput = document.querySelector("#received"),
    cardInput = document.querySelector("#cardPaid");
  if (which === "cash" && !cashInput.value.trim()) {
    mixedAuto = true;
    cardInput.value = (orderTotal() / 100).toFixed(2);
  } else if (which === "cash" && mixedAuto) {
    let cash = moneyCents(cashInput);
    cardInput.value = (Math.max(0, orderTotal() - (cash || 0)) / 100).toFixed(
      2,
    );
  }
  if (which === "card") mixedAuto = false;
  payMode = "mixed";
  highlightPay();
  changeDue();
}

function isMoneyField(field) {
  if (!field?.matches?.("input")) return false;
  if (field.hasAttribute("data-money")) return true;
  let label = field.closest("label") || field.previousElementSibling;
  return (
    label?.tagName === "LABEL" &&
    /грн|₴/.test(label.textContent) &&
    !/%|кількість/i.test(label.textContent)
  );
}

function moneyRaw(field) {
  let value = String(field.value).trim().replace(",", ".");
  if (!value) return "";
  if (field.dataset.moneyEditing === "true" && !value.includes("."))
    return field.dataset.moneyEdited === "true"
      ? value + ".00"
      : field.dataset.moneyOriginal || value + ".00";
  return value;
}

function moneyCents(field) {
  return cents(moneyRaw(field));
}

function formatMoneyField(field) {
  if (field.dataset.moneyEditing === "true") return;
  let value = moneyCents(field);
  if (field.value.trim() && value !== null)
    field.value = (value / 100).toFixed(2);
}

function decorateMoneyFields(root = document) {
  let fields = root.matches?.("input")
    ? [root]
    : [...root.querySelectorAll("input")];
  fields.forEach((field) => {
    if (!isMoneyField(field)) return;
    field.setAttribute("data-money", "");
    field.type = "text";
    field.inputMode = "numeric";
    field.setAttribute("enterkeyhint", "done");
    field.setAttribute("pattern", "[0-9]+(?:[.,][0-9]{2})?");
    if (!field.closest(".money-control")) {
      let wrap = document.createElement("span");
      wrap.className = "money-control";
      field.before(wrap);
      wrap.append(field);
    }
    formatMoneyField(field);
  });
}

function changeDue() {
  let ids = ["change", "paidSum"],
    before = ids.map((id) => document.getElementById(id)?.textContent);
  changeDueContent();
  ids
    .filter((id) => id !== "change")
    .forEach((id) =>
      highlightAmount(document.getElementById(id), before[ids.indexOf(id)]),
    );
}

function initializeFields(root = document) {
  let inputs = root.matches?.("input")
    ? [root]
    : [...root.querySelectorAll("input")];
  inputs.forEach((i) => {
    if (i.type !== "file") i.setAttribute("enterkeyhint", "done");
  });
  decorateMoneyFields(root);
}

function alternativeCheckout() {
  return localStorage.getItem("minicafe-checkout") !== "classic";
}

function setCheckoutMode(mode) {
  localStorage.setItem("minicafe-checkout", mode);
}

function checkoutButtons() {
  const rows = [
    [7, 8, 9, 500],
    [4, 5, 6, 200],
    [1, 2, 3, 100],
    [0, "+", "C", 50],
  ];
  const keys = rows.flatMap((row) =>
    row.map((key, column) =>
      column === 3
        ? `<button type="button" data-checkout-amount="${key * 100}" aria-label="Додати ${key} грн" onpointerdown="startCheckoutHold(event, this)" onpointermove="moveCheckoutHold(event, this)" onpointerup="cancelCheckoutHold(this)" onpointerleave="cancelCheckoutHold(this)" onpointercancel="cancelCheckoutHold(this)" oncontextmenu="event.preventDefault()" onclick="addCheckoutAmount(event, this)">${key}</button>`
        : `<button type="button" data-checkout-key="${key}" ${key === "+" ? 'aria-label="Додати наступну суму"' : key === "C" ? 'aria-label="Очистити внесену суму"' : ""} onclick="checkoutKey(this.dataset.checkoutKey)">${key}</button>`,
    ),
  );
  return `<div class="checkout-keypad" role="group" aria-label="Введення суми">${keys.join("")}</div><div class="checkout-methods"><button type="button" class="primary" data-checkout-pay="cash" onclick="send('cash')">Готівка</button><button type="button" class="primary" onclick="send('card')">Карта</button></div>`;
}

function checkoutKey(key) {
  if (busy || paidCheckout || giftOrder) return;
  const field = document.querySelector("#received");
  if (key === "+") {
    delete field.dataset.checkoutEntry;
    return;
  }
  if (key === "C") {
    updateCheckoutAmount(-(moneyCents(field) ?? 0));
    return;
  }
  const entry = Number(field.dataset.checkoutEntry || 0);
  const next = entry * 10 + Number(key) * 100;
  updateCheckoutAmount(next - entry, next);
}

function updateCheckoutAmount(delta, entry = 0) {
  if (busy || paidCheckout || giftOrder) return;
  const field = document.querySelector("#received");
  const amount = Math.max(0, (moneyCents(field) ?? 0) + delta);
  if (amount > 100000000000) return;
  field.value = (amount / 100).toFixed(2);
  if (entry) field.dataset.checkoutEntry = String(entry);
  else delete field.dataset.checkoutEntry;
  changeDue();
}

function startCheckoutHold(event, button) {
  if (!event.isPrimary || event.button !== 0) return;
  cancelCheckoutHold(button);
  button.checkoutHeld = false;
  button.checkoutStart = [event.clientX, event.clientY];
  button.checkoutTimer = setTimeout(() => {
    button.checkoutHeld = true;
    updateCheckoutAmount(-Number(button.dataset.checkoutAmount));
  }, 400);
}

function moveCheckoutHold(event, button) {
  const start = button.checkoutStart;
  if (
    start &&
    Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 10
  ) {
    cancelCheckoutHold(button);
    button.checkoutHeld = true;
  }
}

function cancelCheckoutHold(button) {
  clearTimeout(button.checkoutTimer);
  button.checkoutStart = null;
}

function addCheckoutAmount(event, button) {
  if (event.detail === 0 || !button.checkoutHeld)
    updateCheckoutAmount(Number(button.dataset.checkoutAmount));
}
