let paidCheckout = null,
  dispatchedCheckout = null,
  slowPaymentLocation = null;

function cashOrderLocked() {
  return (
    !!(paidCheckout || dispatchedCheckout) ||
    slowPaymentLocation === renderedCashLocation
  );
}

function productUnavailable(p) {
  return (
    !!p.sold_out ||
    locallyUnavailable(p) ||
    (productCashStock(p) != null &&
      (!p.stock_estimated || productStockIsLocal(p)) &&
      productCashStock(p) <= 0)
  );
}
function pageMenu(delta) {
  menuPage += delta;
  tiles("");
}

function step(i, d) {
  if (cashOrderLocked()) return;
  const p = data.products.find((p) => p.id === cart[i].id);
  if (
    d > 0 &&
    p &&
    productCashStock(p) != null &&
    (!p.stock_estimated || productStockIsLocal(p)) &&
    countProduct(p.id) >= productCashStock(p)
  )
    return toast("Недостатній залишок");
  if (cart[i].qty + d <= 0) cart.splice(i, 1);
  else cart[i].qty = Math.min(99, cart[i].qty + d);
  drawCart();
}

function cash() {
  payMode = "cash";
  mixedAuto = true;
  document.querySelector("#main").innerHTML =
    `<div class="cash-switch"><button onclick="returnToCashMenu()">Меню</button><button id="cartTab" onclick="showCashPanel(true)">Замовлення</button></div><div class="grid cash-grid"><section class="panel menu-panel"><div id="categories" class="chips"></div><div id="tiles"></div><div id="menuPages"></div></section><section class="panel cart-panel"><div class="order-paper"><div class="cash-guest-row"><div class="guest-name-entry" onfocusout="closeVisitorSuggestions(event)"><input class="guest-name-field" id="guest" autocomplete="off" onfocus="showVisitorSuggestions()" onclick="if(document.querySelector('#visitorSuggestions').hidden)showVisitorSuggestions()" oninput="showVisitorSuggestions()" aria-label="Ім’я гостя" maxlength="100" placeholder="Ім’я гостя"><div id="visitorSuggestions" class="category-suggestions" onpointerdown="event.preventDefault()" hidden></div></div><output id="checkoutSessionNumber" hidden></output></div><div id="pendingCheckoutList" hidden></div><div id="cart"></div><div class="total" data-gift-hold><span id="totalLabel">Разом</span><b id="sum"></b></div></div><div class="payment-box"><div class="pay-fields"><div class="cash-tender-field" onfocusout="closeCashSuggestions(event)"><label>Готівкою, грн<input data-money id="received" role="combobox" aria-controls="cashSuggestions" aria-expanded="false" autocomplete="off" inputmode="decimal" placeholder="0,00" onfocus="showCashSuggestions()" onclick="showCashSuggestions()" oninput="paymentEdited('cash')"></label><span id="cashSuggestions" role="listbox" aria-label="Номінали готівки" class="category-suggestions" onpointerdown="event.preventDefault()" hidden>${[20, 50, 100, 200, 500, 1000].map((amount) => `<button type="button" id="cashSuggestion${amount}" role="option" aria-selected="false" tabindex="-1" onclick="chooseCashSuggestion(${amount})">${amount}</button>`).join("")}</span></div><label>Карткою, грн<input data-money id="cardPaid" inputmode="decimal" placeholder="0,00" oninput="paymentEdited('card')"></label></div><div class="checkout-summary"><div class="paid-line"><span>Внесено разом</span><b id="paidSum">0,00 ₴</b></div><div id="change" role="status" aria-live="polite">До сплати: —</div></div></div><div class="checkout-send-row"><button id="send" class="primary" onclick="send(undefined, false, this)">Закінчити замовлення</button><button id="dispatchCheckout" class="primary" type="button" aria-label="На видачу" onclick="send(undefined, true, this)">На видачу</button></div><section class="card-payment-history" aria-labelledby="cardPaymentHistoryTitle"><h3 id="cardPaymentHistoryTitle">Історія оплат карткою</h3><div id="cardPaymentHistory" aria-live="polite"></div></section></section></div>`;
  updateGuestHint();
  categoryFilter = "";
  menuPage = 0;
  drawCategories();
  tiles("");
  decorateMoneyFields();
  drawCart();
  showCashPanel(false, true);
  highlightPay();
  loadCardPayments();
  renderPaidCheckout();
  renderPendingCheckouts();
}

