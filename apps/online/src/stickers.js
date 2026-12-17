import { fail } from "./domain.js";

export async function stickers(db) {
  const { results } = await db
    .prepare(
      "SELECT version,data FROM cashier_stickers ORDER BY updated DESC,request",
    )
    .all();
  return results.map((row) => ({
    ...JSON.parse(row.data),
    version: row.version,
  }));
}

export async function saveSticker(db, input) {
  const { draft, guest, cart, version = 0 } = input;
  if (input.action === "delete") {
    if (
      typeof draft !== "string" ||
      !/^[A-Za-z0-9_-]{1,100}$/.test(draft) ||
      !Number.isSafeInteger(version) ||
      version < 1
    )
      fail("Некоректний стікер");
    const result = await db
      .prepare("DELETE FROM cashier_stickers WHERE request=? AND version=?")
      .bind(draft, version)
      .run();
    return result.meta.changes === 1 ? { deleted: true } : null;
  }
  if (
    typeof draft !== "string" ||
    !/^[A-Za-z0-9_-]{1,100}$/.test(draft) ||
    !Number.isSafeInteger(version) ||
    version < 0 ||
    typeof guest !== "string" ||
    guest.length > 100 ||
    !Array.isArray(cart) ||
    cart.length > 200 ||
    !(guest.trim() || cart.length)
  )
    fail("Перевірте ім’я та позиції стікера");
  const money = (value) =>
    Number.isInteger(value) && value >= 0 && value <= 100000000;
  const items = cart.map((p) => {
    if (
      !p ||
      !Number.isSafeInteger(p.id) ||
      p.id <= 0 ||
      !Number.isInteger(p.qty) ||
      p.qty < 1 ||
      p.qty > 99 ||
      !money(p.price) ||
      typeof p.name !== "string" ||
      p.name.length > 200 ||
      typeof p.note !== "string" ||
      p.note.length > 300 ||
      (p.discounted && !money(p.discountOriginalPrice))
    )
      fail("Перевірте позиції стікера");
    return {
      id: p.id,
      name: p.name,
      qty: p.qty,
      price: p.price,
      note: p.note,
      customPrice: !!p.customPrice,
      discounted: !!p.discounted,
      ...(p.discounted
        ? { discountOriginalPrice: p.discountOriginalPrice }
        : {}),
    };
  });
  const data = JSON.stringify({
    draft,
    guest,
    cart: items,
    gift: !!input.gift,
    mixedAuto: input.mixedAuto !== false,
    payMode: ["card", "mixed"].includes(input.payMode) ? input.payMode : "cash",
    cash: String(input.cash ?? "").slice(0, 24),
    card: String(input.card ?? "").slice(0, 24),
  });
  const now = Date.now();
  const result = version
    ? await db
        .prepare(
          "UPDATE cashier_stickers SET data=?,updated=?,version=version+1 WHERE request=? AND version=?",
        )
        .bind(data, now, draft, version)
        .run()
    : await db
        .prepare(
          "INSERT OR IGNORE INTO cashier_stickers(request,version,updated,data) SELECT ?,1,?,? WHERE NOT EXISTS(SELECT 1 FROM orders WHERE request=?)",
        )
        .bind(draft, now, data, draft)
        .run();
  return result.meta.changes === 1 ? { version: version + 1 } : null;
}
