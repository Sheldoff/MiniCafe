function stockCashLocation() {
  const cash =
    view === "bar" || view === "delivery"
      ? locationInfo()?.linked_cash || "cash"
      : activeLocation || data.access_location || "cash";
  return cash;
}
function productCashStock(p) {
  const cash = stockCashLocation();
  return p.stock_by_cash
    ? p.stock_by_cash[cash] || 0
    : (p.stock_overrides?.[cash] ?? p.stock);
}
function productStockIsLocal(p) {
  return (
    !!p.stock_by_cash || p.stock_overrides?.[stockCashLocation()] !== undefined
  );
}
function cashStockLocations() {
  return allLocations().filter((l) => l.kind === "cash");
}
function editorCashStockValues() {
  const inputs = [...document.querySelectorAll("[data-cash-stock]")];
  if (!inputs.length || inputs[0].disabled) return null;
  return Object.fromEntries(
    inputs.map((input) => [input.dataset.cashStock, Number(input.value || 0)]),
  );
}
function renderCashStock(saved) {
  const host = document.querySelector("#cashStockAllocation");
  if (!host) return;
  const rows = cashStockLocations(),
    raw = document.querySelector("#pstock").value,
    total = Number(raw),
    enabled = raw.trim() !== "" && Number.isSafeInteger(total) && total >= 0;
  host.hidden = rows.length < 2;
  if (host.hidden) {
    host.innerHTML = "";
    return;
  }
  let remaining = enabled ? total : 0;
  const values = rows.map((l) => {
    const n = Math.min(remaining, Math.max(0, saved ? saved[l.id] || 0 : 0));
    remaining -= n;
    return n;
  });

  host.innerHTML = `<h3>Розподіл по касах</h3><p class="editor-field-hint">${enabled ? "0 — товар прихований на цій касі. Після введення кількості решта переходить до наступної каси." : "Вкажіть загальну невід’ємну кількість, щоб розподілити її між касами."}</p>${rows.map((l, i) => `<label class="cash-stock-row" for="cashStock-${l.id}"><span>${locationKindIcon("cash")}${esc(l.name)}</span><input id="cashStock-${l.id}" data-cash-stock="${l.id}" type="number" min="0" max="1000000" step="1" inputmode="numeric" value="${enabled && saved ? values[i] : ""}" ${enabled ? "" : "disabled"} onchange="redistributeCashStock(${i})"></label>`).join("")}`;
}
function redistributeCashStock(changed = -1) {
  if (changed < 0) {
    renderCashStock(null);
    return;
  }
  const inputs = [...document.querySelectorAll("[data-cash-stock]")],
    total = Number(document.querySelector("#pstock").value);
  const edited = inputs[changed];
  const next = inputs[changed + 1];
  if (next && edited.value !== "") {
    const held = inputs.reduce(
      (sum, input) => sum + (input === next ? 0 : Number(input.value || 0)),
      0,
    );
    next.value = String(Math.max(0, total - held));
  }
  const sum = inputs.reduce((n, input) => n + Number(input.value || 0), 0);
  for (const input of inputs) input.setCustomValidity("");
  if (sum !== total && inputs.some((input) => input.value !== ""))
    edited.setCustomValidity("Розподіліть весь загальний залишок між касами");
}

let categoryStockPress = null;

function openCategoryStock(category) {
  const products = data.products.filter(
    (p) => !category || p.category === category,
  );
  const cash = activeLocation || "cash";
  closeOrderDialog(true);
  const box = document.createElement("div");
  box.id = "orderDialog";
  box.className = "order-dialog";
  box.innerHTML = `<form class="order-dialog-card category-stock-card" role="dialog" aria-modal="true" aria-label="Залишки на касі"><h2>${esc(category || "Усі позиції")}</h2><p>${esc(locationInfo(cash)?.name || "Каса")}</p><div class="category-stock-rows">${products
    .map((p) => {
      const stock = productCashStock(p);
      const disabled =
        cashStockLocations().length > 1 && !p.stock_by_cash && p.stock != null;
      return `<label><span>${esc(p.name)}</span><input type="number" min="0" max="1000000" step="1" inputmode="numeric" data-stock-id="${p.id}" value="${stock ?? ""}" ${disabled ? 'disabled placeholder="Спільний залишок" title="Спочатку розподіліть залишок між касами в меню"' : ""}></label>`;
    })
    .join(
      "",
    )}</div><div class="row"><button type="button" onclick="closeOrderDialog()">Скасувати</button><button type="submit" class="primary">Зберегти</button></div></form>`;
  document.body.appendChild(box);
  openOrderDialog(box);
  const form = box.querySelector("form");
  form.onsubmit = async (event) => {
    event.preventDefault();
    const items = [...form.querySelectorAll("[data-stock-id]:enabled")]
      .filter(
        (input) => input.value !== "" && input.value !== input.defaultValue,
      )
      .map((input) => ({
        id: Number(input.dataset.stockId),
        stock: Number(input.value),
        previous: input.defaultValue === "" ? null : Number(input.defaultValue),
      }));
    if (!items.length) return closeOrderDialog();
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    try {
      await post("cash-stock/update", { location_id: cash, items });
      closeOrderDialog();
    } catch (e) {
      toast(e.message);
    } finally {
      button.disabled = false;
    }
  };
}

document.addEventListener("pointerdown", (event) => {
  const button = event.target.closest?.("#categories [data-category]");
  if (!button || !event.isPrimary || event.button !== 0) return;
  const press = { button, x: event.clientX, y: event.clientY, fired: false };
  press.timer = setTimeout(() => {
    if (!button.isConnected) return;
    press.fired = true;
    openCategoryStock(button.dataset.category);
  }, 500);
  categoryStockPress = press;
});
document.addEventListener("pointermove", (event) => {
  if (
    categoryStockPress &&
    Math.hypot(
      event.clientX - categoryStockPress.x,
      event.clientY - categoryStockPress.y,
    ) > 12
  )
    clearTimeout(categoryStockPress.timer);
});
for (const type of ["pointerup", "pointercancel"]) {
  document.addEventListener(type, () => {
    if (!categoryStockPress) return;
    const press = categoryStockPress;
    clearTimeout(press.timer);
    setTimeout(() => {
      if (categoryStockPress === press) categoryStockPress = null;
    }, 350);
  });
}
document.addEventListener(
  "click",
  (event) => {
    if (
      categoryStockPress?.fired &&
      categoryStockPress.button.contains(event.target)
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  },
  true,
);
document.addEventListener("contextmenu", (event) => {
  if (event.target.closest?.("#categories [data-category]"))
    event.preventDefault();
});
document.addEventListener("keydown", (event) => {
  const button = event.target.closest?.("#categories [data-category]");
  if (
    !button ||
    !(event.key === "ContextMenu" || (event.shiftKey && event.key === "F10"))
  )
    return;
  event.preventDefault();
  openCategoryStock(button.dataset.category);
});
