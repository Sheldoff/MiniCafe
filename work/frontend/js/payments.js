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
  if (!cart.length) {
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
  document.querySelector("#received").value =
    mode === "cash" && cart.length ? (orderTotal() / 100).toFixed(2) : "";
  document.querySelector("#cardPaid").value =
    mode === "card" || mode === "mixed" ? (orderTotal() / 100).toFixed(2) : "";
  highlightPay();
  changeDue();
  if (mode !== "card") document.querySelector("#received").focus();
}

function focusCardPayment() {
  if (payMode !== "cash" || !cart.length || giftOrder || paidCheckout) return;
  selectPay("card");
}

function paymentEdited(which) {
  const cashInput = document.querySelector("#received");
  const cardInput = document.querySelector("#cardPaid");
  if (which === "cash") {
    hideCashSuggestions();
    if (payMode === "cash") mixedAuto = false;
    else if (mixedAuto) {
      const cash = moneyCents(cashInput);
      if (cash !== null)
        cardInput.value = (Math.max(0, orderTotal() - cash) / 100).toFixed(2);
    }
  } else mixedAuto = false;
  if (payMode !== "cash" || which === "card") payMode = "mixed";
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

function selectCashSuggestion(panel, index) {
  const options = [...panel.querySelectorAll('[role="option"]')];
  options.forEach((option, i) =>
    option.setAttribute("aria-selected", String(i === index)),
  );
  const option = options[index];
  document
    .querySelector("#received")
    .setAttribute("aria-activedescendant", option.id);
  const left = option.offsetLeft;
  const right = left + option.offsetWidth;
  if (left < panel.scrollLeft) panel.scrollLeft = left;
  if (right > panel.scrollLeft + panel.clientWidth)
    panel.scrollLeft = right - panel.clientWidth;
}

function showCashSuggestions() {
  const panel = document.querySelector("#cashSuggestions");
  if (panel?.hidden && !paidCheckout && !giftOrder) {
    panel.hidden = false;
    document.querySelector("#received").setAttribute("aria-expanded", "true");
    selectCashSuggestion(panel, 0);
  }
}

function hideCashSuggestions() {
  const panel = document.querySelector("#cashSuggestions");
  if (!panel) return;
  panel.hidden = true;
  const field = document.querySelector("#received");
  field.setAttribute("aria-expanded", "false");
  field.removeAttribute("aria-activedescendant");
}

function cashSuggestionKey(event) {
  const panel = document.querySelector("#cashSuggestions");
  if (
    !panel ||
    panel.hidden ||
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    event.isComposing
  )
    return;
  const options = [...panel.querySelectorAll('[role="option"]')];
  const index = options.findIndex(
    (option) => option.getAttribute("aria-selected") === "true",
  );
  const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[
    event.key
  ];
  if (step) {
    event.preventDefault();
    selectCashSuggestion(
      panel,
      (index + step + options.length) % options.length,
    );
  } else if (event.key === "Enter" && index >= 0) {
    event.preventDefault();
    chooseCashSuggestion(Number(options[index].textContent));
  } else if (event.key === "Escape") {
    event.preventDefault();
    hideCashSuggestions();
  }
}

function closeCashSuggestions(event) {
  if (!event.currentTarget.contains(event.relatedTarget)) hideCashSuggestions();
}

function chooseCashSuggestion(amount) {
  const field = document.querySelector("#received");
  field.blur();
  field.value = amount.toFixed(2);
  paymentEdited("cash");
}
