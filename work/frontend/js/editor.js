function imageUrl(p) {
  return (
    "/api/image/" +
    p.id +
    "?v=" +
    p.image_version +
    "&key=" +
    encodeURIComponent(token)
  );
}

function productVisual(p) {
  return p.image_version
    ? `<span class="product-visual"><img loading="lazy" src="${esc(imageUrl(p))}" alt=""></span>`
    : `<span class="product-visual placeholder" aria-hidden="true">${p.route === "bar" ? "☕" : "🥐"}</span>`;
}

function picturePreview(src) {
  let preview = document.querySelector("#picturePreview");
  preview.classList.toggle("has-image", !!src);
  preview.innerHTML = src
    ? `<img src="${esc(src)}" alt="Попередній перегляд">`
    : "Зображення ще не додано";
  appear(preview, 140, false);
}

async function choosePicture(input) {
  let file = input.files[0];
  if (!file) return;
  const generation = ++imageGeneration;
  imageLoading = true;
  try {
    if (file.size > 15 * 1024 * 1024)
      throw Error("Оберіть зображення до 15 МБ");
    let img = await new Promise((resolve, reject) => {
      let i = new Image(),
        url = URL.createObjectURL(file);
      i.onload = () => {
        URL.revokeObjectURL(url);
        resolve(i);
      };
      i.onerror = () => {
        URL.revokeObjectURL(url);
        reject(Error("Оберіть JPG, PNG або WebP"));
      };
      i.src = url;
    });
    let scale = Math.min(1, 480 / img.naturalWidth, 480 / img.naturalHeight),
      canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    let ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    if (generation !== imageGeneration) return;
    let uri = canvas.toDataURL("image/jpeg", 0.78);
    imageDraft = uri.split(",")[1];
    picturePreview(uri);
  } catch (e) {
    if (generation === imageGeneration) toast(e.message);
  } finally {
    if (generation === imageGeneration) imageLoading = false;
  }
}

function removePicture() {
  imageGeneration++;
  imageLoading = false;
  imageDraft = null;
  document.querySelector("#pimage").value = "";
  picturePreview(null);
}

function menu(reset = false) {
  let main = document.querySelector("#main");
  if (reset) editorDraft = null;
  else captureEditorDraft();
  imageGeneration++;
  imageLoading = false;
  imageDraft = undefined;
  document.querySelector("#main").innerHTML =
    `<div class="grid menu-editor-grid">
<section class="panel product-form-panel" hidden>

  <form id="form" onsubmit="saveProduct(event)">
    <input id="pid" type="hidden">
    <div class="editor-fields">
      <fieldset class="editor-section"><legend>Основні дані</legend>
        <label for="pname">Назва товару</label><input id="pname" required>
        <label for="pcategory">Категорія</label><input id="pcategory" required value="Їжа" autocomplete="off" oninput="suggestCategories(this.value)" onfocus="suggestCategories(this.value)"><div id="categorySuggestions" class="category-suggestions"></div>
        <label for="proute">Куди передавати</label><select id="proute"><option value="bar">Передати бариста</option><option value="instant" selected>Передати на видачу їжі</option></select>
      </fieldset>
      <fieldset class="editor-section"><legend>Ціна й наявність</legend>
        <div class="editor-price-stock"><div><label for="pprice">Ціна, грн</label><input data-money id="pprice" type="number" min="0" step="0.01" required></div><div><label for="pstock">Кількість, необов’язково</label><input id="pstock" oninput="redistributeCashStock()" type="number" min="0" max="1000000" step="1" inputmode="numeric" placeholder="Кількість"></div></div>
        <label class="stock-mode"><input id="pestimated" type="checkbox" onchange="document.querySelector('#pstock').min=this.checked?'-1000000':'0'">Орієнтовна кількість</label><p class="editor-field-hint">З галочкою залишок може бути від’ємним. Порожня кількість — без обмеження залишку.</p><div id="cashStockAllocation"></div>
      </fieldset>
    </div>
    <aside class="editor-media">
      <fieldset class="editor-section"><legend>Фото й видимість</legend>
        <div class="image-editor"><div id="picturePreview" class="image-preview">Зображення ще не додано</div><input id="pimage" aria-label="Зображення товару" type="file" accept="image/*" style="display:none" onchange="choosePicture(this)"><div class="row photo-actions"><button type="button" class="primary" onclick="document.querySelector('#pimage').value='';document.querySelector('#pimage').click()">Обрати фото</button><button type="button" onclick="removePicture()">Прибрати</button></div></div>
        <p class="editor-field-hint">Фото збережеться разом із товаром.</p><input id="pactive" type="checkbox" checked hidden><button id="activeToggle" type="button" class="active-toggle" aria-pressed="true" onclick="toggleProductActive()">● Показувати товар у меню</button>
      </fieldset>
    </aside>
    <div class="row editor-save-actions"><button class="primary">Зберегти</button><button type="button" data-close-editor onclick="closeProductEditor()">Закрити редактор</button></div>
  </form>
</section>
<section class="panel product-list-panel">
  <div class="menu-page-heading"><div><h2>Меню та ціни</h2><p>Натисніть на товар, щоб змінити його дані.</p></div><button class="primary" id="editorToggle" onclick="toggleProductEditor()" aria-expanded="false">＋ Новий товар</button></div>
  <div class="menu-catalog-toolbar"><label for="productSearch">Знайти товар<input id="productSearch" type="search" placeholder="Пошук за назвою" aria-label="Пошук товарів" oninput="filterEditorProducts(this.value)"></label><span id="editorProductCount">${editorProductCount("")}</span></div>
  <div id="editorProducts">${editorProductRows("")}</div>
</section></div>`;

  renderCashStock();
  restoreEditorDraft();
  decorateMoneyFields();
}

