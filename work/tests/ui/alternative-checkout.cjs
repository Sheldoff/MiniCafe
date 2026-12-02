const assert = require("node:assert/strict");
const { chromium, webkit, base, key, chromeOptions } = require("./helpers.cjs");

(async () => {
  for (const [engine, options] of [
    [chromium, chromeOptions],
    [webkit, {}],
  ]) {
    const browser = await engine.launch({ headless: true, ...options });
    try {
      const page = await browser.newPage({
        viewport: { width: 1024, height: 900 },
      });
      await page.goto(base + "/?key=" + key + "#cash");
      await page.locator("#received").waitFor();
      assert.equal(await page.locator(".checkout-keypad").count(), 0);
      await page.evaluate(() => change("appearance"));
      assert(
        await page.getByRole("radio", { name: "Каса з введенням" }).isChecked(),
      );
      await page.getByRole("radio", { name: "Спрощена каса" }).check();
      await page.evaluate(() => change("cash"));
      const amount = (cents) =>
        page.locator(`[data-checkout-amount="${cents}"]`);
      await amount(20000).waitFor();
      assert.deepEqual(
        await page.locator("[data-checkout-amount]").allTextContents(),
        ["500", "200", "100", "50"],
      );
      const orderBodies = [];
      await page.route("**/api/order", async (route) => {
        orderBodies.push(route.request().postDataJSON());
        await route.fulfill({
          json: { id: 1, payment_pending: !!orderBodies.at(-1).defer_payment },
        });
      });
      const keypress = (value) =>
        page.locator(`[data-checkout-key="${value}"]`).click();
      assert.deepEqual(
        await page.locator(".checkout-keypad button").allTextContents(),
        [
          "7",
          "8",
          "9",
          "500",
          "4",
          "5",
          "6",
          "200",
          "1",
          "2",
          "3",
          "100",
          "0",
          "+",
          "",
          "50",
        ],
      );
      await keypress("1");
      await keypress("2");
      await keypress("+");
      assert.match(await page.locator("#paidSum").textContent(), /\+/);
      assert.equal(
        await page.locator('[data-checkout-key="+"]').textContent(),
        "=",
      );
      await keypress("3");
      assert.match(await page.locator("#paidSum").textContent(), /12.*\+.*3/);
      await keypress("+");
      assert.equal(
        await page.locator('[data-checkout-key="+"]').textContent(),
        "+",
      );
      assert.equal(await page.locator("#received").inputValue(), "15.00");
      await amount(20000).click();
      assert.equal(await page.locator("#received").inputValue(), "215.00");
      await amount(20000).click({ delay: 500 });
      assert.equal(await page.locator("#received").inputValue(), "15.00");
      await keypress("erase");
      assert.equal(await page.locator("#received").inputValue(), "1.00");
      await page.locator('[data-checkout-key="erase"]').click({ delay: 550 });
      assert.equal(await page.locator("#received").inputValue(), "0.00");
      const addItem = () => page.locator('[data-product="1"]').click();
      await addItem();
      await page.locator("#guest").fill("Перевірка каси");
      assert.match(await page.locator("#change").textContent(), /Не вистачає/);
      assert(
        await page
          .locator("#change")
          .evaluate((element) => element.classList.contains("payment-error")),
      );
      await keypress("5");
      await page.getByRole("button", { name: "Готівка", exact: true }).click();
      assert.match(await page.locator("#change").textContent(), /Не вистачає/);
      assert.equal(orderBodies.length, 0);
      await amount(50000).click();
      await amount(5000).click({ delay: 500 });
      assert.equal(await page.locator("#received").inputValue(), "455.00");
      await page.getByRole("button", { name: "Готівка", exact: true }).click();
      await page.waitForFunction(() => !busy && !cart.length);
      assert.equal(orderBodies[0].cash_given, 45500);
      assert.equal(orderBodies[0].card_amount, 0);
      assert.equal(orderBodies[0].number_guest, false);
      const product = page.locator('[data-product="1"]');
      assert.equal(
        await page.evaluate(() => discountedCheckoutPrice(3500)),
        2000,
      );
      const regularPrice = await page.evaluate(
        () => data.products.find((item) => item.id === 1).price,
      );
      await product.click({ delay: 400 });
      assert.equal(
        await page.evaluate(() => orderTotal()),
        Math.ceil(regularPrice / 1000) * 500,
      );
      assert.equal(
        await page.locator(".custom-price-label").textContent(),
        await page.evaluate(
          (price) => "Знижка " + money(price - orderTotal()),
          regularPrice,
        ),
      );
      await page.locator("#guest").fill("Карткова оплата");
      await amount(10000).click();
      const total = await page.evaluate(() => orderTotal());
      await page.getByRole("button", { name: "Карта", exact: true }).click();
      await page.waitForFunction(() => !busy && !cart.length);
      assert.equal(orderBodies[1].cash_given, 0);
      assert.equal(orderBodies[1].card_amount, total);
      assert.equal(orderBodies[1].items[0].unit_price, total);

      const cashBox = await page.locator(".checkout-methods").boundingBox();
      const billsBox = await amount(5000).boundingBox();
      assert(cashBox.y - billsBox.y - billsBox.height >= 12);
      const paidBox = await page
        .locator(".checkout-summary .paid-line")
        .boundingBox();
      const changeBox = await page.locator("#change").boundingBox();
      assert(Math.abs(paidBox.width - changeBox.width) < 1);
      assert(Math.abs(paidBox.height - changeBox.height) < 1);
      await page.evaluate(() => change("appearance"));
      assert(
        await page.getByRole("radio", { name: "Спрощена каса" }).isChecked(),
      );
      await page.getByRole("radio", { name: "Каса з введенням" }).check();
      const slow = page.getByRole("checkbox", { name: "Повільний режим" });
      assert.equal(await slow.count(), 0);
      const discount = page.getByRole("spinbutton", {
        name: "Загальна знижка, %",
      });
      assert.equal(await discount.inputValue(), "50");
      await discount.fill("25");
      await page.getByRole("button", { name: "Зберегти загальну" }).click();
      const category = await page.evaluate(
        () => data.products.find((item) => item.id === 1).category,
      );
      await page.getByRole("button", { name: "Нова знижка" }).click();
      await page.locator("#checkoutDiscountCategory").selectOption(category);
      await page.locator("#checkoutCategoryPercent").fill("60");
      await page
        .getByRole("button", { name: "Зберегти для категорії" })
        .click();
      await page.getByRole("button", { name: "Редагувати" }).click();
      assert.equal(
        await page.locator("#checkoutCategoryPercent").inputValue(),
        "60",
      );
      await page.locator("#checkoutCategoryPercent").fill("40");
      await page
        .getByRole("button", { name: "Зберегти для категорії" })
        .click();
      await page.reload();
      await page.evaluate(() => change("cash"));
      await page.locator("#received").waitFor();
      assert.equal(await amount(20000).count(), 0);
      await addItem();
      await product.click({ delay: 400 });
      assert.equal(await page.evaluate(() => cart[0].qty), 1);
      assert.equal(
        await page.evaluate(() => orderTotal()),
        regularPrice + Math.ceil((regularPrice * 0.6) / 500) * 500,
      );
      await page.evaluate(() => {
        const cashier = (data.locations || []).find(
          (item) => item.id === "cash",
        );
        if (cashier) cashier.guest_name_required = true;
        else
          data.locations = [
            ...(data.locations || []),
            { id: "cash", kind: "cash", guest_name_required: true },
          ];
      });
      await page.locator("#dispatchCheckout").click();
      const warning = page.locator("#dispatchCheckout .checkout-guest-warning");
      await warning.waitFor();
      assert.equal(await warning.textContent(), "Вкажіть ім’я гостя");
      assert.equal(orderBodies.length, 2);
      await warning.waitFor({ state: "detached" });
      await page.locator("#guest").fill("Повільний чек");
      await page.locator("#numberGuest").click();
      await page.locator("#dispatchCheckout").click();
      await page.waitForFunction(() => !busy && !!dispatchedCheckout);
      assert.equal(orderBodies[2].defer_payment, true);
      assert.equal(orderBodies[2].number_guest, true);
      assert.equal(
        await page.locator("#send").textContent(),
        "Закінчити замовлення",
      );
      await page.locator("#received").click();
      assert.deepEqual(
        await page.locator("#cashSuggestions button").allTextContents(),
        ["20", "50", "100", "200", "500", "1000"],
      );
      await page.locator("#received").pressSequentially("8");
      await page.locator("#cashSuggestions").waitFor({ state: "hidden" });
      await page.locator("#received").blur();
      await page.locator("#received").click();
      await page.locator("#cashSuggestions button").last().click();
      assert.equal(await page.locator("#received").inputValue(), "1000.00");
      await page.locator("#send").click();
      await page.waitForFunction(() => !busy && !cart.length);
      assert.equal(orderBodies[3].settle_payment, true);
      assert.equal(orderBodies[3].request, orderBodies[2].request);
      assert.equal(await page.locator("#paidCheckoutNotice").count(), 0);
      assert.equal(
        await page.locator("#send").textContent(),
        "Закінчити замовлення",
      );
      assert.equal(orderBodies.length, 4);
      assert.equal(await page.evaluate(() => cart.length), 0);
      assert.equal(
        await page.locator("#numberGuest").getAttribute("aria-pressed"),
        "false",
      );

      await page.evaluate(() => change("appearance"));
      await page.getByRole("button", { name: "Видалити" }).click();
      await page.evaluate(() => change("cash"));
      await page.setViewportSize({ width: 390, height: 844 });
      await product.click({ delay: 400 });
      await page.locator("#cartTab").click();
      assert.equal(
        await page.evaluate(() => orderTotal()),
        Math.ceil((regularPrice * 0.75) / 500) * 500,
      );
      await page.locator("#guest").fill("Мобільний чек");
      await page.locator("#dispatchCheckout").click();
      await page.waitForFunction(() => !busy && !!dispatchedCheckout);
      assert.equal(orderBodies[4].defer_payment, true);
      assert.equal(orderBodies[4].number_guest, false);
      await page.locator("#send").click();
      await page.waitForFunction(() => !busy && !cart.length);
      assert.equal(orderBodies[5].settle_payment, true);
      assert.equal(await page.evaluate(() => mobileCart), false);
      assert.equal(await page.evaluate(() => cart.length), 0);
    } finally {
      await browser.close();
    }
  }
  console.log(
    "PASS alternative checkout: default, long press, cash/card, classic preference",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
