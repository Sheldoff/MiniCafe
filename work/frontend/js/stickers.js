// A blank sticker temporarily borrows the cashier, including its payment fields.
const stickerParents = new Map();
function editingSticker() {
  return stickerParents.has(draft);
}

const stickerVersions = new Map();
const stickerSnapshots = new Map();
let stickerTimer;
function stickerPayload(order) {
  const { draft, guest, gift, mixedAuto, payMode, cash, card } = order;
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
      note: note || "",
      customPrice,
      discounted,
      discountOriginalPrice,
    }),
  );

  return { draft, guest, gift, mixedAuto, payMode, cash, card, cart: items };
}
async function requestStickers(body) {
  const r = await fetch("/api/stickers", {
    headers: { ...auth, "Content-Type": "application/json" },
    cache: "no-store",
    ...(body
      ? {
          method: "POST",
          body: JSON.stringify({
            ...body,
            location_id: activeLocation || "cash",
          }),
        }
      : {}),
  });
  const result = await r.json();
  if (!r.ok) throw Error(result.error || "Не вдалося оновити дошку");
  return result;
}
async function saveSticker(order) {
  const payload = stickerPayload(order);
  const snapshot = JSON.stringify(payload);
  if (snapshot === stickerSnapshots.get(order.draft)) return true;
  try {
    const saved = await requestStickers({
      ...payload,
      version: stickerVersions.get(order.draft),
    });
    stickerVersions.set(order.draft, saved.version);
    stickerSnapshots.set(order.draft, snapshot);
    return true;
  } catch (error) {
    toast(error.message || "Не вдалося зберегти стікер");
    return false;
  }
}
function closeStickerBoard() {
  clearTimeout(stickerTimer);
  document.querySelector("#stickerBoard")?.remove();
  document
    .querySelector("#stickerToggle")
    .setAttribute("aria-expanded", "false");
  syncAppLayout();
}
async function toggleStickerBoard() {
  if (document.querySelector("#stickerBoard")) return closeStickerBoard();
  if (view !== "cash" || busy || !document.querySelector("#guest")) return;
  if (stickerVersions.has(draft) && !cashOrderLocked()) {
    captureLocationDraft();
    const current = cashLocationDrafts.get(renderedCashLocation);
    busy = true;
    try {
      if (current.cart.length || current.guest.trim())
        await saveSticker(current);
      if (view !== "cash" || draft !== current.draft) return;
    } finally {
      busy = false;
    }
  }
  const panel = document.createElement("section");
  panel.id = "stickerBoard";
  panel.setAttribute("aria-label", "Відкладені замовлення");
  panel.innerHTML = `<div class="cork"><button type="button" class="paper-note blank-note" aria-label="Нове відкладене замовлення"><i class="tape" aria-hidden="true"></i><span aria-hidden="true">＋</span></button></div>`;
  const cork = panel.querySelector(".cork");
  cork.firstElementChild.onclick = () => openSticker(null);
  const status = document.createElement("span");
  status.setAttribute("role", "status");
  status.textContent = "Завантаження…";
  panel.append(status);
  panel.prepend(chalkSurface());
  let signature;
  async function syncBoard() {
    if (!panel.isConnected) return;
    try {
      const { rows } = await requestStickers();
      if (!panel.isConnected) return;
      status.hidden = true;
      if (
        stickerVersions.has(draft) &&
        !rows.some((row) => row.draft === draft)
      ) {
        status.hidden = false;
        status.textContent =
          "Це замовлення вже оформлено або стікер видалено. ";
        const discard = document.createElement("button");
        discard.textContent = "Очистити копію";
        discard.onclick = () => {
          stickerVersions.delete(draft);
          stickerSnapshots.delete(draft);
          resetCashOrder();
          renderPaidCheckout();
          renderPendingCheckouts();
          status.hidden = true;
        };
        status.append(discard);
      }
      const next = JSON.stringify(rows.map((r) => [r.draft, r.version]));
      if (signature === next) return;
      signature = next;
      cork.querySelectorAll(".saved-sticker").forEach((b) => b.remove());
      for (const row of rows) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "paper-note";
        const amount = (item) => (row.gift ? 0 : item.price * item.qty);
        button.innerHTML = `<i class="tape" aria-hidden="true"></i><b class="note-guest">${esc(row.guest.trim() || "Без імені")}</b>
      <span class="note-items">${row.cart.map((item) => `<span class="note-line"><span title="${esc(item.name)}">${esc(item.name)}</span><span>×${item.qty}</span><b>${money(amount(item))}</b></span>`).join("")}</span>
      <span class="note-total">Всього <b>${money(row.cart.reduce((n, item) => n + amount(item), 0))}</b></span>`;
        button.onclick = () => openSticker(row);
        const wrap = document.createElement("div");
        wrap.className = "saved-sticker";
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "remove-sticker";
        const label = row.guest.trim() || "Без імені";
        remove.setAttribute("aria-label", "Видалити стікер «" + label + "»");
        remove.innerHTML =
          '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 3l10 10M13 3 3 13"/></svg>';
        remove.onclick = async () => {
          if (busy || !confirm("Видалити стікер «" + label + "» з усіх кас?"))
            return;
          busy = true;
          try {
            await requestStickers({
              action: "delete",
              draft: row.draft,
              version: row.version,
            });
            wrap.remove();
            if (view === "cash" && draft === row.draft) {
              resetCashOrder();
              renderPaidCheckout();
              renderPendingCheckouts();
              status.hidden = true;
            }
            // Keep the version guard for copies still open in another register.
            stickerSnapshots.delete(row.draft);
          } catch (error) {
            toast(error.message);
          } finally {
            busy = false;
          }
        };
        wrap.append(button, remove);
        cork.append(wrap);
      }
    } catch {
      status.hidden = false;
      status.textContent = "Не вдалося оновити дошку. Повторюємо…";
    } finally {
      if (panel.isConnected) stickerTimer = setTimeout(syncBoard, 3500);
    }
  }
  document.querySelector("#main").append(panel);
  syncBoard();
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
async function openSticker(row) {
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
    if (
      row.draft !== draft ||
      row.version !== stickerVersions.get(draft) ||
      (!cart.length && !current.guest.trim())
    ) {
      if (
        row.draft !== draft &&
        !stickerVersions.has(draft) &&
        (cart.length || current.guest.trim())
      ) {
        busy = true;
        try {
          if (
            !(await saveSticker(current)) ||
            draft !== current.draft ||
            view !== "cash"
          )
            return;
        } finally {
          busy = false;
        }
      }
      stickerVersions.set(row.draft, row.version);
      restoreStickerCart(row);
      stickerSnapshots.set(row.draft, JSON.stringify(stickerPayload(row)));
    }
  } else {
    const carry =
      !stickerVersions.has(draft) && !!(cart.length || current.guest.trim());
    if (!carry) resetCashOrder();
    document.querySelector("#guest").removeAttribute("aria-invalid");
    document.querySelector("#guest").classList.remove("field-invalid");
    stickerParents.set(draft, {
      current,
      carry,
      mobileCart,
      categoryFilter,
      menuPage,
    });
    updateGuestHint();
    renderPaidCheckout();
    renderPendingCheckouts();
  }
  closeStickerBoard();
  showCashPanel(!!row, true);
  document.querySelector("#cart").scrollTop = 0;
}
async function finishSticker(cancel) {
  const parent = stickerParents.get(draft);
  if (!parent) return;
  if (!cancel) {
    captureLocationDraft();
    const current = cashLocationDrafts.get(renderedCashLocation);
    if (!current.cart.length && !current.guest.trim())
      return toast("Вкажіть ім’я або додайте позицію");
    busy = true;
    try {
      if (
        !(await saveSticker(current)) ||
        draft !== current.draft ||
        view !== "cash"
      )
        return;
    } finally {
      busy = false;
    }
  }
  stickerParents.delete(draft);
  if (cancel || !parent.carry) restoreStickerCart(parent.current);
  else {
    resetCashOrder();
    renderPaidCheckout();
    renderPendingCheckouts();
  }
  categoryFilter = parent.categoryFilter;
  menuPage = parent.menuPage;
  drawCategories();
  tiles("");
  showCashPanel(parent.mobileCart, true);
  if (!cancel) toggleStickerBoard();
}
// Draw once. Reuse the same surface when the board reopens or polls.
let chalkCanvas;
function chalkSurface() {
  if (chalkCanvas) return chalkCanvas;
  const el = document.createElement("canvas");
  el.setAttribute("aria-hidden", "true");
  const w = (el.width = 1360),
    h = (el.height = 900);
  const ctx = el.getContext("2d");
  if (!ctx) return el;
  ctx.fillStyle = "rgb(30,47,46)";
  ctx.fillRect(0, 0, w, h);
  let seed = 451;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  ctx.lineCap = "round";
  // Overlapping curved eraser passes leave fine chalk trails.
  for (let i = 0; i < 118; i++) {
    const x = rand() * w,
      y = rand() * h,
      span = 135 + rand() * 370,
      bend = rand() * 240 - 120;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rand() * 1.6 - 0.8);
    ctx.strokeStyle = rand() < 0.7 ? "rgb(220,231,220)" : "rgb(5,22,22)";
    for (let j = 0; j < 95; j++) {
      const dy = (rand() + rand() - 1) * 84;
      ctx.lineWidth = 0.5 + rand() * 3;
      ctx.globalAlpha = 0.002 + rand() * 0.014;
      ctx.beginPath();
      ctx.moveTo(-span * (0.55 + rand() * 0.45), dy);
      ctx.quadraticCurveTo(
        0,
        dy + bend + rand() * 6,
        span * (0.55 + rand() * 0.45),
        dy + rand() * 5,
      );
      ctx.stroke();
    }
    ctx.restore();
  }
  const pixels = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const dust = (rand() + rand() - 1) * 15;
    for (let c = 0; c < 3; c++) pixels.data[i + c] += dust;
  }
  ctx.putImageData(pixels, 0, 0);
  chalkCanvas = el;
  return el;
}
