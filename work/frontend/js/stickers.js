// A blank sticker temporarily borrows the cashier, including its payment fields.
const stickerParents = new Map();
function editingSticker() {
  return stickerParents.has(draft);
}

function stickerKey(cashId = renderedCashLocation) {
  return JSON.stringify([
    "minicafe.stickers.v1",
    window.CafeCloud?.stickerOwner || "local",
    cashId || "cash",
  ]);
}
function readStickers(key = stickerKey()) {
  const rows = JSON.parse(localStorage.getItem(key) || "[]");
  if (!Array.isArray(rows)) throw Error("Invalid board");
  return rows;
}
function saveSticker(order) {
  try {
    const rows = readStickers().filter((row) => row.draft !== order.draft);
    // Don't copy product photos or unrelated menu metadata into browser storage.
    const items = order.cart.map(
      ({
        id,
        name,
        price,
        qty,
        note,
        customPrice,
        discounted,
        discountOriginalPrice,
      }) => ({
        id,
        name,
        price,
        qty,
        note,
        customPrice,
        discounted,
        discountOriginalPrice,
      }),
    );
    localStorage.setItem(
      stickerKey(),
      JSON.stringify([{ ...order, cart: items }, ...rows]),
    );
    return true;
  } catch {
    toast("Стікер не збережено. Перевірте пам’ять браузера");
    return false;
  }
}
function removeCompletedSticker(locationId, request) {
  try {
    const key = stickerKey(locationId);
    const rows = readStickers(key);
    if (rows.some((row) => row.draft === request))
      localStorage.setItem(
        key,
        JSON.stringify(rows.filter((row) => row.draft !== request)),
      );
  } catch {
    toast("Перевірте дошку — не вдалося оновити стікери");
  }
}

function closeStickerBoard() {
  document.querySelector("#stickerBoard")?.remove();
  document
    .querySelector("#stickerToggle")
    .setAttribute("aria-expanded", "false");
  syncAppLayout();
}
function toggleStickerBoard() {
  if (document.querySelector("#stickerBoard")) return closeStickerBoard();
  if (view !== "cash" || busy || !document.querySelector("#guest")) return;
  let rows;
  try {
    rows = readStickers();
  } catch {
    return toast("Не вдалося прочитати дошку на цьому пристрої");
  }
  if (
    !editingSticker() &&
    !cashOrderLocked() &&
    rows.some((row) => row.draft === draft)
  ) {
    captureLocationDraft();
    const current = cashLocationDrafts.get(renderedCashLocation);
    if (cart.length || current.guest.trim()) {
      if (!saveSticker(current)) return;
      rows = [current, ...rows.filter((row) => row.draft !== draft)];
    }
  }
  const panel = document.createElement("section");
  panel.id = "stickerBoard";
  panel.innerHTML = `<div class="board-title"><h2>Відкладені замовлення</h2><button onclick="closeStickerBoard()">До каси</button></div>
    <div class="cork"><button type="button" class="paper-note blank-note" aria-label="Нове відкладене замовлення"><span aria-hidden="true">＋</span></button></div>`;
  const cork = panel.querySelector(".cork");
  cork.firstElementChild.onclick = () => openSticker(null);
  for (const row of rows) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "paper-note";
    const amount = (item) => (row.gift ? 0 : item.price * item.qty);
    button.innerHTML = `<b class="note-guest">${esc(row.guest.trim() || "Без імені")}</b>
      <span class="note-items">${row.cart.map((item) => `<span class="note-line"><span title="${esc(item.name)}">${esc(item.name)}</span><span>×${item.qty}</span><b>${money(amount(item))}</b></span>`).join("")}</span>
      <span class="note-total">Всього <b>${money(row.cart.reduce((n, item) => n + amount(item), 0))}</b></span>`;
    button.onclick = () => openSticker(row);
    cork.append(button);
  }
  document.querySelector("#main").append(panel);
  document.querySelector("#main").scrollTop = 0;
  document
    .querySelector("#stickerToggle")
    .setAttribute("aria-expanded", "true");
  syncAppLayout();
}

function restoreStickerCart(order) {
  cart = order.cart.map((item) => {
    const product = data.products.find((p) => p.id === item.id);
    return {
      ...product,
      ...item,
      customPrice: item.customPrice || item.price !== product?.price,
      _uiKey: undefined,
    };
  });
  draft = order.draft;
  giftOrder = order.gift;
  mixedAuto = order.mixedAuto;
  payMode = order.payMode;
  chosenProducts.clear();
  cart.forEach((item) => chosenProducts.add(item.id));
  document.querySelector("#guest").value = order.guest;
  document.querySelector("#received").value = order.cash;
  document.querySelector("#cardPaid").value = order.card;
  updateGuestHint();
  highlightPay();
  drawCart();
  renderPaidCheckout();
  renderPendingCheckouts();
  captureLocationDraft();
}
function openSticker(row) {
  if (busy) return;
  if (editingSticker()) return toast("Збережіть або відмініть поточний стікер");
  if (
    dispatchedCheckout ||
    (cashOrderLocked() && !paidCheckout) ||
    (cloudImportedCodes.has(draft) && !paidCheckout)
  )
    return toast("Спочатку завершіть поточне замовлення");
  if (paidCheckout) beginNextCashOrder();
  captureLocationDraft();
  const current = cashLocationDrafts.get(renderedCashLocation);
  if (row) {
    if (row.draft !== draft || (!cart.length && !current.guest.trim())) {
      if ((cart.length || current.guest.trim()) && !saveSticker(current))
        return;
      restoreStickerCart(row);
    }
  } else {
    resetCashOrder();
    document.querySelector("#guest").removeAttribute("aria-invalid");
    document.querySelector("#guest").classList.remove("field-invalid");
    stickerParents.set(draft, current);
    updateGuestHint();
    renderPaidCheckout();
    renderPendingCheckouts();
  }
  closeStickerBoard();
  showCashPanel(!!row, true);
  document.querySelector("#cart").scrollTop = 0;
}
function finishSticker(cancel) {
  const parent = stickerParents.get(draft);
  if (!parent) return;
  if (!cancel) {
    captureLocationDraft();
    const current = cashLocationDrafts.get(renderedCashLocation);
    if (!current.cart.length && !current.guest.trim())
      return toast("Вкажіть ім’я або додайте позицію");
    if (!saveSticker(current)) return;
  }
  stickerParents.delete(draft);
  restoreStickerCart(parent);
  showCashPanel(false, true);
  toggleStickerBoard();
}