async function toggleItemNote(i) {
  let item = cart[i];
  if (!item) return;
  item.showNote = !item.showNote;
  let field = document.querySelector("#itemNote" + i);
  if (!item.showNote && field) {
    field.blur();
    let a = motion(
      field,
      [
        {
          height: field.getBoundingClientRect().height + "px",
          opacity: 1,
          paddingTop: "7px",
          paddingBottom: "7px",
          marginTop: "6px",
        },
        {
          height: "0px",
          minHeight: "0px",
          opacity: 0,
          paddingTop: "0px",
          paddingBottom: "0px",
          marginTop: "0px",
        },
      ],
      160,
    );
    if (a) await a.finished.catch(() => {});
    if (!item.showNote && view === "cash" && document.querySelector("#cart"))
      drawCart();
  } else {
    drawCart();
    let input = document.querySelector("#itemNote" + i);
    if (input) {
      motion(
        input,
        [
          {
            height: "0px",
            minHeight: "0px",
            opacity: 0,
            paddingTop: "0px",
            paddingBottom: "0px",
            marginTop: "0px",
          },
          {
            height: input.getBoundingClientRect().height + "px",
            opacity: 1,
            paddingTop: "7px",
            paddingBottom: "7px",
            marginTop: "6px",
          },
        ],
        160,
      );
      input.focus();
    }
  }
}

function drawCartContent() {
  document.querySelector("#cart").innerHTML = cart.length
    ? cart
        .map(
          (p, i) =>
            `<div class="cart-compact ${giftOrder || p.discounted ? "discount-row" : ""}" data-cart-key="${p._uiKey || (p._uiKey = "cart-" + ++cartMotionSerial)}" data-edit-price="${i}" tabindex="0" aria-label="Змінити ціну позиції" onkeydown="if(event.target===this&&(event.key==='Enter'||event.key===' ')){event.preventDefault();editOrderPrice(${i})}"><div class="cart-compact-main"><b class="cart-name">${esc(p.name)}${p.customPrice ? `<small class="custom-price-label">${p.discounted ? "Знижка " + money((p.discountOriginalPrice - p.price) * p.qty) : "Змінена ціна"}</small>` : ""}</b><button class="note-icon ${p.note ? "has-note" : ""}" aria-label="Коментар до ${esc(p.name)}" onclick="toggleItemNote(${i})">✎</button><button class="qty-button ${p.qty === 1 ? "delete-one" : ""}" aria-label="${p.qty === 1 ? "Видалити позицію" : "Зменшити кількість"}" onclick="step(${i},-1)">${p.qty === 1 ? "×" : "−"}</button><button class="qty-button" aria-label="Збільшити кількість" onclick="step(${i},1)">+</button><span class="cart-qty">${p.qty}</span><strong>${money(giftOrder ? 0 : p.price * p.qty)}</strong></div>${p.showNote ? `<input id="itemNote${i}" class="item-note" maxlength="300" placeholder="Коментар до цієї позиції" value="${esc(p.note)}" oninput="cart[${i}].note=this.value">` : p.note ? `<small class="saved-note">${esc(p.note)}</small>` : ""}</div>`,
        )
        .join("")
    : '<p class="empty-cart">Оберіть товари з меню</p>';
  if (!cart.length) giftOrder = false;
  document.querySelector("#sum").textContent = money(orderTotal());
  document.querySelector("#totalLabel").textContent = giftOrder
    ? "🎁 Подарункове"
    : "Разом";
  document
    .querySelector("[data-gift-hold]")
    .classList.toggle("gift-total", giftOrder);
  if (giftOrder) {
    document.querySelector("#received").value = "";
    document.querySelector("#cardPaid").value = "0.00";
  }
  document.querySelector("#received").disabled = giftOrder;
  document.querySelector("#cardPaid").disabled = giftOrder;
  if (!giftOrder && !paidCheckout && payMode === "cash" && mixedAuto) {
    document.querySelector("#received").value = cart.length
      ? (orderTotal() / 100).toFixed(2)
      : "";
    document.querySelector("#cardPaid").value = "";
  }
  if (payMode === "card") {
    document.querySelector("#cardPaid").value = (orderTotal() / 100).toFixed(2);
    document.querySelector("#received").value = "";
  }
  changeDue();
  let tab = document.querySelector("#cartTab");
  if (tab)
    tab.textContent = "Замовлення · " + cart.reduce((n, p) => n + p.qty, 0);
  updateProductCards();
  if (payMode === "mixed" && mixedAuto) {
    let cash = moneyCents(document.querySelector("#received"));
    document.querySelector("#cardPaid").value = (
      Math.max(0, orderTotal() - (cash || 0)) / 100
    ).toFixed(2);
    changeDue();
  }
}