function editorMatchingProducts(q) {
  return data.products.filter((p) =>
    p.name.toLocaleLowerCase("uk").includes(q.trim().toLocaleLowerCase("uk")),
  );
}
function editorProductCount(q) {
  return q.trim()
    ? editorMatchingProducts(q).length +
        " з " +
        data.products.length +
        " позицій"
    : data.products.length + " позицій";
}
function editorProductRows(q) {
  return (
    editorMatchingProducts(q)
      .map(
        (
          p,
        ) => `<div class="editor-product" data-product-id="${p.id}" role="button" tabindex="0" aria-label="Редагувати ${esc(p.name)}" onclick="editProduct(${p.id})" onkeydown="if(event.target===this&&(event.key==='Enter'||event.key===' ')){event.preventDefault();editProduct(${p.id})}">
    <div class="editor-product-info">${p.image_version ? `<img class="product-thumb" loading="lazy" src="${esc(imageUrl(p))}" alt="">` : '<span class="editor-placeholder" aria-hidden="true">' + (p.route === "bar" ? "☕" : "🥐") + "</span>"}<span class="grow"><b class="editor-product-name">${esc(p.name)}</b><small>${esc(p.category)}</small></span><strong class="editor-price">${money(p.price)}</strong></div>
    <div class="editor-product-footer">${p.active ? "" : '<span class="editor-product-state is-hidden">○ Приховано</span>'}<button type="button" class="remove" aria-label="Видалити ${esc(p.name)}" onclick="event.stopPropagation();deleteProduct(${p.id})">Видалити</button></div>
  </div>`,
      )
      .join("") ||
    '<div class="menu-catalog-empty"><b>Нічого не знайдено</b><p>Спробуйте іншу назву або додайте новий товар.</p></div>'
  );
}

function updateEditorToggle(open) {
  let button = document.querySelector("#editorToggle");
  if (button) {
    button.textContent = open ? "Закрити редактор" : "＋ Новий товар";
    button.setAttribute("aria-expanded", String(open));
  }
}

function toggleProductEditor() {
  let panel = document.querySelector(".product-form-panel");
  if (panel.hidden || panel.dataset.closing === "true") openProductEditor();
  else closeProductEditor();
}

