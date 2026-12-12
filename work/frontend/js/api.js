let stateETag = "",
  pollFailures = 0,
  pollTimer = null,
  stateWaitSupported = false,
  stateWait = null;
async function post(path, d) {
  if (data.access_location) d = { ...d, location_id: data.access_location };
  let r = await fetch("/api/" + path, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify(d),
  });
  let j = await r.json();
  if (!r.ok) {
    let e = Error(j.error);
    e.missing = j.missing;
    throw e;
  }
  await refresh(true);
  return j;
}

function connectionNotice(title, message) {
  let box = document.querySelector("#browserNotice");
  document.querySelector("#browserNoticeTitle").textContent = title;
  document.querySelector("#browserNoticeText").textContent = message;
  if (!hasServerState) document.querySelector("#main").hidden = true;
  setNoticeVisible(true);
}

function setNoticeVisible(open) {
  let box = document.querySelector("#browserNotice");
  if (open === (!box.hidden && box.dataset.noticeClosing !== "true")) return;
  box.dataset.noticeClosing = String(!open);
  disclosure(box, open, 140);
}

let refreshFlight = null,
  refreshQueued = false;
function refresh(afterWrite = false) {
  if (refreshFlight) {
    if (afterWrite) refreshQueued = true;
    return refreshFlight;
  }
  refreshFlight = (async () => {
    let result;
    do {
      refreshQueued = false;
      result = await fetchState();
    } while (refreshQueued);
    return result;
  })().finally(() => {
    refreshFlight = null;
  });
  return refreshFlight;
}

let manualRefreshPending = false,
  manualRefreshUntil = 0,
  manualRefreshTimer = null;
function syncRefreshIndicator() {
  let brand = document.querySelector("#drawerRefresh");
  brand?.classList.toggle("refresh-pending", manualRefreshPending);
  brand?.setAttribute("aria-busy", String(manualRefreshPending));
}
function finishManualRefresh() {
  clearTimeout(manualRefreshTimer);
  if (
    !manualRefreshPending ||
    document.querySelector("#connection").classList.contains("status-offline")
  )
    return;
  let remaining = manualRefreshUntil - performance.now();
  if (remaining > 0) {
    manualRefreshTimer = setTimeout(finishManualRefresh, remaining);
    return;
  }
  manualRefreshPending = false;
  syncRefreshIndicator();
}

