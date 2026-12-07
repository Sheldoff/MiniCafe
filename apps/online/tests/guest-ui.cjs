const assert = require("node:assert/strict");
const {
  chromium,
  webkit,
  chromeOptions,
} = require("../../../work/tests/ui/helpers.cjs");
const local = process.env.CAFE_LOCAL_GUEST === "1";
const base =
  (local ? process.env.CAFE_TEST_URL : process.env.CAFE_CLOUD_TEST_URL) ||
  "http://127.0.0.1:8791";
const key = process.env.CAFE_TEST_KEY || "phone-test-key";
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base))
  throw Error("Local server required");
(async () => {
  for (const [name, engine, options] of [
    ["Chrome", chromium, chromeOptions],
    ["WebKit", webkit, {}],
  ]) {
    const b = await engine.launch({ headless: true, ...options });
    try {
      const p = await b.newPage({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
      });
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      if (local)
        await p.request.post(base + "/api/public-settings", {
          headers: { "X-Cafe-Key": key },
          data: { enabled: true },
        });
      await p.addInitScript(() =>
        localStorage.setItem(
          "minicafe-pending-payment",
          JSON.stringify({
            token: "a".repeat(64),
            reference: "MC-OLD",
            total: 5000,
            expires: 1,
          }),
        ),
      );
      await p.goto(base + (local ? "/guest" : ""));
      assert.equal(
        await p.locator("#guestDialog").evaluate((el) => el.open),
        false,
      );
      assert.equal(
        await p.evaluate(() =>
          localStorage.getItem("minicafe-pending-payment"),
        ),
        null,
      );
      await p.locator("#foodList .menu-row").first().waitFor();
      assert.equal(
        await p.getByText("Вхід для працівників", { exact: true }).count(),
        0,
      );
      assert.equal(await p.locator("a.brand").count(), 0);
      await p.setViewportSize({ width: 1280, height: 260 });
      await p.mouse.move(20, 130);
      await p.mouse.wheel(0, 200);
      await p.waitForFunction(() => window.scrollY > 0);
      await p.setViewportSize({ width: 390, height: 844 });
      await p.evaluate(() => window.scrollTo(0, 0));
      const cdp = name === "Chrome" ? await p.context().newCDPSession(p) : null;
      for (const [start, end, route] of [
        [340, 170, "instant"],
        [2, 170, "bar"],
      ]) {
        if (cdp) {
          for (const [type, x] of [
            ["touchStart", start],
            ["touchMove", (start + end) / 2],
            ["touchMove", end],
            ["touchEnd", null],
          ]) {
            await cdp.send("Input.dispatchTouchEvent", {
              type,
              touchPoints: x === null ? [] : [{ x, y: 155 }],
            });
          }
        } else {
          await p.evaluate(
            ([start, end]) => {
              const target = document.elementFromPoint(start, 155);
              const dispatch = (type, x) => {
                const point = { identifier: 0, clientX: x, clientY: 155 };
                const event = new Event(type, {
                  bubbles: true,
                  cancelable: true,
                });
                Object.defineProperties(event, {
                  touches: { value: type === "touchend" ? [] : [point] },
                  changedTouches: { value: [point] },
                });
                target.dispatchEvent(event);
              };
              dispatch("touchstart", start);
              dispatch("touchmove", (start + end) / 2);
              dispatch("touchend", end);
            },
            [start, end],
          );
        }
        assert.equal(
          await p
            .locator('[data-menu-route="' + route + '"]')
            .getAttribute("aria-pressed"),
          "true",
        );
      }
      assert.equal(await p.locator("#guestCount").innerText(), "0");

      await p.locator("#foodList .menu-row:not(:disabled)").first().click();
      await p.locator("#foodList .menu-row:not(:disabled)").first().click();
      assert.equal(
        await p.locator("#foodList .quantity").first().innerText(),
        "2",
      );
      await p.locator("#guestCart").click();
      await p.locator('#dialogBody [data-step="-1"]').first().click();
      assert.match(
        await p.locator(".guest-cart-row small").first().innerText(),
        /^\d+ грн$/,
      );
      await p.mouse.click(2, 2);
      await p.locator("#guestDialog").waitFor({ state: "hidden" });
      await p.locator('[data-menu-route="instant"]').click();
      const food = p.locator("#foodList .menu-row:not(:disabled)").first();
      if (await food.count()) await food.click();
      await p.locator('[data-menu-route="bar"]').click();
      assert.equal(
        await p.locator("#foodList .quantity").first().innerText(),
        "1",
      );
      assert.equal(await p.locator("#guestFullName").count(), 0);
      await p.locator("#guestCart").click();
      await p.locator("#guestCodeSubmit").click();
      await p.locator(".code").waitFor();
      const code = (await p.locator(".code").innerText()).trim();
      assert.match(code, /^\d{3}$/);
      assert.equal(await p.locator("#guestDialog button:visible").count(), 1);
      assert.match(
        await p.locator(".guest-code-meta span").last().innerText(),
        /^Код діє до /,
      );
      await p.keyboard.press("Escape");
      const lockedCount = await p.locator("#guestCount").innerText();
      await p.locator("#foodList .menu-row:not(:disabled)").first().click();
      await p.locator("#guestHint").waitFor();
      assert.equal(await p.locator("#guestCount").innerText(), lockedCount);
      await p.reload();
      await p.locator("#guestCart").click();
      await p.locator(".code").waitFor();
      assert.equal((await p.locator(".code").innerText()).trim(), code);
      await p.locator("[data-new-order]").click();
      await p.locator("[data-keep-order]").click();
      assert.equal((await p.locator(".code").innerText()).trim(), code);
      const a = await b.newPage({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
      });
      a.on("pageerror", (e) => errors.push(e.message));
      if (local)
        await a.addInitScript(() => {
          // Plain LAN HTTP lacks randomUUID in browsers; localhost normally has it.
          Object.defineProperty(window.crypto, "randomUUID", {
            value: undefined,
          });
        });
      if (!local)
        await a.setExtraHTTPHeaders({
          Cookie: "__Host-minicafe_session=" + "1".repeat(64),
        });
      await a.addInitScript(() =>
        localStorage.setItem("minicafe-checkout", "classic"),
      );
      await a.goto(base + (local ? "/?key=" + key : "/admin"));
      await a.locator("[data-guest-code]").waitFor();
      await a.locator("[data-guest-code]").click();
      await a.locator(`[data-pending-code="${code}"]`).click();

      await a.waitForFunction(() => mobileCart && cart.length > 0);
      assert.ok(await a.locator("#sum").innerText());
      assert.ok(
        await a.evaluate(
          async (code) =>
            (
              await (await fetch("/api/guest-codes", { headers: auth })).json()
            ).codes.some((c) => c.code === code),
          code,
        ),
        "loading draft must not remove code",
      );
      assert.equal(await a.locator("#guest").inputValue(), "");
      await a.locator("#send").click();
      await a.waitForFunction(() => !busy && cart.length === 0);
      assert.equal(
        await a.evaluate(
          async (code) =>
            (
              await (await fetch("/api/guest-codes", { headers: auth })).json()
            ).codes.some((c) => c.code === code),
          code,
        ),
        false,
        "paid code disappears",
      );
      const badges = await a.evaluate(() => {
        const saved = data.orders;
        data.orders = [
          {
            items: [
              {
                route: "bar",
                qty: 3,
                status: "new",
                unit_issued: [true, false, false],
              },
              { route: "bar", qty: 2, status: "new" },
              { route: "instant", qty: 5, status: "new" },
              { route: "instant", qty: 10, status: "cancelled" },
            ],
          },
        ];
        updateDrawer();
        const result = [...document.querySelectorAll(".drawer-unit-count")].map(
          (e) => e.textContent,
        );
        data.orders = [];
        updateDrawer();
        const empty = document.querySelectorAll(".drawer-unit-count").length;
        data.orders = saved;
        updateDrawer();
        return { result, empty };
      });
      assert.deepEqual(badges, { result: ["4", "5"], empty: 0 });
      assert.equal(
        await a.evaluate(
          async (code) =>
            (
              await fetch("/api/guest-code", {
                method: "POST",
                headers: { ...auth, "Content-Type": "application/json" },
                body: JSON.stringify({ code }),
              })
            ).status,
          code,
        ),
        400,
        "paid code cannot be reused",
      );
      await a.evaluate(() => {
        editorDraft = null;
        change("menu");
      });
      await a.locator("#editorToggle").click();
      await a.locator("#pname").fill("Незбережена чернетка");
      assert.equal(await a.locator(".product-list-panel").isVisible(), false);
      const geometry = await a.locator(".product-form-panel").evaluate((e) => ({
        height: e.clientHeight,
        main: document.querySelector("#main").clientHeight,
        scroll: e.scrollHeight,
      }));
      assert.ok(
        geometry.height > geometry.main * 0.4,
        "full editor fills main",
      );
      const close = a.locator("[data-close-editor]");
      await close.scrollIntoViewIfNeeded();
      const pos = await close.boundingBox(),
        save = await a.locator("#form > .row button.primary").boundingBox();
      assert.ok(Math.abs(pos.y - save.y) < 2, "save and close share row");
      await close.click();
      await a.waitForFunction(
        () => document.querySelector(".product-form-panel").hidden,
      );
      await a.locator("#editorToggle").click();
      assert.equal(
        await a.locator("#pname").inputValue(),
        "Незбережена чернетка",
      );
      await a.evaluate(() => closeProductEditor());
      await a.waitForTimeout(250);
      await a.evaluate(() => change("cash"));
      await a.locator("#cartTab").click();
      const style = await a.locator("#guest").evaluate((e) => {
        e.focus();
        const s = getComputedStyle(e);
        return {
          outline: s.outlineStyle,
          shadow: s.boxShadow,
          border: s.borderWidth,
        };
      });
      assert.equal(style.outline, "none");
      assert.equal(style.border, "1px");
      for (const width of [390, 820, 1280]) {
        await a.setViewportSize({ width, height: 844 });
        await a.evaluate(() => toggleDrawer(true));
        await a.waitForTimeout(350);
        assert.ok(
          await a.evaluate(
            () =>
              Math.abs(
                document.querySelector("#appDrawer").getBoundingClientRect()
                  .bottom - innerHeight,
              ) < 1,
          ),
        );
        await a.evaluate(() => toggleDrawer(false));
        await a.waitForTimeout(350);
      }
      await p.screenshot({ path: ".wrangler/guest-code-" + name + ".png" });
      await p.locator("[data-new-order]").click();
      await p.locator("[data-confirm-order]").click();
      await p.locator("#guestCart").click();
      assert.equal(await p.locator("#guestCodeSubmit").isDisabled(), true);
      assert.equal(await p.locator("#guestCount").innerText(), "0");
      assert.deepEqual(errors, []);
      console.log(
        "PASS " +
          name +
          ": public menu choice/code, cashier import, full editor/draft/close row, single name focus, full-height drawer",
      );
    } finally {
      await b.close();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