function showVisitorSuggestions() {
  const field = document.querySelector("#guest");
  const panel = document.querySelector("#visitorSuggestions");
  if (!panel || document.activeElement !== field || cashOrderLocked()) return;
  const query = field.value.trim().toLocaleLowerCase("uk-UA");
  const matches = (data.visitors || []).filter(
    ({ name, aliases = [] }) =>
      !query ||
      [name, ...aliases].some((value) =>
        value
          .toLocaleLowerCase("uk-UA")
          .split(/[\s-]+/)
          .some((_, start, words) =>
            query
              .split(/[\s-]+/)
              .every((prefix, offset) =>
                words[start + offset]?.startsWith(prefix),
              ),
          ),
      ),
  );
  panel.innerHTML = matches
    .map(
      ({ name }, index) =>
        `<button type="button" class="${index === 0 ? "selected" : ""}" tabindex="-1" data-visitor-name="${esc(name)}" onclick="chooseVisitor(this.dataset.visitorName)">${esc(name)}</button>`,
    )
    .join("");
  panel.scrollTop = 0;
  panel.hidden = !matches.length;
}

function visitorSuggestionKey(event) {
  const panel = document.querySelector("#visitorSuggestions");
  if (panel.hidden) return;
  const choices = [...panel.querySelectorAll("button")];
  const current = choices.findIndex((button) =>
    button.classList.contains("selected"),
  );
  if (event.key === "Enter" && (current >= 0 || choices.length === 1)) {
    event.preventDefault();
    chooseVisitor(choices[Math.max(0, current)].dataset.visitorName);
  } else if (event.key === "Escape") {
    event.preventDefault();
    panel.hidden = true;
  } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const next =
      current < 0
        ? event.key === "ArrowDown"
          ? 0
          : choices.length - 1
        : (current + (event.key === "ArrowDown" ? 1 : -1) + choices.length) %
          choices.length;
    choices.forEach((button, index) =>
      button.classList.toggle("selected", index === next),
    );
    choices[next].scrollIntoView({ block: "nearest" });
  }
}

function closeVisitorSuggestions(event) {
  const entry = event.currentTarget;
  // Let the browser finish the tap that moved focus before hiding the popup.
  setTimeout(() => {
    if (!entry.contains(document.activeElement))
      entry.querySelector("#visitorSuggestions").hidden = true;
  }, 150);
}

function chooseVisitor(name) {
  const field = document.querySelector("#guest");
  field.value = name;
  field.dispatchEvent(new Event("input", { bubbles: true }));
  document.querySelector("#visitorSuggestions").hidden = true;
}

function updateGuestHint() {
  const field = document.querySelector("#guest");
  if (!field) return;
  const location = activeLocation || "cash";
  const cashier = locationInfo(location);
  field.required = !editingSticker() && cashier?.guest_name_required === true;
  field.placeholder = field.required
    ? "Ім’я гостя — обов’язково"
    : "Ім’я гостя";
  field.setAttribute("aria-label", field.placeholder);
  const badge = document.querySelector("#checkoutSessionNumber");
  const number = paidCheckout?.number ?? dispatchedCheckout?.number;
  const deferredId = dispatchedCheckout?.id;
  badge.hidden = !number && !deferredId;
  badge.textContent = number
    ? "#" + number
    : deferredId
      ? "№" + deferredId
      : "";
}