async function fetchState() {
  const online = !!window.CafeCloud;
  if (!token) {
    document
      .querySelector("#connection")
      .classList.remove("connection-pending");
    document.querySelector("#connectionText").textContent = "Потрібен ключ";
    connectionNotice(
      "Посилання без ключа доступу",
      "Ви відкрили лише адресу тунелю. На головному телефоні в МініКафе відкрийте «Інтернет-доступ через Termux», перевірте адресу й натисніть «Скопіювати інтернет-посилання». Відкрийте повне посилання з ?key=… або відскануйте створений QR.",
    );
    return false;
  }
  let serial = ++refreshSerial;
  refreshing++;
  if (
    !hasServerState ||
    document.querySelector("#connection").classList.contains("status-offline")
  )
    document.querySelector("#connection").classList.add("connection-pending");
  let controller =
      typeof AbortController === "function" ? new AbortController() : null,
    timer;
  try {
    let timeout = new Promise((_, reject) => {
      timer = setTimeout(() => {
        controller?.abort();
        reject(
          Error(
            online
              ? "Онлайн-сервер не відповів за 12 секунд. Перевірте інтернет і повторіть підключення."
              : "Сервер не відповів за 12 секунд. Перевірте, що сервер МініКафе й тунель Termux працюють, та повторіть підключення.",
          ),
        );
      }, 12000);
    });
    let { r, next } = await Promise.race([
      (async () => {
        let r = await fetch("/api/state", {
          headers: stateETag ? { ...auth, "If-None-Match": stateETag } : auth,
          cache: "no-store",
          signal: controller?.signal,
        });
        if (r.status === 304) return { r };
        if (r.status === 401 || r.status === 403)
          throw Error(
            online
              ? "Онлайн-доступ вимкнено або обмежено адміністратором."
              : "Ключ доступу неправильний. Скопіюйте повне посилання з головного телефона, на якому працює цей тунель.",
          );
        if (!r.ok)
          throw Error(
            (online
              ? "Онлайн-сервер недоступний (HTTP "
              : "Сервер або тунель недоступний (HTTP ") +
              r.status +
              (online
                ? "). Спробуйте ще раз пізніше."
                : "). Перевірте головний телефон і поточну адресу Termux."),
          );
        try {
          return { r, next: await r.json() };
        } catch (e) {
          if (e.name === "AbortError") throw e;
          throw Error(
            online
              ? "Онлайн-сервер повернув неправильну відповідь. Оновіть сторінку й спробуйте ще раз."
              : "Замість даних меню отримано іншу сторінку. Перевірте поточне посилання тунелю та роботу сервера.",
          );
        }
      })(),
      timeout,
    ]);
    if (serial !== refreshSerial || refreshQueued) return false;
    if (r.status === 304) {
      hasServerState = true;
      clearTimeout(startupNoticeTimer);
      pollFailures = 0;
      setNoticeVisible(false);
      document.querySelector("#connectionText").textContent = "Підключено";
      document
        .querySelector("#connection")
        .classList.remove("status-offline", "connection-pending");
      finishManualRefresh();
      return true;
    }
    if (!Array.isArray(next.products) || !Array.isArray(next.orders))
      throw Error(
        online
          ? "Неправильний формат даних онлайн-сервера. Оновіть сторінку."
          : "Сервер повернув неправильний формат даних. Оновіть МініКафе на головному телефоні.",
      );
    if (serial !== refreshSerial) return false;
    let max = Math.max(0, ...next.orders.map((o) => o.id));
    if (sound && seen !== null && max > seen) {
      try {
        let a = new (window.AudioContext || window.webkitAudioContext)(),
          osc = a.createOscillator();
        osc.connect(a.destination);
        osc.frequency.value = 880;
        osc.start();
        osc.stop(a.currentTime + 0.2);
        osc.onended = () => a.close();
      } catch (e) {}
    }
    seen = max;
    let previous = data.versions,
      versions = next.versions,
      changed =
        !versions ||
        !previous ||
        Object.keys(versions).some((k) => versions[k] !== previous[k]),
      productsChanged =
        !versions || !previous || versions.products !== previous.products,
      ordersChanged =
        !versions || !previous || versions.orders !== previous.orders,
      expensesChanged =
        !versions || !previous || versions.expenses !== previous.expenses;
    stateWaitSupported = r.headers.get("X-Cafe-State-Wait") === "1";
    stateETag = r.headers.get("ETag") || "";
    pollFailures = 0;
    data = next;
    if (!allowedView(view)) view = roleView();
    if (data.access_location && ["cash", "bar", "delivery"].includes(view))
      activeLocation = data.access_location;
    if (
      view === "cash" &&
      data.access_location &&
      renderedCashLocation !== activeLocation
    )
      cash();
    if (
      activeLocation &&
      !data.locations?.some((l) => l.id === activeLocation && l.kind === view)
    ) {
      activeLocation = "";
      view = roleView();
      history.replaceState({}, "", "#" + view);
      render();
    }
    if (!allowedView(view)) {
      view = roleView();
      location.hash = view;
      render();
    }
    updateDrawer();
    hasServerState = true;
    clearTimeout(startupNoticeTimer);
    document.querySelector("#main").hidden = false;
    if (view === "cash") {
      moveCashIndicator();
      updateGuestHint();
      renderPendingCheckouts();
      if (dispatchedCheckout && !paidCheckout) {
        document.querySelector("#sum").textContent = money(orderTotal());
        changeDue();
      }
    }
    setNoticeVisible(false);
    document.querySelector("#connectionText").textContent = "Підключено";
    document
      .querySelector("#connection")
      .classList.remove("status-offline", "connection-pending");
    if (
      !issuingOrder &&
      (((ordersChanged || productsChanged) &&
        ["bar", "delivery"].includes(view)) ||
        (changed && view === "history"))
    )
      orders();
    if (ordersChanged && view === "cash") loadCardPayments();
    if (
      productsChanged &&
      view === "cash" &&
      document.querySelector("#tiles")
    ) {
      drawCategories();
      tiles("");
    }
    if (
      productsChanged &&
      view === "menu" &&
      document.querySelector("#editorProducts")
    )
      filterEditorProducts(document.querySelector("#productSearch").value);
    if (
      (productsChanged || expensesChanged) &&
      view === "calculator" &&
      document.querySelector("#calcRows")
    )
      calculatorUpdate();
    revealPage();
    finishManualRefresh();
    return true;
  } catch (e) {
    if (serial !== refreshSerial) return false;
    pollFailures++;
    document.querySelector("#connectionText").textContent = "● Немає зв’язку";
    document
      .querySelector("#connection")
      .classList.remove("connection-pending");
    document.querySelector("#connection").classList.add("status-offline");
    connectionNotice(
      "Не вдалося завантажити меню",
      e.name === "AbortError"
        ? online
          ? "Онлайн-сервер не відповідає. Перевірте інтернет."
          : "Сервер не відповідає. Перевірте МініКафе й Termux на головному телефоні."
        : e.message === "Failed to fetch"
          ? online
            ? "Не вдалося зв’язатися з онлайн-сервером. Перевірте інтернет."
            : "Не вдалося зв’язатися із сервером. Перевірте інтернет і поточну адресу тунелю."
          : e.message,
    );
    return false;
  } finally {
    clearTimeout(timer);
    refreshing--;
  }
}

