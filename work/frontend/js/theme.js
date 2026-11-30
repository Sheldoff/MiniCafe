let themeChangeTimer = null;
function themeIcon() {
  return `<span class="theme-icon" aria-hidden="true"><svg class="theme-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg><svg class="theme-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.4 14.2A8.7 8.7 0 0 1 9.8 3.6 8.7 8.7 0 1 0 20.4 14.2Z"/></svg></span>`;
}
function syncThemeControl() {
  let button = document.querySelector("#themeToggle");
  if (!button) return;
  let dark = document.documentElement.dataset.theme === "dark";
  button.setAttribute("aria-checked", String(dark));
  button.setAttribute(
    "aria-label",
    dark ? "Увімкнути світлу тему" : "Увімкнути темну тему",
  );
  button.title = dark ? "Світла тема" : "Темна тема";
}
function setCafeTheme(mode, animate = true, notifyNative = true) {
  if (!["light", "dark"].includes(mode)) return;
  let root = document.documentElement,
    changed = root.dataset.theme !== mode;
  clearTimeout(themeChangeTimer);
  if (
    changed &&
    animate &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    root.classList.add("theme-changing");
    void root.offsetWidth;
  }
  root.dataset.theme = mode;
  root.style.colorScheme = mode;
  try {
    localStorage.setItem("minicafe-theme", mode);
  } catch (e) {}
  let meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = mode === "dark" ? "#142d25" : "#173f35";
  if (meta && root.dataset.palette === "coffee") meta.content = "#4b3022";
  if (meta && root.dataset.palette === "mono")
    meta.content = mode === "dark" ? "#111111" : "#202020";
  syncThemeControl();
  applyLocationTheme();
  clearThemeColorMotion();
  themeChangeTimer = setTimeout(
    () => root.classList.remove("theme-changing"),
    150,
  );
  if (window.CafeNative && notifyNative)
    location.href =
      "minicafe://theme?mode=" +
      mode +
      "&palette=" +
      (root.dataset.palette || "standard");
}
function toggleCafeTheme() {
  setCafeTheme(
    document.documentElement.dataset.theme === "dark" ? "light" : "dark",
  );
}

function setCafePalette(palette, notifyNative = true) {
  if (!["standard", "coffee", "mono"].includes(palette)) return;
  const root = document.documentElement;
  if (palette !== "standard") root.dataset.palette = palette;
  else delete root.dataset.palette;
  try {
    localStorage.setItem("minicafe-palette", palette);
    localStorage.setItem("minicafe-coffee-default-v2", "1");
  } catch (e) {}
  setCafeTheme(root.dataset.theme || "light", false, false);
  if (view === "appearance") appearancePage();
  if ((window.CafeNative || window.CafeAndroidOnline) && notifyNative)
    location.href =
      "minicafe://theme?mode=" + root.dataset.theme + "&palette=" + palette;
}

function appearancePage() {
  const palette = document.documentElement.dataset.palette || "standard";
  document.querySelector("#main").innerHTML =
    `<section class="panel settings-panel"><h2>Оформлення</h2><p class="muted">Виберіть кольори для цього пристрою. Власні кольори локацій зберігаються.</p><div class="appearance-options">${[
      ["standard", "Класична", ["#173f35", "#b3d9a4", "#f5f4ef"]],
      ["coffee", "Кавова · типова", ["#78563f", "#f3e6ca", "#211914"]],
      ["mono", "Чорно-біла", ["#111111", "#ffffff", "#b5b5b5"]],
    ]
      .map(
        ([id, name, colors]) =>
          `<button type="button" class="${palette === id ? "selected" : ""}" aria-pressed="${palette === id}" onclick="setCafePalette('${id}')"><span class="appearance-swatches" aria-hidden="true">${colors.map((c) => `<i style="background:${c}"></i>`).join("")}</span><b>${name}</b>${palette === id ? " ✓" : ""}</button>`,
      )
      .join(
        "",
      )}</div><button type="button" onclick="toggleCafeTheme();appearancePage()">${document.documentElement.dataset.theme === "dark" ? "Увімкнути світлий вигляд" : "Увімкнути темний вигляд"}</button><fieldset class="checkout-mode-settings"><legend>Вигляд каси</legend><div class="checkout-mode-options">${[
      ["classic", "Каса з введенням", !alternativeCheckout()],
      ["alternative", "Спрощена каса", alternativeCheckout()],
    ]
      .map(
        ([mode, label, checked]) =>
          `<label><input type="radio" name="checkout-mode" value="${mode}" ${checked ? "checked" : ""} onchange="setCheckoutMode(this.value)"><span>${label}</span></label>`,
      )
      .join(
        "",
      )}</div><label class="slow-checkout-option"><input type="checkbox" ${slowCheckout() ? "checked" : ""} onchange="setSlowCheckout(this.checked)"> Повільний режим</label></fieldset>${discountSettingsMarkup()}</section>`;
}