function animateEditorGap(grid, open) {
  let gap = getComputedStyle(grid).rowGap;
  grid.gapMotion?.cancel();
  grid.style.rowGap = open ? "20px" : "0px";
  grid.gapMotion = motion(
    grid,
    [{ rowGap: gap }, { rowGap: grid.style.rowGap }],
    400,
    "cubic-bezier(.4,0,.2,1)",
  );
}
function openProductEditor(fromHistory = false) {
  const panel = document.querySelector(".product-form-panel");
  if (!panel) return;
  panel.editorMotion?.cancel();
  panel.dataset.closing = "false";
  panel.hidden = false;
  panel.style.height = "";
  panel.style.overflow = "";
  panel.style.opacity = "";
  panel.closest(".menu-editor-grid").classList.add("editing");
  updateEditorToggle(true);
  panel.editorMotion = appear(panel, 180, false);
  if (!window.CafeNative && !fromHistory && !history.state?.cafeEditor)
    history.pushState(
      { ...history.state, cafeEditor: true },
      "",
      location.href,
    );
}
function closeProductEditor(fromHistory = false) {
  captureEditorDraft();
  if (editorDraft) editorDraft.open = false;
  const panel = document.querySelector(".product-form-panel");
  if (!panel || panel.hidden || panel.dataset.closing === "true") return;
  document.activeElement?.blur();
  panel.editorMotion?.cancel();
  panel.dataset.closing = "true";
  updateEditorToggle(false);
  const a = (panel.editorMotion = motion(
    panel,
    [{ opacity: 1 }, { opacity: 0 }],
    140,
  ));
  const finish = () => {
    if (panel.editorMotion !== a) return;
    panel.hidden = true;
    panel.dataset.closing = "false";
    panel.closest(".menu-editor-grid").classList.remove("editing");
  };
  if (a) a.finished.then(finish, () => {});
  else finish();
  if (!window.CafeNative && !fromHistory && history.state?.cafeEditor)
    history.back();
}

function filterEditorProducts(q) {
  const count = document.querySelector("#editorProductCount");
  if (count) count.textContent = editorProductCount(q);
  animateList(
    document.querySelector("#editorProducts"),
    () => {
      patchKeyedList(
        document.querySelector("#editorProducts"),
        editorProductRows(q),
        ".editor-product",
        "productId",
      );
    },
    ".editor-product",
    "productId",
  );
}

function toggleProductActive() {
  let field = document.querySelector("#pactive");
  field.checked = !field.checked;
  updateActiveToggle();
}

function updateActiveToggle() {
  let on = document.querySelector("#pactive").checked,
    b = document.querySelector("#activeToggle");
  b.setAttribute("aria-pressed", String(on));
  b.textContent = on ? "● Показувати товар у меню" : "○ Товар приховано";
}

function editProduct(id) {
  imageGeneration++;
  imageLoading = false;
  imageDraft = undefined;
  document.querySelector("#pimage").value = "";
  let p = data.products.find((x) => x.id === id);
  for (let [k, v] of Object.entries({
    pid: p.id,
    pname: p.name,
    pcategory: p.category,
    pprice: (p.price / 100).toFixed(2),
    proute: p.route,
    pstock: p.stock == null ? "" : p.stock,
  }))
    document.getElementById(k).value = v;
  document.querySelector("#pactive").checked = !!p.active;
  document.querySelector("#pestimated").checked = !!p.stock_estimated;
  document.querySelector("#pstock").min = p.stock_estimated ? "-1000000" : "0";
  updateActiveToggle();
  document.querySelector("#form").dataset.stockBasis = JSON.stringify({
    stock: p.stock ?? null,
    stock_by_cash: p.stock_by_cash || null,
  });
  renderCashStock(p.stock_by_cash);
  picturePreview(p.image_version ? imageUrl(p) : null);
  suggestCategories(p.category);
  openProductEditor();
}