function dispatchedOrder() {
  return (
    dispatchedCheckout && data.orders?.find((order) => order.request === draft)
  );
}

function renderPendingCheckouts() {
  const host = document.querySelector("#pendingCheckoutList");
  if (!host) return;
  const pending = (data.orders || []).filter(
    (order) =>
      order.payment_pending &&
      (order.cash_location || "cash") === (renderedCashLocation || "cash"),
  );
  host.hidden = !!(
    editingSticker() ||
    cart.length ||
    dispatchedCheckout ||
    paidCheckout ||
    !pending.length
  );
  let badge = document.querySelector("#pendingCheckoutBadge");
  if (!badge) {
    badge = document.createElement("button");
    badge.type = "button";
    badge.id = "pendingCheckoutBadge";
    badge.innerHTML =
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><span></span>';
    badge.onclick = async (event) => {
      event.stopPropagation();
      if (document.querySelector("#stickerBoard")) closeStickerBoard();
      await showCashPanel(true);
      document.querySelector("#pendingCheckoutList button")?.focus();
    };
    document.querySelector("#stickerToggle").after(badge);
  }
  badge.disabled = host.hidden;
  badge.setAttribute("aria-label", "До оплати: " + pending.length);
  badge.title = badge.getAttribute("aria-label");
  badge.querySelector("span").textContent = pending.length;
  host.innerHTML = host.hidden
    ? ""
    : pending
        .map(
          (order) =>
            `<button type="button" onclick="resumePendingCheckout(${Number(order.id)})">До оплати · №${Number(order.id)} · ${esc(order.guest || "Гість")}</button>`,
        )
        .join("");
}

function resumePendingCheckout(id) {
  if (busy || editingSticker() || cart.length || paidCheckout || dispatchedCheckout) return;
  const order = data.orders?.find(
    (row) =>
      row.id === id &&
      row.payment_pending &&
      (row.cash_location || "cash") === (renderedCashLocation || "cash"),
  );
  if (!order?.request) return;
  draft = order.request;
  dispatchedCheckout = { id, number: order.session_number };
  cart = order.items.map((item) => ({
    ...item,
    id: item.product_id,
    price: item.price,
    qty: item.qty,
    customPrice: true,
  }));
  document.querySelector("#guest").value = order.guest || "";
  updateGuestHint();
  drawCart();
  renderPaidCheckout();
  renderPendingCheckouts();
}

function renderPaidCheckout() {
  const sendButton = document.querySelector("#send");
  if (!sendButton) return;
  document
    .querySelectorAll(".cash-guest-row, #cart, [data-gift-hold]")
    .forEach((element) => (element.inert = cashOrderLocked()));
  const paymentLocked =
    !!paidCheckout || slowPaymentLocation === renderedCashLocation;
  document
    .querySelectorAll(".payment-box, .checkout-send-row")
    .forEach((element) => (element.inert = paymentLocked));
  const next = document.querySelector("#nextCashOrder");
  if (next) next.disabled = !paidCheckout;
  const writing = editingSticker();
  document.querySelector(".order-paper").classList.toggle("writing", writing);
  const sendLabel = writing ? "На дошку" : "Закінчити замовлення";
  if (sendButton.firstChild?.textContent !== sendLabel)
    sendButton.textContent = sendLabel;
  sendButton.setAttribute("aria-label", sendLabel);
  const canDispatch = !(
    giftOrder ||
    dispatchedCheckout ||
    paidCheckout ||
    cloudImportedCodes.has(draft)
  );
  const dispatch = document.querySelector("#dispatchCheckout");
  dispatch.hidden = !writing && !canDispatch;
  const label = writing ? "Відмінити" : "На видачу";
  if (writing) dispatch.innerHTML = "<span>Відмінити</span>";
  else dispatch.textContent = label;
  dispatch.setAttribute("aria-label", label);
}

function beginNextCashOrder() {
  if (busy || !paidCheckout) return;
  resetCashOrder();
  drawCategories();
  renderPaidCheckout();
}