async function refreshInPlace() {
  manualRefreshPending = true;
  manualRefreshUntil = performance.now() + 400;
  syncRefreshIndicator();
  let ok = await refresh(true);
  if (ok && view === "menu" && document.querySelector("#editorProducts"))
    filterEditorProducts(document.querySelector("#productSearch").value);
  if (ok) finishManualRefresh();
  else {
    manualRefreshPending = true;
    syncRefreshIndicator();
    scheduleRefresh(true);
  }
}

async function waitForLocalState(controller) {
  let timeout = setTimeout(() => controller.abort(), 12000);
  try {
    let response = await fetch("/api/state?wait=1", {
      headers: { ...auth, "If-None-Match": stateETag },
      cache: "no-store",
      signal: controller.signal,
    });
    if (response.status === 200) await response.text();
    return response.status === 200 || response.status === 204;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

function scheduleRefresh(immediate = false, usePolling = false) {
  clearTimeout(pollTimer);
  stateWait?.abort();
  stateWait = null;
  let connection = document.querySelector("#connection");
  if (document.visibilityState === "hidden") {
    connection.classList.remove("connection-lan");
    return;
  }
  let live =
    !immediate &&
    !usePolling &&
    !window.CafeCloud &&
    stateWaitSupported &&
    stateETag &&
    !pollFailures &&
    typeof AbortController === "function";
  connection.classList.toggle("connection-lan", Boolean(live && location.protocol === "http:"));
  let delay = immediate || live
    ? 0
    : Math.min(
        window.CafeCloud ? 60000 : 30000,
        (window.CafeCloud ? 15000 : 2000) * 2 ** Math.min(pollFailures, 4),
      );
  const timer = setTimeout(async () => {
    let fallback = false;
    if (live) {
      let controller = new AbortController();
      stateWait = controller;
      fallback = !(await waitForLocalState(controller));
      if (stateWait !== controller) return;
      if (fallback) connection.classList.remove("connection-lan");
      stateWait = null;
    }
    if (!refreshing) await refresh();
    if (pollTimer === timer) scheduleRefresh(false, fallback);
  }, delay);
  pollTimer = timer;
}