function clearThemeColorMotion() {
  for (const animation of document.getAnimations()) {
    if (
      animation.effect
        ?.getKeyframes()
        .some((frame) =>
          Object.keys(frame).some((key) =>
            /color|background|shadow/i.test(key),
          ),
        )
    )
      animation.cancel();
  }
  document.querySelectorAll(".tile-feedback").forEach((overlay) => {
    overlay.feedbackAnimation?.cancel();
    overlay.style.opacity = "0";
  });
}

function checkoutCategoryDiscounts() {
  try {
    return new Map(
      JSON.parse(localStorage.getItem("minicafe-category-discounts") || "[]"),
    );
  } catch {
    return new Map();
  }
}

function productCheckoutDiscount(product) {
  const discounts = checkoutCategoryDiscounts();
  for (const category of [
    product?.category,
    product?.route === "bar" ? "Напої" : "Їжа",
  ]) {
    if (!product || !discounts.has(category)) continue;
    const percent = discounts.get(category);
    if (Number.isInteger(percent) && percent >= 1 && percent <= 100)
      return percent;
  }
  return checkoutDiscount();
}

function discountSettingsMarkup() {
  const discounts = checkoutCategoryDiscounts();
  const categories = new Set([
    "Напої",
    "Їжа",
    ...(data.products || []).map((item) => item.category),
  ]);
  return `<section class="checkout-discount-settings"><h2>Знижки в касі</h2><form onsubmit="event.preventDefault();saveCheckoutDiscount(this)"><label for="checkoutDiscount">Загальна знижка, %</label><div class="checkout-discount-fields"><input id="checkoutDiscount" name="discount" type="number" inputmode="numeric" required min="1" max="100" step="1" value="${checkoutDiscount()}"><button type="submit">Зберегти загальну</button></div></form><p class="muted">Ціна після знижки округлюється вгору до 5 грн. Знижка категорії має пріоритет над загальною.</p><button type="button" onclick="openCategoryDiscount()">Нова знижка</button><form id="categoryDiscountForm" hidden onsubmit="event.preventDefault();setCategoryDiscount(this)"><label for="checkoutDiscountCategory">Категорія</label><select id="checkoutDiscountCategory" name="category">${[
    ...categories,
  ]
    .filter(Boolean)
    .map((name) => `<option value="${esc(name)}">${esc(name)}</option>`)
    .join(
      "",
    )}</select><label for="checkoutCategoryPercent">Знижка категорії, %</label><div class="checkout-discount-fields"><input id="checkoutCategoryPercent" name="percent" type="number" inputmode="numeric" required min="1" max="100" step="1"><button type="submit">Зберегти для категорії</button></div></form><ul id="categoryDiscountList" class="category-discount-list">${[...discounts].map(([name, percent]) => `<li><span>${esc(name)} · ${esc(percent)}%</span><button type="button" data-discount-category="${esc(name)}" onclick="editCategoryDiscount(this.dataset.discountCategory)">Редагувати</button><button type="button" data-discount-category="${esc(name)}" onclick="deleteCategoryDiscount(this.dataset.discountCategory)">Видалити</button></li>`).join("")}</ul></section>`;
}

function setCategoryDiscount(form) {
  const discounts = checkoutCategoryDiscounts();
  discounts.set(
    form.elements.category.value,
    Number(form.elements.percent.value),
  );
  saveCategoryDiscounts(discounts);
}

function openCategoryDiscount() {
  const form = document.querySelector("#categoryDiscountForm");
  form.reset();
  form.hidden = false;
  form.elements.category.focus();
}

function editCategoryDiscount(category) {
  openCategoryDiscount();
  const form = document.querySelector("#categoryDiscountForm");
  form.elements.category.value = category;
  form.elements.percent.value = checkoutCategoryDiscounts().get(category);
  form.elements.percent.focus();
}

function deleteCategoryDiscount(category) {
  const discounts = checkoutCategoryDiscounts();
  discounts.delete(category);
  saveCategoryDiscounts(discounts);
}

function saveCategoryDiscounts(discounts) {
  localStorage.setItem(
    "minicafe-category-discounts",
    JSON.stringify([...discounts]),
  );
  const section = document.querySelector(".checkout-discount-settings");
  const draft = section.querySelector("#checkoutDiscount").value;
  section.outerHTML = discountSettingsMarkup();
  document.querySelector("#checkoutDiscount").value = draft;
}