function returnToCashMenu() {
  if (busy) return;
  if (innerWidth <= 999) beginNextCashOrder();
  showCashPanel(false);
}

function resetCashOrder() {
  cashLocationDrafts.delete(renderedCashLocation);
  cart = [];
  giftOrder = false;
  paidCheckout = null;
  dispatchedCheckout = null;
  chosenProducts.clear();
  draft = window.crypto?.randomUUID
    ? window.crypto.randomUUID()
    : String(Date.now()) + "-" + Math.random().toString(36).slice(2);
  if (view !== "cash") return;
  payMode = "cash";
  mixedAuto = true;
  document.querySelector("#guest").value = "";
  document.querySelector("#received").value = "";
  document.querySelector("#cardPaid").value = "0.00";
  updateGuestHint();
  drawCart();
}

function warnMissingGuest(field, trigger) {
  field.setAttribute("aria-invalid", "true");
  field.classList.add("field-invalid");
  const anchor = trigger || document.querySelector("#send");
  if (!anchor) return;
  document.querySelector(".checkout-guest-warning")?.remove();
  const warning = document.createElement("span");
  warning.className = "checkout-guest-warning";
  warning.setAttribute("role", "alert");
  warning.textContent = "Вкажіть ім’я гостя";
  anchor.classList.add("checkout-warning-anchor");
  anchor.append(warning);
  motion(
    warning,
    [
      { opacity: 0, transform: "translateY(5px)" },
      { opacity: 1, transform: "translateY(0)" },
    ],
    180,
  );
  setTimeout(() => {
    if (!warning.isConnected) return;
    const fade = motion(warning, [{ opacity: 1 }, { opacity: 0 }], 180);
    if (fade)
      fade.finished.then(
        () => warning.remove(),
        () => warning.remove(),
      );
    else warning.remove();
  }, 2600);
}

