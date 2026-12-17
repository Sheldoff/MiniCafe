import { stickers, saveSticker } from "./stickers.js";
export { LiveOrders } from "./live-orders.js";
import { locationById, inLocation } from "./locations.js";
import { paymentRoutes, syncMono } from "./mono-payments.js";
import {
  mutate,
  report,
  selected,
  undoAvailable,
  fail,
  tracksVisitors,
} from "./domain.js";
import {
  load,
  commit,
  mutationQuery,
  prepareImages,
  loadVisitorDirectory,
} from "./storage.js";
import { restoreData } from "./restore.js";
import { normalizePhone } from "./phone.js";
import { menuTransfer } from "./menu-transfer.js";
import { accessRequests } from "./access-requests.js";
import { appLogin } from "./app-login.js";
import { botLogin } from "./bot-login.js";
import { quickLogin } from "./quick-login.js";
import { guestOrders, codeForOrder } from "./guest-orders.js";
import {
  authRoutes,
  identity,
  cookie,
  hash,
  validOrigin,
  csrfAllowed,
  canRead,
  canWrite,
  filterState,
  secureJson,
  admins,
  rateLimit,
} from "./auth.js";

const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};
const json = (data, status = 200, extra = {}) =>
  Response.json(data, { status, headers: { ...headers, ...extra } });
