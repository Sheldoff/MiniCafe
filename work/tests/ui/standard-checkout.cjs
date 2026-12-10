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
      await page.addInitScript(() =>
        localStorage.setItem("minicafe-checkout", "alternative"),
      );
      await page.goto(base + "/?key=" + key + "#cash");
      await page.locator("#received").waitFor();
      assert.equal(await page.locator(".checkout-keypad").count(), 0);
      await page.evaluate(() => change("appearance"));
      assert.equal(await page.locator("[name=checkout-mode]").count(), 0);
      await page.getByRole("button", { name: "Нова знижка" }).click();
      const form = page.locator("#categoryDiscountForm");
      await form.locator("select").selectOption({ index: 1 });
      await form.locator("[name=percent]").fill("40");
      await form.getByRole("button", { name: "Зберегти", exact: true }).click();
      await page.locator("#categoryDiscountList li").waitFor();
      await page.evaluate(() => change("cash"));
      await page.locator("#received").click();
      assert.deepEqual(
        await page.locator("#cashSuggestions button").allTextContents(),
        ["20", "50", "100", "200", "500", "1000"],
      );
      const field = page.locator("#received");
      const selected = page.locator('#cashSuggestions [aria-selected="true"]');
      assert.equal(await selected.innerText(), "20");
      for (const [key, label] of [
        ["ArrowRight", "50"],
        ["ArrowDown", "100"],
        ["ArrowLeft", "50"],
        ["ArrowUp", "20"],
        ["ArrowLeft", "1000"],
      ]) {
        await field.press(key);
        assert.equal(await selected.innerText(), label);
      }
      await field.press("Enter");
      assert.equal(await field.inputValue(), "1000.00");
      assert.equal(await field.getAttribute("aria-expanded"), "false");
      await field.click();
      await page.locator("#cashSuggestions button").last().click();
      assert.equal(await page.locator("#received").inputValue(), "1000.00");
    } finally {
      await browser.close();
    }
  }
  console.log(
    "PASS standard checkout: ignores the former preference, category discount, cash suggestions",
  );
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