async function send(method, dispatchOnly = false, trigger) {
  if (busy || paidCheckout) return;
  if (editingSticker()) return finishSticker(dispatchOnly);
  updateGuestHint();
  const guestField = document.querySelector("#guest");
  if (!dispatchedCheckout && guestField.required && !guestField.value.trim()) {
    return warnMissingGuest(guestField, trigger);
  }
  if (!cart.length) return toast("Додайте товари до замовлення");
  const slow = dispatchOnly || !!dispatchedCheckout;
  const dispatching =
    slow && !dispatchedCheckout && !giftOrder && !cloudImportedCodes.has(draft);
  const settling = !!dispatchedCheckout;
  let payment = paymentValue(method);
  if (!dispatching && !payment.valid) {
    changeDue();
    document.querySelector(".payment-box").classList.add("payment-blocked");
    if (method === "cash") {
      const change = document.querySelector("#change");
      change.textContent =
        "Не вистачає: " + money(payment.total - payment.cash);
      change.classList.add("payment-error");
    }
    showFieldError(
      document.querySelector("#cardPaid"),
      document.querySelector("#change").textContent,
      document.querySelector("#change"),
    );
    document
      .querySelector("#change")
      .scrollIntoView({ behavior: "smooth", block: "center" });
    toast("Перевірте оплату — замовлення залишилося відкритим");
    return;
  }
  const sentLocation = activeLocation;
  captureLocationDraft();
  const savedDraft = cashLocationDrafts.get(sentLocation);
  let guest = document.querySelector("#guest").value,
    comment = "";
  busy = true;
  document.querySelector("#send").disabled = true;
  if (dispatching && dispatchOnly) {
    const arrow = trigger || document.querySelector("#dispatchCheckout");
    if (arrow)
      motion(
        arrow,
        [
          { transform: "translateY(3px)", opacity: 0.5 },
          { transform: "translateY(-7px)", opacity: 1 },
          { transform: "translateY(0)", opacity: 1 },
        ],
        240,
      );
  }
  if (slow) {
    slowPaymentLocation = sentLocation;
    renderPaidCheckout();
  }
  try {
    let r = await post("order", {
      request: draft,
      stickerVersion: stickerVersions.get(draft),
      ...(activeLocation ? { location_id: activeLocation } : {}),
      ...(dispatching ? { defer_payment: true } : {}),
      ...(settling ? { settle_payment: true } : {}),
      guest,
      number_guest: false,
      comment,
      cash_given: payment.cash,
      card_amount: payment.card,
      gift: giftOrder,
      items: cart.map((p) => ({
        id: p.id,
        qty: p.qty,
        ...(p.customPrice ? { unit_price: p.price } : {}),
        note: p.note || "",
      })),
    });
    stickerVersions.delete(savedDraft.draft);
    stickerSnapshots.delete(savedDraft.draft);
    if (r.payment_pending) {
      const dispatch = { id: r.id, number: r.session_number };
      cashLocationDrafts.set(sentLocation, {
        ...savedDraft,
        dispatchedCheckout: dispatch,
      });
      if (renderedCashLocation === sentLocation) {
        dispatchedCheckout = dispatch;
        if (view === "cash") {
          updateGuestHint();
          drawCart();
        }
      }
      toast("Замовлення №" + r.id + " на видачі");
      return;
    }
    if (slow && !settling) {
      const receipt = {
        id: r.id,
        payment,
        number: r.session_number ?? savedDraft?.dispatchedCheckout?.number,
      };
      cashLocationDrafts.set(sentLocation, {
        ...savedDraft,
        paidCheckout: receipt,
        dispatchedCheckout: null,
      });
      if (renderedCashLocation === sentLocation) {
        paidCheckout = receipt;
        dispatchedCheckout = null;
        if (view === "cash") {
          drawCategories();
          updateGuestHint();
          changeDue();
          renderPaidCheckout();
        }
      }
    } else {
      cashLocationDrafts.delete(sentLocation);
      if (renderedCashLocation === sentLocation) {
        if (view === "cash") {
          if (categoryFilter) {
            categoryFilter = "";
            drawCategories();
            tiles("");
          }
          await showCashPanel(false);
        }
        if (renderedCashLocation === sentLocation) resetCashOrder();
      }
    }
    toast("Замовлення №" + r.id + " збережено");
  } catch (e) {
    toast(e.message);
    if (
      e.missing !== undefined &&
      view === "cash" &&
      renderedCashLocation === sentLocation
    ) {
      document.querySelector("#change").textContent =
        e.missing > 0 ? "Не вистачає: " + money(e.missing) : e.message;
      document.querySelector("#change").classList.add("payment-error");
      document.querySelector(".payment-box").classList.add("payment-blocked");
    }
  } finally {
    slowPaymentLocation = null;
    busy = false;
    let button = document.querySelector("#send");
    if (button) button.disabled = false;
    if (view === "cash") {
      renderPaidCheckout();
      renderPendingCheckouts();
    }
  }
}

function editOrderPrice(index) {
  if (cashOrderLocked() || !cart[index]) return;
  closeOrderDialog(true);
  let p = cart[index],
    box = document.createElement("div");
  box.id = "orderDialog";
  box.className = "order-dialog";
  box.innerHTML = `<form class="order-dialog-card" role="dialog" aria-modal="true" aria-label="Ціна позиції"><h2>Ціна в цьому замовленні</h2><p>${esc(p.name)}</p><label>Ціна за одну порцію, грн<input data-money id="orderPrice" type="number" inputmode="decimal" min="0" max="1000000" step="0.01" required value="${(p.price / 100).toFixed(2)}"></label><p class="muted">Зміниться лише цей рядок замовлення. Ціна в меню залишиться без змін.</p><div class="row"><button type="button" onclick="closeOrderDialog()">Скасувати</button><button class="primary">Зберегти</button></div></form>`;
  document.body.appendChild(box);
  openOrderDialog(box);
  decorateMoneyFields();
  box.querySelector("form").onsubmit = (e) => {
    e.preventDefault();
    let price = moneyCents(box.querySelector("input"));
    if (price === null || price > 100000000) return toast("Перевірте ціну");
    if (cart[index] !== p) {
      closeOrderDialog();
      return;
    }
    p.price = price;
    p.customPrice = true;
    delete p.discounted;
    delete p.discountOriginalPrice;
    closeOrderDialog();
    drawCart();
  };
  const focus = () => {
    if (box.isConnected && box.dataset.closing !== "true")
      box.querySelector("input").focus();
  };
  let entry = box.querySelector(".order-dialog-card").dialogMotion;
  if (entry) entry.finished.then(focus, () => {});
  else focus();
}