async function saveProduct(e) {
  e.preventDefault();
  const savingForm = e.target;
  if (productSaving) return;
  if (imageLoading) return toast("Зачекайте, зображення обробляється");
  let d = {
    id: Number(document.querySelector("#pid").value) || null,
    name: document.querySelector("#pname").value,
    category: document.querySelector("#pcategory").value,
    price: moneyCents(document.querySelector("#pprice")),
    route: document.querySelector("#proute").value,
    active: document.querySelector("#pactive").checked,
  };
  d.stock =
    document.querySelector("#pstock").value.trim() === ""
      ? null
      : Number(document.querySelector("#pstock").value);
  d.stock_by_cash = editorCashStockValues();
  if (
    d.stock_by_cash &&
    ![...document.querySelectorAll("[data-cash-stock]")].some(
      (input) => input.value !== "",
    )
  ) {
    d.stock_by_cash = null;
  }
  if (d.id && savingForm.dataset.stockBasis)
    d.stock_basis = JSON.parse(savingForm.dataset.stockBasis);
  d.stock_estimated = document.querySelector("#pestimated").checked;
  if (imageDraft !== undefined) d.image = imageDraft;
  let saveButton =
    e.submitter ||
    document.querySelector("#form > .row:last-child button.primary");
  productSaving = true;
  try {
    await post("product", d);
    await savedFeedback(saveButton);
    if (view === "menu" && savingForm.isConnected) menu(true);
    toast("Меню збережено", true);
  } catch (e) {
    toast(e.message);
  } finally {
    productSaving = false;
  }
}

function suggestCategories(value) {
  let categories = [...new Set(data.products.map((p) => p.category))];
  let panel = document.querySelector("#categorySuggestions");
  if (!panel) return;
  let query = value.trim().toLowerCase(),
    matches = categories.filter(
      (c) => !query || c.toLowerCase().includes(query),
    );
  if (!matches.length) {
    hideSuggestions(panel);
    return;
  }
  let opening =
    panel.hidden ||
    !panel.children.length ||
    panel.dataset.hiding === "true" ||
    panel.popupMotion?.playState === "running";
  if (!panel.children.length) panel.hidden = true;
  panel.dataset.hiding = "false";
  panel.innerHTML = matches
    .map(
      (c) =>
        `<button type="button" class="${c.toLowerCase() === query ? "exact-category" : ""}" data-category="${esc(c)}" onclick="document.querySelector('#pcategory').value=this.dataset.category;suggestCategories(this.dataset.category)">${esc(c)}</button>`,
    )
    .join("");
  if (opening) panel.popupMotion = disclosure(panel, true, 140);
}

function captureEditorDraft() {
  let form = document.querySelector("#form");
  if (!form) return;
  editorDraft = {
    fields: {},
    cashStock: editorCashStockValues(),
    stockBasis: form.dataset.stockBasis || "",
    active: document.querySelector("#pactive").checked,
    hasImageDraft: imageDraft !== undefined,
    estimated: document.querySelector("#pestimated").checked,
    imageDraft,
    preview: document.querySelector("#picturePreview").innerHTML,
    open:
      !form.closest(".product-form-panel").hidden &&
      form.closest(".product-form-panel").dataset.closing !== "true",
    search: document.querySelector("#productSearch").value,
  };
  for (let id of ["pid", "pname", "pcategory", "proute", "pprice", "pstock"]) {
    let field = document.getElementById(id);
    editorDraft.fields[id] = id === "pprice" ? moneyRaw(field) : field.value;
  }
}
function restoreEditorDraft() {
  if (!editorDraft) return;
  for (let [id, value] of Object.entries(editorDraft.fields))
    document.getElementById(id).value = value;
  document.querySelector("#pactive").checked = editorDraft.active;
  document.querySelector("#pestimated").checked = !!editorDraft.estimated;
  document.querySelector("#pstock").min = editorDraft.estimated
    ? "-1000000"
    : "0";
  updateActiveToggle();
  document.querySelector("#form").dataset.stockBasis =
    editorDraft.stockBasis || "";
  renderCashStock(editorDraft.cashStock);
  imageDraft = editorDraft.hasImageDraft ? editorDraft.imageDraft : undefined;
  let preview = document.querySelector("#picturePreview");
  preview.innerHTML = editorDraft.preview;
  preview.classList.toggle("has-image", !!preview.querySelector("img"));
  document.querySelector("#productSearch").value = editorDraft.search;
  filterEditorProducts(editorDraft.search);
  if (editorDraft.open) openProductEditor(true);
}
