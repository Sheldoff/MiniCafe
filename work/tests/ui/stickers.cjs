const assert = require("node:assert/strict");
const { chromium, webkit, base, key } = require("./helpers.cjs");
const online = process.env.CAFE_WORKSPACE_ONLINE === "1";
const url = online
  ? process.env.CAFE_CLOUD_TEST_URL || "http://127.0.0.1:8791"
  : base;
assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
(async () => {
  for (const engine of [chromium, webkit]) {
    const b = await engine.launch();
    try {
      for (const width of [1280, 390]) {
        const p = await b.newPage({ viewport: { width, height: 820 } });
        const errors = [];
        p.on("pageerror", (e) => {
          errors.push(e.message);
          console.log(e.message);
        });
        if (online)
          await p.setExtraHTTPHeaders({
            Cookie: "__Host-minicafe_session=" + "1".repeat(64),
          });
        p.setDefaultTimeout(5000);
        await p.goto(url + (online ? "/admin" : "/?key=" + key) + "#cash@cash");
        await p.waitForSelector("#stickerToggle");
        await p.waitForSelector("#pendingCheckoutBadge");
        assert(await p.evaluate(() => {
          const note = document.querySelector("#stickerToggle").getBoundingClientRect();
          const clock = document.querySelector("#pendingCheckoutBadge").getBoundingClientRect();
          return note.right <= clock.left && note.bottom > clock.top && clock.bottom > note.top;
        }), "Sticker and clock share the cashier header");
        const startCount = await p.evaluate(
          async () => (await requestStickers()).rows.length,
        );
        assert(
          await p.evaluate(
            () =>
              getComputedStyle(document.querySelector("header h1")).color ===
              getComputedStyle(document.querySelector("#stickerToggle svg"))
                .stroke,
          ),
        );
        const before = p.url(),
          click = (s) => p.locator(s).first().click();
        const cart = async () => {
          if (width < 1000) await click("#cartTab");
        };
        const sizes = () =>
          p
            .locator(".checkout-send-row button")
            .evaluateAll((bs) =>
              bs.map((b) => [b.offsetWidth, b.offsetHeight]),
            );
        await cart();
        const normal = await sizes();
        await p.evaluate(() => {
          add(data.products.find((x) => x.active).id);
          cart[0].note = "Без цукру";
        });
        await p.fill("#guest", "Поточне");
        await click("#stickerToggle");
        await click(".blank-note");
        await cart();
        assert.equal(await p.inputValue("#guest"), "Поточне");
        assert.equal(await p.evaluate(() => cart[0].note), "Без цукру");
        await p.fill("#guest", "Змінено");
        await click("#dispatchCheckout");
        assert.equal(await p.inputValue("#guest"), "Поточне");
        assert.equal(await p.evaluate(() => mobileCart), width < 1000);
        await click("#stickerToggle");
        await click(".blank-note");
        await click(".tile");
        await click(".tile");
        await cart();
        assert.equal(await p.textContent("#send"), "На дошку");
        assert.deepEqual(await sizes(), normal);
        await p.fill("#guest", "Олена");
        await p.evaluate(() => {
          for (const item of data.products.filter((x) => x.active))
            add(item.id);
          for (let i = 0; i < 6; i++) {
            cart[cart.length - 1].note = "Порція " + i;
            add(cart[cart.length - 1].id);
          }
        });
        const snap = async (name) => {
          if (process.env.STICKER_PREVIEW)
            await p.screenshot({ path: "../" + name + width + ".png" });
        };
        await p.evaluate(() =>
          Promise.all(
            document
              .querySelector(".cart-panel")
              .getAnimations()
              .map((a) => a.finished.catch(() => {})),
          ),
        );
        await snap("edit");
        assert(
          await p
            .locator("#cart")
            .evaluate(
              (el) =>
                el.scrollHeight > el.clientHeight &&
                el.scrollWidth <= el.clientWidth,
            ),
        );
        await click("#send");
        await p.waitForSelector(".note-guest");
        await snap("board");
        await p.evaluate(() => setCafeTheme("dark", false));
        await snap("dark");
        assert.equal(
          await p.locator(".note-guest").first().textContent(),
          "Олена",
        );
        const total = await p.textContent(".note-total b");
        assert.equal(
          await p
            .locator(".note-items")
            .first()
            .evaluate((el) => el.scrollWidth <= el.clientWidth),
          true,
        );
        await click(".blank-note");
        await cart();
        const previousTab = await p.evaluate(
          () => stickerParents.get(draft).mobileCart,
        );
        await click("#dispatchCheckout");
        assert.equal(await p.evaluate(() => mobileCart), previousTab);
        assert.equal(await p.locator("#stickerBoard").count(), 0);
        await cart();
        assert.equal(await p.inputValue("#guest"), "");
        assert.equal(await p.evaluate(() => cart.length), 0);
        await click("#stickerToggle");
        await p.getByText("Олена", {exact:true}).first().click();
        await p.waitForSelector("#guest");
        assert.equal(await p.inputValue("#guest"), "Олена");
        assert.equal(await p.textContent("#sum"), total);
        assert.equal(await p.textContent("#send"), "Закінчити замовлення");
        assert.equal(p.url(), before);
        await p.reload();
        await click("#stickerToggle");
        await p.waitForFunction(
          (n) => document.querySelectorAll(".note-guest").length === n,
          startCount + 1,
        );
        await click(".blank-note");
        await click(".tile");
        await cart();
        await click("#send");
        await p.getByText("Без імені", { exact: true }).click();
        await p.fill("#guest", "Тест");
        await click("#send");
        await p.waitForFunction(() => !busy && !cart.length);
        await click("#stickerToggle");
        await p.waitForFunction(
          (n) => document.querySelectorAll(".note-guest").length === n,
          startCount + 1,
        );
        assert.deepEqual(errors, []);
        console.log(engine.name(), width, "OK");
        await p.close();
      }
    } finally {
      await b.close();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