function menuCategories() {
  return [
    ...new Set(data.products.filter((p) => p.active).map((p) => p.category)),
  ];
}

function drawCategories() {
  let host = document.querySelector("#categories"),
    categories = ["", ...menuCategories()],
    nextOrder = !!paidCheckout,
    signature = JSON.stringify([nextOrder, categories]);
  if (categoryFilter && !categories.includes(categoryFilter))
    categoryFilter = "";
  if (host.dataset.signature !== signature) {
    host.innerHTML =
      (nextOrder
        ? '<button type="button" id="nextCashOrder" class="primary" onclick="beginNextCashOrder()">Нове замовлення</button>'
        : "") +
      categories
        .map(
          (c, i) =>
            `<button data-category="${esc(c)}" onclick="filterCategory(${i})">${esc(c || "Усе")}</button>`,
        )
        .join("");
    host.dataset.signature = signature;
  }
  host
    .querySelectorAll("[data-category]")
    .forEach((b) =>
      b.classList.toggle("active", b.dataset.category === categoryFilter),
    );
  const next = host.querySelector("#nextCashOrder");
  if (next) next.disabled = !paidCheckout;
}

function filterCategory(i) {
  let category = ["", ...menuCategories()][i];
  if (category === categoryFilter) return;
  categoryFilter = category;
  menuPage = 0;
  drawCategories();
  tiles("");
  animateCategory();
}

function countProduct(id) {
  return cart.filter((p) => p.id === id).reduce((sum, p) => sum + p.qty, 0);
}

function cardMarkup(p) {
  let count = countProduct(p.id);
  return `<button class="tile ${productUnavailable(p) ? "sold-out" : ""}" data-product="${p.id}" aria-disabled="${!!productUnavailable(p)}" onclick="tileClick(event,${p.id})" oncontextmenu="return false">${productVisual(p)}<span class="product-copy"><b>${esc(p.name)}</b>${productCashStock(p) !== undefined && productCashStock(p) !== null ? `<span class="stock-estimate">${p.stock_estimated && !productStockIsLocal(p) ? "≈ " : ""}${productCashStock(p)} шт.</span>` : ""}${productUnavailable(p) ? '<span class="sold-label">Закінчилось</span>' : ""}<span class="tile-price">${money(p.price)}</span><span class="selected-count" ${count > 0 ? "" : "hidden"} aria-label="У замовленні">${count}</span></span></button>`;
}

function tiles(q) {
  let categories = menuCategories(),
    ps = data.products.filter(
      (p) =>
        p.active &&
        (!productStockIsLocal(p) || productCashStock(p) > 0) &&
        !locallyUnavailable(p) &&
        (!categoryFilter || p.category === categoryFilter),
    );
  ps.sort(
    (a, b) =>
      categories.indexOf(a.category) - categories.indexOf(b.category) ||
      a.name.localeCompare(b.name, "uk"),
  );
  let host = document.querySelector("#tiles"),
    box = host.querySelector(".tiles");
  if (!box) {
    host.innerHTML = '<div class="tiles compact-tiles"></div>';
    box = host.firstElementChild;
  }
  patchKeyedList(box, ps.map(cardMarkup).join(""), ".tile", "product");
  let empty = host.querySelector(".muted");
  if (!ps.length && !empty) {
    empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "У цій категорії поки немає товарів.";
    host.append(empty);
  } else if (ps.length) empty?.remove();
  document.querySelector("#menuPages").innerHTML = "";
}

