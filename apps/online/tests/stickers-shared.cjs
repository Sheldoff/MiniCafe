const { chromium, webkit } = require("../../../work/tests/ui/helpers.cjs");
const assert = require("node:assert/strict");
const url = process.env.CAFE_CLOUD_TEST_URL || "http://127.0.0.1:8791";
assert.match(url, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
const headers = (n) => ({
  Cookie: "__Host-minicafe_session=" + n.repeat(64),
  Origin: url,
  "X-CSRF-Token": "2".repeat(64),
  "Content-Type": "application/json",
});
async function api(n, path, body) {
  return fetch(url + "/api/" + path, {
    headers: headers(n),
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
}
(async () => {
  const loc = "loc-" + "df".repeat(16);
  assert.equal(
    (
      await api("1", "location/save", {
        id: loc,
        name: "Друга каса",
        kind: "cash",
        color: "#2857A3",
        targets: ["bar", "delivery"],
      })
    ).status,
    200,
  );
  for (const n of ["4", "5"]) {
    assert.equal((await api(n, "stickers")).status, 403);
    assert.equal((await api(n, "stickers", {})).status, 403);
  }
  const a = await chromium.launch(),
    b = await webkit.launch();
  try {
    const left = await a.newPage({
      extraHTTPHeaders: { Cookie: headers("1").Cookie },
    });
    const right = await b.newPage({
      extraHTTPHeaders: { Cookie: headers("3").Cookie },
    });
    for (const [page, id] of [
      [left, "cash"],
      [right, loc],
    ]) {
      page.setDefaultTimeout(10000);
      await page.goto(url + "/admin#cash@" + id);
      await page.waitForFunction(() => hasServerState);
      await page.evaluate((id) => change("cash", id), id);
      await page.click("#stickerToggle");
      assert.equal(await page.evaluate(() => activeLocation || "cash"), id);
    }
    const cancelled = "Скасоване " + Date.now();
    await left.click(".blank-note");
    await left.click(".tile");
    await left.fill("#guest", cancelled);
    await left.click("#send");
    const note = right.getByText(cancelled, { exact: true });
    await note.waitFor();
    const remove = right.getByRole("button", {
      name: "Видалити стікер «" + cancelled + "»",
      exact: true,
    });
    const saved = (await (await api("3", "stickers")).json()).rows.find(
      (row) => row.guest === cancelled,
    );
    assert.equal(
      (
        await api("3", "stickers", {
          action: "delete",
          draft: saved.draft,
          version: saved.version + 1,
        })
      ).status,
      409,
    );
    right.once("dialog", (d) => d.dismiss());
    await remove.click();
    assert(await note.isVisible());
    right.once("dialog", (d) => d.accept());
    await remove.click();
    await note.waitFor({ state: "detached" });
    await left
      .getByText(cancelled, { exact: true })
      .waitFor({ state: "detached" });
    assert(await right.locator("#stickerBoard").isVisible());
    assert.equal(
      (
        await api("1", "order", {
          request: saved.draft,
          stickerVersion: saved.version,
          guest: cancelled,
          items: [{ id: saved.cart[0].id, qty: 1 }],
          cash_given: saved.cart[0].price,
          card_amount: 0,
          gift: false,
        })
      ).status,
      409,
    );
    console.log(
      "Delete confirmation, cancel, stale version, sync and checkout rejection OK",
    );
    const name = "Стікер " + Date.now();
    await left.click(".blank-note");
    await left.click(".tile");
    await left.fill("#guest", name);
    await left.click("#send");
    await right.getByText(name, { exact: true }).click();
    await left.getByText(name, { exact: true }).click();
    const id = await right.evaluate(() => draft);
    assert.equal(await left.evaluate(() => draft), id);
    const [r1, r2] = await Promise.all(
      [left, right].map((page) =>
        Promise.all([
          page.waitForResponse((r) => r.url().endsWith("/api/order")),
          page.click("#send"),
        ]).then(([r]) => r.status()),
      ),
    );
    assert.deepEqual([r1, r2].sort(), [200, 409]);
    const { rows } = await (await api("3", "stickers")).json();
    assert(!rows.some((r) => r.draft === id));
    const orders = (await (await api("1", "backup")).json()).orders.filter(
      (o) => o.request === id,
    );
    assert.equal(orders.length, 1);
    assert.equal(orders[0].cash_location || "cash", r1 === 200 ? "cash" : loc);
    assert.equal(
      (await api("3", "stickers", { draft: id, guest: name, cart: [] })).status,
      409,
    );
    console.log(
      "Shared board: two browsers, two accounts, two registers, live sync, one checkout, no stale write, role checks OK",
    );
  } finally {
    await a.close();
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