const quote = (revision, user) => `"cloud-${revision}-${user.role}-${user.id}"`;
// Cloudflare can weaken ETags when compressing responses. GET uses weak comparison.
const matchesETag = (request, etag) =>
  (request.headers.get("If-None-Match") || "").split(",").some((value) => {
    const tag = value.trim().replace(/^W\//, "");
    return tag === "*" || tag === etag.replace(/^W\//, "");
  });
async function presenceNetwork(request) {
  const address = request.headers.get("CF-Connecting-IP") || "local";
  if (!address.includes(":")) return hash(address);
  const [head, tail = ""] = address.split("::");
  const left = head.split(":").filter(Boolean);
  const right = tail.split(":").filter(Boolean);
  const expanded = [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return hash(expanded.slice(0, 4).map((part) => parseInt(part, 16)).join(":"));
}
const writes = new Set([
  "stickers",
  "product",
  "delete-product",
  "cash-stock/update",
  "availability",
  "order",
  "card-payment/hide",
  "transaction/hide",
  "transaction/clear",
  "settings/update",
  "location/save",
  "location/delete",
  "expenses/delete",
  "issue",
  "issue-unit",
  "issue-item",
  "undo-issue",
  "status",
  "session/start",
  "session/rename",
  "session/end",
  "session/delete",
  "visitor/create",
  "visitor/rename",
  "visitor/delete",
  "expenses",
  "expenses/update",
  "calculate-menu",
  "stats/clear",
  "restore",
]);

function notifyLiveOrders(env, ctx) {
  if (!env.LIVE_ORDERS) return;
  ctx.waitUntil(
    Promise.resolve()
      .then(() => env.LIVE_ORDERS.getByName("staff").fetch("https://live-orders/notify", { method: "POST" }))
      .catch(() => console.warn("Live order notification unavailable")),
  );
}

async function handle(request, env, ctx) {
  const url = new URL(request.url),
    path = url.pathname.slice(5);
  const authentication = await authRoutes(request, env);
  if (authentication) return authentication;
  const codeLogin = await botLogin(request, env);
  if (codeLogin) return codeLogin;
  const quick = await quickLogin(request, env);
  if (quick) return quick;
  const mobileLogin = await appLogin(request, env);
  if (mobileLogin) return mobileLogin;
  const application = await accessRequests(request, env, ctx);
  if (application) return application;
  const transfer = await menuTransfer(request, env);
  if (transfer) return transfer;
  const payment = await paymentRoutes(request, env);
  if (payment) return payment;
  const guest = await guestOrders(request, env, () => notifyLiveOrders(env, ctx));
  if (guest) return guest;
  if (url.pathname.startsWith("/private/"))
    return new Response("Not found", { status: 404, headers });
  if (url.pathname === "/admin" || url.pathname === "/admin/") {
    if (request.method !== "GET")
      return json({ error: "Метод не підтримується" }, 405);
    const user = await identity(request, env);
    if (!user)
      return new Response(null, {
        status: 302,
        headers: { ...headers, Location: "/auth/login" },
      });
    const asset = await env.ASSETS.fetch(
      new Request(new URL("/private/admin.html", url)),
    );
    if (!asset.ok) return json({ error: "Інтерфейс недоступний" }, 503);
    const meta = await env.DB.prepare("SELECT data FROM metadata WHERE id=1").first();
    const locations = JSON.parse(meta?.data || "{}").locations || [];
    const headerLocation = user.location || (["bar", "delivery"].includes(user.role) ? user.role : "cash");
    const configuredColor = locations.find((location) => location.id === headerLocation)?.color;
    const startupColor = /^#[a-f0-9]{6}$/i.test(configuredColor || "") ? configuredColor : "var(--default-accent)";
    const context = JSON.stringify({
      authenticated: true,
      csrf: user.csrf,
      role: user.role,
      location: user.location || "",
      name: user.name,
      username: user.username || "",
    }).replace(/</g, "\\u003c");
    return new Response(
      (await asset.text()).replace("__CLOUD_CONTEXT__", () => context).replace("__STARTUP_HEADER_COLOR__", startupColor),
      {
        headers: {
          ...headers,
          "Content-Type": "text/html;charset=utf-8",
          "X-Frame-Options": "DENY",
        },
      },
    );
  }
  if (url.pathname === "/")
    return env.ASSETS.fetch(new Request(new URL("/index.html", url), request));
  if (!url.pathname.startsWith("/api/")) {
    if (url.pathname.startsWith("/auth/") || url.pathname.startsWith("/admin/"))
      return json({ error: "Не знайдено" }, 404);
    return env.ASSETS.fetch(request);
  }
  if (path.startsWith("public/"))
    return json({ error: "Онлайн-замовлення ще не відкриті" }, 403);
  if (path === "ping" && request.method === "GET")
    return json({
      ok: true,
      app: "minicafe",
      mode: "cloud-telegram",
      api_version: 2,
    });
  const user = await identity(request, env);
  if (!user)
    return json({ error: "Потрібен вхід працівника через Telegram" }, 401);
  if (path === "live-staff" && request.method === "GET") {
    const endpoint = new URL("https://live-orders/presence");
    if (url.searchParams.has("grouped")) endpoint.searchParams.set("grouped", "1");
    const presence = await env.LIVE_ORDERS.getByName("staff").fetch(endpoint, {
      headers: url.searchParams.has("network") || endpoint.searchParams.has("grouped")
        ? { "X-Presence-Network": await presenceNetwork(request) } : {},
    });
    return json(await presence.json());
  }
  if (path === "live-orders" && request.method === "GET") {
    if (!canRead(user.role, "state") || !validOrigin(request))
      return json({ error: "Недостатньо прав" }, 403);
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return json({ error: "Потрібне з’єднання WebSocket" }, 426);
    const endpoint = new URL("https://live-orders/connect");
    const device = url.searchParams.get("device") || "";
    if (/^[a-f0-9-]{36}$/.test(device)) endpoint.searchParams.set("device", device);
    const agent = request.headers.get("User-Agent") || "";
    const kind = /ipad|tablet|android(?!.*mobile)/i.test(agent)
      ? "tablet"
      : /iphone|mobile|android/i.test(agent) ? "phone" : "desktop";
    return env.LIVE_ORDERS.getByName("staff").fetch(endpoint, {
      headers: {
        Upgrade: "websocket",
        "X-Device-Kind": kind,
        "X-Presence-Network": await presenceNetwork(request),
        "X-Session-Hash": await hash(cookie(request, "__Host-minicafe_session")),
      },
    });
  }
  if (request.method === "GET" && !canRead(user.role, path))
    return json({ error: "Недостатньо прав" }, 403);
  if (path === "staff") {
    if (user.role !== "admin")
      return json({ error: "Лише адміністратор" }, 403);
    if (request.method === "GET")
      return json({
        staff: (
          await env.DB.prepare(
            `SELECT s.telegram_id,s.role,s.enabled,s.updated AS updated,NULL AS phone,p.username,p.name,d.label,d.location,(SELECT phone FROM access_requests WHERE telegram_id=s.telegram_id) AS contact_phone FROM staff_access s LEFT JOIN telegram_profiles p ON p.telegram_id=s.telegram_id LEFT JOIN staff_details d ON d.identifier='id:'||s.telegram_id
             UNION ALL SELECT s.claimed_id AS telegram_id,s.role,s.enabled,s.updated,s.phone,p.username,p.name,d.label,d.location,s.phone AS contact_phone FROM staff_phone s LEFT JOIN telegram_profiles p ON p.telegram_id=s.claimed_id LEFT JOIN staff_details d ON d.identifier='phone:'||s.phone
             ORDER BY updated DESC`,
          ).all()
        ).results,
      });
    if (request.method !== "POST" || !csrfAllowed(request, user))
      return json({ error: "Немає доступу" }, 403);
    if (!(await rateLimit(env, request, "staff", 30, 60)))
      return json({ error: "Забагато змін" }, 429);
    if (Number(request.headers.get("Content-Length")) > 2048)
      return json({ error: "Запит завеликий" }, 413);
    const text = await request.text();
    if (text.length > 2048) return json({ error: "Запит завеликий" }, 413);
    let input;
    try {
      input = JSON.parse(text);
    } catch {
      return json({ error: "Некоректний JSON" }, 400);
    }
    const id = String(input.telegram_id || "");
    const phone =
      input.phone !== undefined ? normalizePhone(input.phone) : null;
    if (
      (input.phone !== undefined
        ? !phone || !!id
        : !/^\d{1,20}$/.test(id) || admins(env).has(id)) ||
      !["service", "cash", "bar", "delivery"].includes(input.role) ||
      typeof input.enabled !== "boolean"
    )
      return json({ error: "Некоректний доступ" }, 400);
    const identifier = phone ? "phone:" + phone : "id:" + id;
    if (input.action === "label") {
      if (typeof input.label !== "string" || input.label.trim().length > 80)
        return json({ error: "Назва до 80 символів" }, 400);
      await env.DB.prepare(
        "INSERT INTO staff_details(identifier,label) VALUES(?,?) ON CONFLICT(identifier) DO UPDATE SET label=excluded.label",
      )
        .bind(identifier, input.label.trim())
        .run();
      return json({ ok: true });
    }
    if (input.location !== undefined && typeof input.location !== "string")
      return json({ error: "Некоректна локація" }, 400);
    const scope = input.location || "";
    if (input.action === "delete") {
      if (phone)
        await env.DB.batch([
          env.DB.prepare("DELETE FROM staff_details WHERE identifier=?").bind(
            identifier,
          ),
          env.DB.prepare(
            "DELETE FROM auth_sessions WHERE token_hash IN (SELECT token_hash FROM session_phone WHERE phone=?)",
          ).bind(phone),
          env.DB.prepare("DELETE FROM staff_phone WHERE phone=?").bind(phone),
        ]);
      else
        await env.DB.batch([
          env.DB.prepare("DELETE FROM staff_details WHERE identifier=?").bind(
            identifier,
          ),
          env.DB.prepare("DELETE FROM auth_sessions WHERE telegram_id=?").bind(
            id,
          ),
          env.DB.prepare(
            "UPDATE staff_phone SET enabled=0 WHERE claimed_id=?",
          ).bind(id),
          env.DB.prepare("DELETE FROM staff_access WHERE telegram_id=?").bind(
            id,
          ),
        ]);
      return json({ ok: true });
    }
    if (scope) {
      const meta = await env.DB.prepare(
        "SELECT data FROM metadata WHERE id=1",
      ).first();
      const loc = locationById(JSON.parse(meta.data).locations || [], scope);
      if (!loc || loc.kind !== input.role)
        return json({ error: "Некоректна локація доступу" }, 400);
    }
    if (input.action !== undefined) return json({ error: "Невідома дія" }, 400);
    const detailStatement = env.DB.prepare(
      "INSERT INTO staff_details(identifier,location) VALUES(?,?) ON CONFLICT(identifier) DO UPDATE SET location=excluded.location",
    ).bind(identifier, scope);
    if (phone) {
      await env.DB.batch([
        detailStatement,
        env.DB.prepare(
          `INSERT INTO staff_phone(phone,role,enabled,updated) VALUES(?,?,?,?)
          ON CONFLICT(phone) DO UPDATE SET role=excluded.role,enabled=excluded.enabled,updated=excluded.updated`,
        ).bind(
          phone,
          input.role,
          input.enabled ? 1 : 0,
          new Date().toISOString(),
        ),
        env.DB.prepare(
          "DELETE FROM auth_sessions WHERE token_hash IN (SELECT token_hash FROM session_phone WHERE phone=?)",
        ).bind(phone),
      ]);
      return json({ ok: true });
    }
    await env.DB.batch([
      detailStatement,
      env.DB.prepare(
        `INSERT INTO staff_access VALUES(?,?,?,?) ON CONFLICT(telegram_id) DO UPDATE SET role=excluded.role,enabled=excluded.enabled,updated=excluded.updated`,
      ).bind(id, input.role, input.enabled ? 1 : 0, new Date().toISOString()),
      env.DB.prepare("DELETE FROM auth_sessions WHERE telegram_id=?").bind(id),
    ]);
    return json({ ok: true });
  }
  if (request.method === "GET") {
    if (path === "visitor/details") {
      const name = (url.searchParams.get("name") || "").trim();
      if (!name || name.length > 100) fail("Некоректне ім’я");
      const meta = await env.DB.prepare("SELECT data FROM metadata WHERE id=1").first();
      const stored = await loadVisitorDirectory(env.DB, JSON.parse(meta.data));
      const visitor = stored.find((row) => row.name === name);
      if (!visitor) return json({ error: "Відвідувача не знайдено" }, 404);
      const { results } = await env.DB.prepare(
        `SELECT data FROM orders
         WHERE coalesce(json_extract(data,'$.visitor_name'),json_extract(data,'$.guest')) IN (SELECT value FROM json_each(?))
         AND coalesce(json_extract(data,'$.payment_pending'),0)=0
         ORDER BY id DESC LIMIT 51`,
      ).bind(JSON.stringify([name, ...(visitor.history_names || [])])).all();
      return json({
        orders: results.slice(0,50).map(({data}) => {
          const order = JSON.parse(data);
          return {
            created: order.created,
            number: order.session_number,
            cash: order.cash_location || "cash",
            gift: !!order.gift,
            payment: order.payment || null,
            items: order.items.filter((item) => item.status !== "cancelled").map(({name, qty}) => ({name, qty})),
          };
        }),
        more: results.length > 50,
      });
    }

    if (path === "transactions") {
      const before = url.searchParams.has("before")
        ? Number(url.searchParams.get("before"))
        : Number.MAX_SAFE_INTEGER;
      if (!Number.isSafeInteger(before) || before < 1)
        fail("Некоректна сторінка");
      const rows = (
        await env.DB.prepare(
          "SELECT id,json_extract(data,'$.guest') AS guest,created,json_extract(data,'$.payment.card_amount') AS amount FROM orders WHERE id<? AND coalesce(json_extract(data,'$.transaction_history_hidden'),0)=0 AND coalesce(json_extract(data,'$.stats_cleared'),0)=0 AND json_extract(data,'$.payment.card_amount')>0 ORDER BY id DESC LIMIT 51",
        )
          .bind(before)
          .all()
      ).results;
      return json({
        payments: rows.slice(0, 50),
        next_before: rows.length > 50 ? rows[49].id : null,
      });
    }
    if (path === "stickers") return json({ rows: await stickers(env.DB) });
    if (path === "card-payments") {
      const wantedCash =
        url.searchParams.get("location_id") || user.location || "";
      if (user.location && wantedCash !== user.location)
        return json({ error: "Інша каса" }, 403);
      if (wantedCash && !/^(cash|loc-[a-f0-9]{32})$/.test(wantedCash))
        fail("Некоректна каса");
      const before = url.searchParams.has("before")
        ? Number(url.searchParams.get("before"))
        : Number.MAX_SAFE_INTEGER;
      if (!Number.isSafeInteger(before) || before < 1)
        fail("Некоректна сторінка");
      const rows = (
        await env.DB.prepare(
          "SELECT id,json_extract(data,'$.guest') AS guest,json_extract(data,'$.payment.card_amount') AS amount FROM orders WHERE id<? AND (?='' OR coalesce(json_extract(data,'$.cash_location'),'cash')=?) AND session_id=(SELECT json_extract(data,'$.active_session') FROM metadata WHERE id=1) AND session_id>0 AND coalesce(json_extract(data,'$.card_history_hidden'),0)=0 AND coalesce(json_extract(data,'$.stats_cleared'),0)=0 AND coalesce(json_extract(data,'$.gift'),0)=0 AND json_extract(data,'$.payment.card_amount')>0 ORDER BY id DESC LIMIT 51",
        )
          .bind(before, wantedCash, wantedCash)
          .all()
      ).results;
      return json({
        payments: rows.slice(0, 50),
        next_before: rows.length > 50 ? rows[49].id : null,
      });
    }
    if (path === "state") {
      const meta = await env.DB.prepare(
        "SELECT revision FROM metadata WHERE id=1",
      ).first();
      if (matchesETag(request, quote(meta.revision, user)))
        return new Response(null, {
          status: 304,
          headers: { ...headers, ETag: quote(meta.revision, user) },
        });
      const d = await load(env.DB);
      const closed = new Set(d.sessions.filter((session) => session.ended).map((session) => session.id));
      d.orders = d.orders.filter((order) =>
        order.id > (d.service_closed_through || 0) &&
        !closed.has(order.session_id || order.number_session_id),
      );
      return json(
        filterState(
          {
            locations: d.locations || [],
            online_payment_enabled: d.online_payment_enabled !== false,
            visitors: ["admin", "cash", "service"].includes(user.role)
              ? (await loadVisitorDirectory(env.DB, d))
                  .filter(
                    (row) =>
                      !user.location ||
                      row.cash_locations?.includes(user.location),
                  )
                  .map((row) => ({
                    name: row.name,
                    ...(user.role === "admin" ? { spent: row.spent } : {}),
                    ...(row.aliases?.length ? { aliases: row.aliases } : {}),
                  }))
              : [],
            next_guest_number: d.next_guest_number || 1,
            next_guest_numbers: d.next_guest_numbers || {},
            versions: d.versions,
            products: d.products,
            orders: d.orders
              .sort((a, b) => b.id - a.id)
              .map((o) => ({ ...o, events: o.events.slice(-8).reverse() })),
            sessions: d.sessions,
            active_session: d.active_session,
            require_session_start: false,
            expenses_version: d.expenses_version,
            additional_expenses: d.calculator_expenses.filter(
              (e) => e.kind === "additional",
            ),
            can_undo_issue: {
              bar: undoAvailable(d, "bar"),
              instant: undoAvailable(d, "instant"),
              ...Object.fromEntries(
                (d.locations || [])
                  .filter((l) => l.kind !== "cash")
                  .map((l) => {
                    const key =
                      (l.kind === "bar" ? "bar" : "instant") + "@" + l.id;
                    return [key, undoAvailable(d, key)];
                  }),
              ),
            },
          },
          user,
        ),
        200,
        { ETag: quote(d.revision, user) },
      );
    }
    if (path.startsWith("image/")) {
      const id = Number(path.slice(6));
      if (!Number.isSafeInteger(id))
        return json({ error: "Фото не знайдено" }, 404);
      const p = await env.DB.prepare("SELECT data FROM products WHERE id=?")
        .bind(id)
        .first();
      if (!p) return json({ error: "Фото не знайдено" }, 404);
      const product = JSON.parse(p.data);
      if (
        ["bar", "delivery"].includes(user.role) &&
        product.route !== (user.role === "bar" ? "bar" : "instant")
      )
        return json({ error: "Недостатньо прав" }, 403);
      if (product.image_asset)
        return env.ASSETS.fetch(
          new Request(new URL(product.image_asset, url), request),
        );
      const image = await env.DB.prepare(
        "SELECT version,content FROM images WHERE id=?",
      )
        .bind(id)
        .first();
      if (!image) return json({ error: "Фото не знайдено" }, 404);
      const etag = `"${image.version}"`;
      const h = {
        ...headers,
        ETag: etag,
        "Content-Type": "image/jpeg",
        "Cache-Control": "private,no-cache",
        Vary: "Cookie",
      };
      if (matchesETag(request, etag))
        return new Response(null, { status: 304, headers: h });
      return new Response(
        Uint8Array.from(atob(image.content), (c) => c.charCodeAt(0)),
        { headers: h },
      );
    }
    if (["stats", "history"].includes(path)) {
      if (
        !url.searchParams.has("session") &&
        !/^\d{4}-\d{2}-\d{2}$/.test(url.searchParams.get("day") || "")
      )
        fail("Оберіть період");
      let sql, values;
      if (url.searchParams.has("session")) {
        const sid = Number(url.searchParams.get("session"));
        if (!Number.isSafeInteger(sid) || sid < 0) fail("Некоректна сесія");
        sql = "SELECT data FROM orders WHERE session_id=?";
        values = [sid];
      } else {
        const day = url.searchParams.get("day"),
          offset = Math.max(
            -840,
            Math.min(840, Number(url.searchParams.get("tz")) || 0),
          );
        const start = new Date(Date.parse(day + "T00:00:00Z") - offset * 60000);
        const end = new Date(start.getTime() + 86400000);
        const format = (d) => d.toISOString().slice(0, 19).replace("T", " ");
        sql =
          "SELECT data FROM orders WHERE coalesce(json_extract(data,'$.paid_at'),created)>=? AND coalesce(json_extract(data,'$.paid_at'),created)<?";
        values = [format(start), format(end)];
      }
      if (path === "stats") {
        const d = await load(env.DB, sql, values);
        return json(report(d, url.searchParams));
      }
      const page = Math.max(
          0,
          Math.min(
            100000,
            Math.floor(Number(url.searchParams.get("page")) || 0),
          ),
        ),
        size = 30;
      const filtered =
        sql +
        " AND coalesce(json_extract(data,'$.stats_cleared'),0)=0 AND coalesce(json_extract(data,'$.payment_pending'),0)=0";
      const rows = await env.DB.batch([
        env.DB.prepare("SELECT count(*) AS total FROM (" + filtered + ")").bind(
          ...values,
        ),
        env.DB.prepare(filtered + " ORDER BY id DESC LIMIT ? OFFSET ?").bind(
          ...values,
          size,
          page * size,
        ),
      ]);
      const total = rows[0].results[0].total;
      return json({
        orders: rows[1].results.map((r) => JSON.parse(r.data)),
        total,
        has_next: total > (page + 1) * size,
      });
    }
    if (path === "backup") {
      const d = await load(
        env.DB,
        "SELECT data FROM orders ORDER BY id",
        [],
        true,
      );
      const images = d._images;
      delete d._images;
      for (const p of d.products) {
        const image = images.find((i) => i.id === p.id);
        if (image) p.image = image.content;
        else if (p.image_asset) {
          const asset = await env.ASSETS.fetch(
            new Request(new URL(p.image_asset, url)),
          );
          const bytes = new Uint8Array(await asset.arrayBuffer());
          let s = "";
          for (let n = 0; n < bytes.length; n += 8192)
            s += String.fromCharCode(...bytes.subarray(n, n + 8192));
          p.image = btoa(s);
        }
        delete p.image_asset;
      }
      return json({ ...d, format: "minicafe-android-1" }, 200, {
        "Content-Disposition":
          "attachment; filename=MiniCafe-cloud-backup.json",
      });
    }
    return json({ error: "Не знайдено" }, 404);
  }
  if (request.method !== "POST")
    return json({ error: "Метод не підтримується" }, 405);
  if (!csrfAllowed(request, user))
    return json({ error: "Сесію не підтверджено. Оновіть сторінку." }, 403);
  // Public is not cross-origin writable; APIs have no CORS wildcard.
  if (
    request.headers.get("Origin") &&
    request.headers.get("Origin") !== url.origin
  )
    return json({ error: "Запит з іншого сайту заборонено" }, 403);
  if (request.headers.get("Sec-Fetch-Site") === "cross-site")
    return json({ error: "Запит з іншого сайту заборонено" }, 403);
  if (!request.headers.get("Content-Type")?.startsWith("application/json"))
    return json({ error: "Потрібен JSON" }, 415);
  if (!writes.has(path)) return json({ error: "Невідома дія" }, 404);
  const max = path === "restore" ? 8000000 : 700000;
  if (Number(request.headers.get("Content-Length")) > max)
    return json({ error: "Запит завеликий" }, 413);
  // Bound even chunked requests before parsing or allocating an unbounded string.
  const reader = request.body?.getReader();
  if (!reader) fail("Порожній запит");
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      return json({ error: "Запит завеликий" }, 413);
    }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  let input;
  try {
    input = JSON.parse(new TextDecoder().decode(body));
  } catch {
    fail("Некоректний JSON");
  }
  if (!input || typeof input !== "object" || Array.isArray(input))
    fail("Некоректний запит");
  if (!canWrite(user.role, path, input))
    return json({ error: "Недостатньо прав" }, 403);
  if (user.location) {
    const wanted =
      input.location_id ||
      (user.role === "cash"
        ? "cash"
        : user.role === "bar"
          ? "bar"
          : "delivery");
    if (wanted !== user.location) return json({ error: "Інша локація" }, 403);
    if (path === "card-payment/hide") {
      const row = await env.DB.prepare("SELECT data FROM orders WHERE id=?")
        .bind(input.id)
        .first();
      if (
        !row ||
        (JSON.parse(row.data).cash_location || "cash") !== user.location
      )
        return json({ error: "Інша каса" }, 403);
    }
  }
  const stale = () => json({error:"Стікер уже змінено, видалено або оформлено. Відкрийте дошку ще раз."},409);
  if (path === "stickers") {
    const saved = await saveSticker(env.DB,input);
    return saved ? json(saved) : stale();
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const meta = await env.DB.prepare(
      "SELECT revision,data FROM metadata WHERE id=1",
    ).first();
    const [sql, bindings] = mutationQuery(path, input, JSON.parse(meta.data));
    const before = await load(
      env.DB,
      path === "restore" ? "SELECT data FROM orders" : sql,
      path === "restore" ? [] : bindings,
    );
    if (before.revision !== meta.revision) continue;
    if (user.location && ["issue", "issue-unit", "issue-item"].includes(path)) {
      const order = before.orders.find(
        (o) => o.id === (input.order ?? input.id),
      );
      if (
        !order ||
        !order.items.some((i) =>
          inLocation(i, user.role === "bar" ? "bar" : "instant", user.location),
        )
      )
        return json({ error: "Інша локація видачі" }, 403);
    }

    if (
      user.location &&
      path === "order" &&
      before.orders.some(
        (o) =>
          o.request === input.request &&
          (o.cash_location || "cash") !== user.location,
      )
    )
      return json({ error: "Інша каса" }, 403);
    if (path === "availability" && ["bar", "delivery"].includes(user.role)) {
      if (
        input.location_id &&
        locationById(before.locations || [], input.location_id)?.kind !==
          user.role
      )
        return json({ error: "Інша локація видачі" }, 403);
      const product = before.products.find((p) => p.id === input.id);
      if (
        !product ||
        product.route !== (user.role === "bar" ? "bar" : "instant")
      )
        return json({ error: "Інша видача" }, 403);
    }
    if (tracksVisitors(path))
      before.visitors = await loadVisitorDirectory(env.DB, before);
    const after =
      path === "restore" ? restoreData(before, input) : structuredClone(before);
    const existingOrder =
      path === "order" &&
      before.orders.some((o) => o.request === input.request);
    if (existingOrder && input.stickerVersion !== undefined) return stale();
    const guestCode =
      path === "order" && input.public_code !== undefined && !existingOrder
        ? await codeForOrder(env.DB, input.public_code, input.request)
        : null;
    if (guestCode) {
      const code = JSON.parse(guestCode.row.data);
      if (code.cash && code.cash !== (input.location_id || "cash"))
        return json({ error: "Цей код належить іншій касі" }, 400);
    }
    const { result, changed } =
      path === "restore"
        ? {
            result: { ok: true },
            changed: new Set(["products", "orders", "sessions", "expenses"]),
          }
        : mutate(after, path, input);
    if (!changed.size) return json(result);
    const images = await prepareImages(
      after,
      path === "restore" ? 1500000 : 450000,
    );
    try {
      const guards = guestCode
        ? [
            env.DB.prepare(
              "INSERT INTO mutation_guard(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM guest_codes WHERE code_hash=? AND expires>? AND (used_request IS NULL OR used_request=?)) THEN 1 ELSE 0 END",
            ).bind(
              guestCode.digest,
              Math.floor(Date.now() / 1000),
              input.request,
            ),
            env.DB.prepare(
              "UPDATE guest_codes SET used_request=? WHERE code_hash=?",
            ).bind(input.request, guestCode.digest),
          ]
        : [];
      if (path === "order" && input.stickerVersion !== undefined) {
        if (!Number.isSafeInteger(input.stickerVersion)) return stale();
        guards.push(env.DB.prepare(
          "INSERT INTO mutation_guard(ok) SELECT CASE WHEN EXISTS(SELECT 1 FROM cashier_stickers WHERE request=? AND version=?) THEN 1 ELSE 0 END",
        ).bind(input.request, input.stickerVersion));
      }
      await commit(env.DB, before, after, images, guards);
      if (changed.has("orders") || path === "session/end") notifyLiveOrders(env, ctx);
      return json(result);
    } catch (error) {
      if (!String(error).includes("CHECK constraint failed")) throw error;
      if (path === "order" && input.stickerVersion !== undefined) return stale();
      if (attempt === 3)
        return json({ error: "Дані одночасно змінилися. Повторіть дію." }, 409);
    }
  }
  return json({ error: "Дані одночасно змінилися. Повторіть дію." }, 409);
}
export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(syncMono(env));
  },
  async fetch(request, env, ctx) {
    try {
      return await handle(request, env, ctx);
    } catch (error) {
      const internal = /D1_|SQLITE|no such|constraint/i.test(String(error));
      return json(
        {
          error: internal
            ? "Помилка збереження. Спробуйте ще раз."
            : error.message || "Помилка запиту",
          ...(error.missing !== undefined ? { missing: error.missing } : {}),
        },
        internal ? 500 : 400,
      );
    }
  },
};