function updateProductCards() {
  document.querySelectorAll("[data-product]").forEach((button) => {
    let id = Number(button.dataset.product),
      p = data.products.find((x) => x.id === id);
    if (!p) return;
    button.classList.toggle("sold-out", !!productUnavailable(p));
    button.setAttribute("aria-disabled", String(!!productUnavailable(p)));
    let count = button.querySelector(".selected-count");
    if (count) {
      let previous = Number(count.textContent),
        next = countProduct(id);
      count.textContent = next;
      count.hidden = next === 0;
      if (next > 0 && previous !== next)
        motion(
          count,
          [
            { transform: "scale(1)" },
            { transform: "scale(1.2)", offset: 0.4 },
            { transform: "scale(1)" },
          ],
          200,
        );
    }
  });
}

function add(id, discounted = false) {
  if (cashOrderLocked()) return;
  let p = data.products.find((x) => x.id === id);
  if (!p || !p.active || productUnavailable(p))
    return toast("Ця позиція закінчилась");
  if (
    productCashStock(p) != null &&
    (!p.stock_estimated || productStockIsLocal(p)) &&
    countProduct(id) >= productCashStock(p)
  )
    return toast("Недостатній залишок");
  productFeedback(id);
  chosenProducts.add(id);
  const price = discounted ? discountedCheckoutPrice(p.price, p) : p.price;
  const existing = cart.find(
    (item) =>
      item.id === id &&
      !item.note &&
      item.qty < 99 &&
      (discounted
        ? item.discounted &&
          item.price === price &&
          item.discountOriginalPrice === p.price
        : !item.customPrice),
  );
  if (existing) existing.qty++;
  else
    cart.push({
      ...p,
      qty: 1,
      note: "",
      ...(discounted
        ? {
            price,
            customPrice: true,
            discounted: true,
            discountOriginalPrice: p.price,
          }
        : {}),
    });
  drawCart();
  updateProductCards();
}

function checkoutDiscount() {
  const percent = Number(localStorage.getItem("minicafe-checkout-discount"));
  return Number.isInteger(percent) && percent >= 1 && percent <= 100
    ? percent
    : 50;
}

function saveCheckoutDiscount(form) {
  localStorage.setItem(
    "minicafe-checkout-discount",
    form.elements.discount.value,
  );
  toast("Знижку збережено");
}

function discountedCheckoutPrice(price, product) {
  const step = 500;
  const rounded = Math.ceil(
    (price * (100 - productCheckoutDiscount(product))) / (100 * step),
  );
  return Math.min(price, rounded * step);
}

function productFeedback(id) {
  let button = document.querySelector('[data-product="' + id + '"]');
  if (!button) return;
  let overlay = button.querySelector(".tile-feedback");
  if (!overlay) {
    overlay = document.createElement("span");
    overlay.className = "tile-feedback";
    overlay.setAttribute("aria-hidden", "true");
    button.appendChild(overlay);
  }
  let opacity = Number(getComputedStyle(overlay).opacity) || 0;
  overlay.feedbackAnimation?.cancel();
  overlay.style.opacity = String(opacity);
  overlay.style.background = "var(--feedback-add, #78aa5d)";
  overlay.feedbackAnimation = overlay.animate(
    [{ opacity }, { opacity: 0.24, offset: 0.35 }, { opacity: 0 }],
    { duration: 750, easing: "cubic-bezier(.25,.1,.25,1)", fill: "forwards" },
  );
  overlay.feedbackAnimation.finished.then(
    () => {
      overlay.style.opacity = "0";
    },
    () => {},
  );
}

function tileClick(event, id) {
  if (lastLongPress.id === id && Date.now() < lastLongPress.until) {
    event.preventDefault();
    return;
  }
  add(id);
}

function beginProductPress(target, x, y) {
  if (!target) return;
  clearProductPress();
  let press = { id: Number(target.dataset.product), target, x, y };
  productPress = press;
  target.classList.add("is-pressed");
  press.timer = setTimeout(() => {
    if (productPress !== press) return;
    press.long = true;
    lastLongPress = { id: press.id, until: Date.now() + 1500 };
    add(press.id, true);
    target.classList.remove("is-pressed");
  }, 300);
}

function clearProductPress() {
  if (productPress) {
    clearTimeout(productPress.timer);
    if (productPress.long)
      lastLongPress = { id: productPress.id, until: Date.now() + 1500 };
    productPress.target.classList.remove("is-pressed");
    productPress = null;
  }
}
