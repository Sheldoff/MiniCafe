function allLocations() {
  const defaultColor =
    getComputedStyle(document.documentElement)
      .getPropertyValue("--default-accent")
      .trim() || "#27634f";
  return [
    { id: "cash", kind: "cash", name: "Каса", color: defaultColor },
    { id: "bar", kind: "bar", name: "Бариста", color: defaultColor },
    { id: "delivery", kind: "delivery", name: "Видача", color: defaultColor },
  ]
    .map((l) => ({
      ...l,
      ...(data.locations || []).find((saved) => saved.id === l.id),
    }))
    .concat(
      (data.locations || []).filter(
        (l) => !["cash", "bar", "delivery"].includes(l.id),
      ),
    );
}
function locationInfo(id = activeLocation || view) {
  return allLocations().find((l) => l.id === id);
}
function locationName() {
  return locationInfo()?.name || "";
}
function itemDestinations(item) {
  const matching = (item.destinations || []).filter(
    (d) => d.route === item.route,
  );
  if (matching.length) return matching;
  return [
    {
      route: item.route,
      id:
        (!item.destinations &&
          (!item.fulfillment_route || item.fulfillment_route === item.route) &&
          item.location_id) ||
        (item.route === "bar" ? "bar" : "delivery"),
    },
  ];
}
function itemAtDestination(item, route, id) {
  return itemDestinations(item).some((d) => d.route === route && d.id === id);
}
function locationKindIcon(kind) {
  return `<span class="location-kind-icon" aria-hidden="true">${settingsIconSvgs[kind === "cash" ? "wallet" : kind === "bar" ? "coffee" : "cake"]}</span>`;
}
function itemAtLocation(item, route) {
  return itemAtDestination(
    item,
    route,
    activeLocation || (route === "bar" ? "bar" : "delivery"),
  );
}
function locationTextColor(color) {
  const rgb = color
    .slice(1)
    .match(/../g)
    .map((n) => parseInt(n, 16) / 255)
    .map((n) => (n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4));
  const luminance = rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  return (luminance + 0.05) / 0.05 >= 1.05 / (luminance + 0.05)
    ? "#000000"
    : "#ffffff";
}
function applyLocationTheme() {
  const root = document.documentElement,
    configured = (data.locations || []).find(
      (l) => l.id === (activeLocation || view),
    ),
    color = configured?.color;
  const header = document.querySelector("header");
  const cashColor = !["cash", "bar", "delivery"].includes(view)
    ? (data.locations || []).find((l) => l.id === "cash")?.color
    : "";
  const validCashColor = /^#[a-fA-F0-9]{6}$/.test(cashColor || "");
  header.toggleAttribute("data-stats-cash-header", validCashColor);
  if (validCashColor) {
    header.style.setProperty("--cash-header-color", cashColor);
    header.style.setProperty(
      "--cash-header-text",
      locationTextColor(cashColor),
    );
  } else {
    header.style.removeProperty("--cash-header-color");
    header.style.removeProperty("--cash-header-text");
  }
  const props = [
    "--accent",
    "--on-accent",
    "--page",
    "--surface",
    "--raised",
    "--input-bg",
    "--border",
    "--location-color",
    "--location-text",
    "--text",
    "--muted",
    "--success",
    "--success-bg",
    "--theme-control-bg",
    "--theme-control-text",
    "--theme-control-border",
  ];
  props.forEach((key) => root.style.removeProperty(key));
  delete root.dataset.locationTheme;
  if (!color || !/^#[a-fA-F0-9]{6}$/.test(color)) return;
  root.dataset.locationTheme = "true";
  const dark = root.dataset.theme === "dark",
    coffee = root.dataset.palette === "coffee",
    mono = root.dataset.palette === "mono";
  const mix = (base, amount) =>
    "#" +
    [0, 1, 2]
      .map((i) =>
        Math.round(
          parseInt(base.slice(1 + i * 2, 3 + i * 2), 16) * (1 - amount) +
            parseInt(color.slice(1 + i * 2, 3 + i * 2), 16) * amount,
        )
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");
  const values = {
    "--text": mono
      ? dark
        ? "#f5f5f5"
        : "#171717"
      : coffee
        ? dark
          ? "#f3e6ca"
          : "#38271d"
        : dark
          ? "#e9efe9"
          : "#26372f",
    "--muted": mono
      ? dark
        ? "#c4c4c4"
        : "#555555"
      : coffee
        ? dark
          ? "#d1bba0"
          : "#705744"
        : dark
          ? "#b0beb2"
          : "#526355",
    "--location-color": color,
    "--location-text": locationTextColor(color),
    "--accent": dark ? mix("#ffffff", 0.45) : color,
    "--page": mix(
      dark ? (mono ? "#111111" : coffee ? "#211914" : "#111815") : "#ffffff",
      0.06,
    ),
    "--surface": mix(
      dark ? (mono ? "#202020" : coffee ? "#2d211b" : "#1c2520") : "#ffffff",
      0.04,
    ),
    "--raised": mix(
      dark ? (mono ? "#353535" : coffee ? "#443125" : "#27342b") : "#ffffff",
      0.12,
    ),
    "--input-bg": mix(
      dark ? (mono ? "#191919" : coffee ? "#261c17" : "#17221d") : "#ffffff",
      0.03,
    ),
    "--border": mix(
      dark
        ? mono
          ? "#777777"
          : coffee
            ? "#94795e"
            : "#65766b"
        : coffee
          ? "#c9b69c"
          : "#d2d8d3",
      0.2,
    ),
  };
  values["--on-accent"] = locationTextColor(values["--accent"]);
  values["--success"] = values["--text"];
  values["--success-bg"] = values["--raised"];
  values["--theme-control-bg"] = values["--raised"];
  values["--theme-control-text"] = values["--text"];
  values["--theme-control-border"] = values["--border"];
  Object.entries(values).forEach(([key, value]) =>
    root.style.setProperty(key, value),
  );
}
function orderLocationStyle(order) {
  const id = order.cash_location || "cash",
    source = (data.locations || []).find((l) => l.id === id),
    color =
      source?.color ||
      (id === "cash"
        ? getComputedStyle(document.documentElement)
            .getPropertyValue("--default-accent")
            .trim() || "#27634f"
        : order.cash_location_color || "#27634f");
  return /^#[a-fA-F0-9]{6}$/.test(color)
    ? `--source-color:${color};--source-text:${locationTextColor(color)}`
    : "";
}
function orderLocationLabel(order) {
  return esc(
    locationInfo(order.cash_location || "cash")?.name ||
      order.cash_location_name ||
      "Каса",
  );
}
function locationUndoKey(route) {
  return activeLocation ? route + "@" + activeLocation : route;
}
function settingsExtras() {
  if (document.querySelector("#settingsExtras")) return;
  const panel = document.querySelector("#main > .panel");
  if (!panel) return;
  panel.classList.add("settings-panel");
  const isCloud = panel.classList.contains("cloud-server-panel");
  if (!isCloud) {
    panel.querySelector("h2")?.remove();
    panel.querySelector(":scope > p")?.remove();
  } else panel.querySelectorAll(":scope > p").forEach((el) => el.remove());
  let actions = panel.querySelector(".cloud-server-actions");
  if (!actions) {
    actions = document.createElement("div");
    for (const b of [...panel.children].filter((e) => e.tagName === "BUTTON"))
      actions.append(b);
    panel.append(actions);
  }
  actions.id = "settingsExtras";
  actions.classList.add("settings-actions");
  if (!data.access_role || data.access_role === "admin")
    actions.insertAdjacentHTML(
      "afterbegin",
      '<button onclick="change(\'locations\')">Локації</button><button onclick="change(\'transactions\')">Історія транзакцій</button><button id="onlinePayToggle" onclick="toggleOnlinePayment()"></button>',
    );
  if (window.CafeNative)
    actions.insertAdjacentHTML(
      "beforeend",
      "<button onclick=\"location.href='minicafe://settings'\">Керування сервером телефона</button>",
    );
  actions.insertAdjacentHTML(
    "beforeend",
    "<button onclick=\"change('appearance')\">Оформлення</button>",
  );
  const button = actions.querySelector("#onlinePayToggle");
  if (button)
    button.textContent =
      data.online_payment_enabled === false
        ? "Онлайн-оплата: вимкнена"
        : "Онлайн-оплата: увімкнена";
}
async function toggleOnlinePayment() {
  const b = document.querySelector("#onlinePayToggle");
  b.disabled = true;
  try {
    await post("settings/update", {
      online_payment_enabled: data.online_payment_enabled === false,
    });
    b.textContent =
      data.online_payment_enabled === false
        ? "Онлайн-оплата: вимкнена"
        : "Онлайн-оплата: увімкнена";
  } catch (e) {
    toast(e.message);
  } finally {
    b.disabled = false;
  }
}
function locationsPage(id = "", fromHistory = false) {
  if (id && !fromHistory)
    history.pushState(
      { ...history.state, cafeLocationEditor: id },
      "",
      location.href,
    );
  const host = document.querySelector("#main"),
    rows = allLocations();
  if (!id) {
    host.innerHTML = `<section class="panel settings-page"><div class="locations-heading"><h2>Локації</h2><button class="primary" onclick="locationsPage('new')">Створити локацію</button></div><div class="location-list">${rows.map((l) => `<div class="location-list-row"><button class="location-open" aria-label="Редагувати ${esc(l.name)}" onclick="locationsPage('${l.id}')">${locationKindIcon(l.kind)}<b class="grow">${esc(l.name)}</b><span class="location-color" style="background:${l.color}"></span>${["cash", "bar", "delivery"].includes(l.id) ? "<small>Основна</small>" : ""}</button>${["cash", "bar", "delivery"].includes(l.id) ? "" : `<button class="danger" aria-label="Видалити ${esc(l.name)}" onclick="deleteLocation('${l.id}',this)">×</button>`}</div>`).join("")}</div><p id="locationError" role="status"></p></section>`;
    return;
  }
  const saved = rows.find((l) => l.id === id),
    editing = saved || { id: "", kind: "cash", name: "", color: "#27634f" },
    selected =
      editing.targets ||
      (editing.mode === "single"
        ? [editing.single_target || "delivery"]
        : [editing.bar_target || "bar", editing.delivery_target || "delivery"]),
    basic = ["cash", "bar", "delivery"].includes(id),
    colors = [...new Set(rows.map((l) => l.color))];
  const menuConfig = editing.guest_menu;
  const menuSettings = `<fieldset class="location-guest-menu"><legend>Меню для відвідувачів</legend><label class="location-target"><input id="locationGuestMenu" type="checkbox" ${menuConfig ? "checked" : ""}>${id === "cash" ? "Налаштувати головне меню" : "Окреме меню для цієї каси"}</label><label>Підпис у шапці<input id="locationMenuTitle" maxlength="40" value="${esc(menuConfig?.title || "")}"></label><details><summary>Позиції та ціни</summary>${data.products
    .filter((product) => product.active)
    .map((product) => {
      const price = menuConfig?.prices[product.id];
      return `<div class="location-menu-item"><label class="location-target"><input type="checkbox" data-menu-product="${product.id}" ${price !== undefined ? "checked" : ""}>${esc(product.name)}</label><input type="number" min="0" max="1000000" step="0.01" inputmode="decimal" value="${(price ?? product.price) / 100}" aria-label="Ціна для ${esc(product.name)}, грн"></div>`;
    })
    .join(
      "",
    )}</details><button id="locationMenuLink" type="button" onclick="shareLocationGuestMenu(this)" ${id === "cash" || (saved && menuConfig) ? "" : "hidden"}>Посилання й QR-код</button><div class="location-menu-share" hidden></div></fieldset>`;
  host.innerHTML = `<section class="panel settings-page"><h2>${saved ? "Редагувати локацію" : "Створити локацію"}</h2><form id="locationForm"><label>Функціонал і група в меню<select id="locationKind" ${basic ? "disabled" : ""}><option value="cash">Каса</option><option value="bar">Бариста</option><option value="delivery">Видача</option></select></label><label>Назва в бічному меню<input id="locationName" maxlength="80" required value="${esc(editing.name)}"></label><div id="locationCashRules">${menuSettings}<label class="location-target"><input id="guestNameRequired" type="checkbox" ${editing.guest_name_required ? "checked" : ""}>Ім’я гостя обов’язкове</label><fieldset><legend>Куди відправляти замовлення</legend><p class="muted">Оберіть потрібних бариста та видачі. Напої йдуть тільки бариста, їжа — тільки на видачу. Якщо обрано кілька черг одного типу, відмітки виконання спільні. Якщо відповідної черги не обрано, використовується основна.</p><div id="locationTargets">${rows
    .filter((l) => l.kind !== "cash" && l.id !== id)
    .map(
      (l) =>
        `<label class="location-target"><input type="checkbox" value="${l.id}" ${selected.includes(l.id) ? "checked" : ""}><span class="location-color" style="background:${l.color}"></span><span>${esc(l.name)}</span></label>`,
    )
    .join(
      "",
    )}</div></fieldset></div><label id="linkedCashField">Прив’язана каса<select id="linkedCash"><option value="">Усі каси — загальна наявність</option>${rows
    .filter((l) => l.kind === "cash")
    .map(
      (l) =>
        `<option value="${l.id}" ${editing.linked_cash === l.id ? "selected" : ""}>${esc(l.name)}</option>`,
    )
    .join(
      "",
    )}</select></label><fieldset class="location-color-editor"><legend>Колір локації</legend><div class="location-color-fields"><label class="color-preview" id="locationColorPreview" style="background:${editing.color};color:${locationTextColor(editing.color)}"><span>Обрати колір</span><input aria-label="Колір локації" id="locationColor" type="color" value="${editing.color}"></label><label>HEX<input id="locationColorHex" value="${editing.color}" pattern="#?[a-fA-F0-9]{6}" maxlength="7" spellcheck="false" autocomplete="off" aria-label="HEX кольору"></label></div><div class="color-rgb">${["R", "G", "B"].map((c, n) => `<label>${c}<input id="color${c}" type="number" min="0" max="255" step="1" inputmode="numeric" value="${parseInt(editing.color.slice(1 + n * 2, 3 + n * 2), 16)}"></label>`).join("")}</div><p class="muted">Колір зберігається для всіх тем. Контраст написів підбирається автоматично.</p></fieldset><div class="location-presets" aria-label="Кольори наявних локацій">${colors.map((color) => `<button type="button" aria-label="Обрати колір ${color}" style="background:${color};color:${locationTextColor(color)}" onclick="setLocationColor('${color}')">✓</button>`).join("")}</div><p id="locationError" role="status"></p>${saved && !basic ? `<button type="button" class="remove" onclick="deleteLocation('${saved.id}',this)">Видалити локацію</button>` : ""}</form></section>`;
  bindLocationColor();
  document.querySelector("#locationKind").value = editing.kind;
  const update = () => {
    document.querySelector("#linkedCashField").hidden =
      document.querySelector("#locationKind").value === "cash";
    document.querySelector("#locationCashRules").hidden =
      document.querySelector("#locationKind").value !== "cash";
  };
  const form = document.querySelector("#locationForm");
  const locationId =
    saved?.id ||
    "loc-" +
      [...crypto.getRandomValues(new Uint8Array(16))]
        .map((v) => v.toString(16).padStart(2, "0"))
        .join("");
  const status = form.querySelector("#locationError");
  const link = form.querySelector("#locationMenuLink");
  link.dataset.location = locationId;
  let timer,
    lastSaved,
    version = 0;
  const snapshot = () => {
    return {
      id: locationId,
      name: form.querySelector("#locationName").value,
      kind: form.querySelector("#locationKind").value,
      color: form.querySelector("#locationColor").value,
      linked_cash: form.querySelector("#linkedCash").value,
      ...(form.querySelector("#locationKind").value === "cash"
        ? {
            guest_menu: form.querySelector("#locationGuestMenu").checked
              ? {
                  title: form.querySelector("#locationMenuTitle").value,
                  prices: Object.fromEntries(
                    [
                      ...form.querySelectorAll("[data-menu-product]:checked"),
                    ].map((field) => [
                      field.dataset.menuProduct,
                      Math.round(
                        field
                          .closest(".location-menu-item")
                          .querySelector("[type=number]").valueAsNumber * 100,
                      ),
                    ]),
                  ),
                }
              : null,
            guest_name_required:
              form.querySelector("#guestNameRequired").checked,
            targets: [
              ...form.querySelectorAll("#locationTargets input:checked"),
            ].map((input) => input.value),
          }
        : {}),
    };
  };
  const save = () => {
    clearTimeout(timer);
    const fields = [...form.querySelectorAll("input")].filter(
      (field) => !field.closest("[hidden]"),
    );
    const values = snapshot();
    if (!values.name.trim() || fields.some((field) => !field.checkValidity()))
      return;
    const json = JSON.stringify(values);
    if (json === lastSaved) return;
    lastSaved = json;
    const current = ++version;
    status.textContent = "Зберігаємо…";
    locationSaveQueue = locationSaveQueue
      .catch(() => {})
      .then(async () => {
        if (current !== version) return;
        try {
          await post("location/save", values);
          if (current !== version) return;
          status.textContent = "Збережено";
          link.hidden = !(locationId === "cash" || values.guest_menu);
          if (!saved && form.isConnected)
            history.replaceState(
              { ...history.state, cafeLocationEditor: locationId },
              "",
              location.href,
            );
        } catch (error) {
          if (current === version) {
            lastSaved = null;
            status.textContent = error.message;
          }
        }
      });
  };
  update();
  lastSaved = saved ? JSON.stringify(snapshot()) : null;
  form.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(save, 350);
  };
  form.onchange = () => {
    update();
    save();
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    save();
  };
}
let locationSaveQueue = Promise.resolve();
async function deleteLocation(id, button) {
  if (!confirm("Видалити цю локацію? Історія замовлень і фінанси залишаться."))
    return;
  button.disabled = true;
  try {
    await locationSaveQueue.catch(() => {});
    await post("location/delete", { id });
    cashLocationDrafts.delete(id);
    locationsPage();
    toast("Локацію видалено");
  } catch (e) {
    document.querySelector("#locationError").textContent = e.message;
    button.disabled = false;
  }
}
function transactionsPage() {
  document.querySelector("#main").innerHTML =
    '<section class="panel settings-page"><h2>Історія транзакцій</h2><div id="bankPaymentHistory"><p class="muted">Історія оплат банки доступна при підключенні до онлайн-сервера.</p></div></section>';
  window.loadBankPaymentHistory?.();
}

async function hideTransaction(id, button) {
  button.disabled = true;
  try {
    await post("transaction/hide", { id });
    button.closest("[data-transaction]")?.remove();
  } catch (e) {
    toast(e.message);
    button.disabled = false;
  }
}

const cashLocationDrafts = new Map();
let renderedCashLocation = "";
function captureLocationDraft() {
  if (view !== "cash" || !document.querySelector("#guest")) return;
  cashLocationDrafts.set(activeLocation, {
    cart: JSON.parse(JSON.stringify(cart)),
    gift: giftOrder,
    paidCheckout,
    dispatchedCheckout,
    draft,
    mixedAuto,
    payMode,
    guest: document.querySelector("#guest").value,
    cash: document.querySelector("#received").value,
    card: document.querySelector("#cardPaid").value,
  });
}
const locationBaseCash = cash;
cash = function () {
  const changing = renderedCashLocation !== activeLocation;
  if (!changing && document.querySelector("#guest")) captureLocationDraft();
  let saved = cashLocationDrafts.get(activeLocation);
  if (changing) {
    cart = saved?.cart || [];
    giftOrder = saved?.gift || false;
    paidCheckout = saved?.paidCheckout || null;
    dispatchedCheckout = saved?.dispatchedCheckout || null;
    draft =
      saved?.draft ||
      crypto.randomUUID?.() ||
      Date.now() + "-" + Math.random().toString(36).slice(2);
  }
  renderedCashLocation = activeLocation;
  locationBaseCash();
  if (saved) {
    document.querySelector("#guest").value = saved.guest;
    document.querySelector("#received").value = saved.cash;
    document.querySelector("#cardPaid").value = saved.card;
    mixedAuto = saved.mixedAuto !== false;
    payMode = saved.payMode || "mixed";
    highlightPay();
    changeDue();
    updateGuestHint();
    renderPaidCheckout();
    renderPendingCheckouts();
  }
};

function availabilityContextCash() {
  return view === "cash"
    ? activeLocation || "cash"
    : locationInfo()?.linked_cash || "";
}
function locallyUnavailable(product) {
  return (product.unavailable_at || []).includes(availabilityContextCash());
}

function drawerLocationColor(id) {
  const saved = (data.locations || []).find((l) => l.id === id);
  return /^#[a-fA-F0-9]{6}$/.test(saved?.color || "")
    ? `data-nav-color="${saved.color}" style="--nav-color:${saved.color}"`
    : "";
}

async function shareLocationGuestMenu(button) {
  const host = button.nextElementSibling;
  if (!host.hidden) {
    host.hidden = true;
    return;
  }
  const online = !!window.CafeCloud;
  const url = new URL(online ? "/" : "/guest", location.origin);
  if (button.dataset.location !== "cash")
    url.searchParams.set("cash", button.dataset.location);
  host.hidden = false;
  host.innerHTML =
    '<input type="url" readonly aria-label="Посилання на меню"><button type="button">Поділитися</button><div class="location-menu-qr"></div>';
  const field = host.querySelector("input");
  field.value = url.href;
  host.querySelector("button").onclick = async () => {
    try {
      if (navigator.share) await navigator.share({ url: url.href });
      else if (navigator.clipboard) {
        await navigator.clipboard.writeText(url.href);
        toast("Посилання скопійовано");
      } else field.select();
    } catch {
      field.select();
    }
  };
  const qrHost = host.querySelector(".location-menu-qr");
  if (!online) {
    const image = new Image();
    image.alt = "QR-код меню";
    image.src =
      "/api/public/menu-qr?cash=" +
      encodeURIComponent(button.dataset.location) +
      "&scheme=" +
      url.protocol.slice(0, -1);
    qrHost.append(image);
    return;
  }
  if (!window.qrcode) {
    const script = document.createElement("script");
    script.src = "/qr-generator.js";
    const loaded = new Promise((resolve, reject) => {
      script.onload = resolve;
      script.onerror = reject;
    });
    document.head.append(script);
    try {
      await loaded;
    } catch {
      qrHost.textContent = "Не вдалося завантажити QR-код";
      return;
    }
  }
  const qr = window.qrcode(0, "M");
  qr.addData(url.href);
  qr.make();
  qrHost.innerHTML = qr.createSvgTag({
    cellSize: 4,
    margin: 16,
    scalable: true,
  });
  qrHost.setAttribute("role", "img");
  qrHost.setAttribute("aria-label", "QR-код меню");
}
