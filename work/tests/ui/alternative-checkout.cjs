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
      const amount = (cents) =>
        page.locator(`[data-checkout-amount="${cents}"]`);
      await amount(1000).waitFor();
      assert.deepEqual(
        await page.locator("[data-checkout-amount]").allTextContents(),
        ["10", "5", "50", "100", "500"],
      );
      const orderBodies = [];
      await page.route("**/api/order", async (route) => {
        orderBodies.push(route.request().postDataJSON());
        await route.fulfill({ json: { id: 1 } });
      });
      const addItem = () => page.locator('[data-product="1"]').click();
      await addItem();
      await page.locator("#guest").fill("Перевірка каси");
      await amount(500).click();
      await page.getByRole("button", { name: "Готівка", exact: true }).click();
      assert.match(await page.locator("#change").textContent(), /Не вистачає/);
      assert.equal(orderBodies.length, 0);
      await amount(50000).click();
      await amount(1000).click({ delay: 500 });
      await amount(500).click({ delay: 500 });
      assert.equal(await page.locator("#received").inputValue(), "490.00");
      await page.getByRole("button", { name: "Готівка", exact: true }).click();
      await page.waitForFunction(() => !busy && !cart.length);
      assert.equal(orderBodies[0].cash_given, 49000);
      assert.equal(orderBodies[0].card_amount, 0);
      await addItem();
      await page.locator("#guest").fill("Карткова оплата");
      await amount(10000).click();
      const total = await page.evaluate(() => orderTotal());
      await page.getByRole("button", { name: "Карта", exact: true }).click();
      await page.waitForFunction(() => !busy && !cart.length);
      assert.equal(orderBodies[1].cash_given, 0);
      assert.equal(orderBodies[1].card_amount, total);
      await page.evaluate(() => change("appearance"));
      const toggle = page.getByRole("button", { name: "Альтернативна каса" });
      assert.equal(await toggle.getAttribute("aria-pressed"), "true");
      await toggle.click();
      await page.reload();
      await page.evaluate(() => change("cash"));
      await page.locator("#received").waitFor();
      assert.equal(await amount(1000).count(), 0);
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
