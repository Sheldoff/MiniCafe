package ua.minicafe.mobile;

import fi.iki.elonen.NanoHTTPD;
import java.io.*;
import java.util.*;
import org.json.*;

public final class CafeHttpServer extends NanoHTTPD {
  @Override
  protected boolean useGzipWhenAccepted(Response response) {
    return response.getStatus() != Response.Status.NOT_MODIFIED
        && super.useGzipWhenAccepted(response);
  }

  private final CafeStore store;
  private final String key, html, htmlETag;
  private final byte[] pdfFont;
  private final AccessControl access;
  private final Map<String, String> guestAssets = new HashMap<>();
  private final Map<String, Integer> guestRates = new HashMap<>();
  private long guestPeriod;

  public void setGuestAssets(Map<String, String> assets) {
    guestAssets.putAll(assets);
  }

  public CafeHttpServer(int port, CafeStore store, String key, String html) {
    this(port, store, key, html, null);
  }

  public CafeHttpServer(int port, CafeStore store, String key, String html, byte[] font) {
    this(port, store, key, html, font, null);
  }

  public CafeHttpServer(
      int port, CafeStore store, String key, String html, byte[] font, AccessControl control) {
    super("0.0.0.0", port);
    try {
      this.access = control == null ? new AccessControl(key) : control;
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
    this.store = store;
    this.key = key;
    this.html = html;
    try {
      this.htmlETag =
          "W/\"ui-"
              + Codec.encode(
                  java.security.MessageDigest.getInstance("SHA-256").digest(html.getBytes("UTF-8")))
              + "\"";
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
    this.pdfFont = font;
  }

  private Response json(Response.Status status, Object value) {
    Response r =
        newFixedLengthResponse(status, "application/json; charset=utf-8", value.toString());
    r.addHeader("Cache-Control", "no-store");
    // A rejected POST may still have an unread body. Do not let NanoHTTPD
    // parse it as the next request on a reused connection.
    if (status.getRequestStatus() >= 400) r.closeConnection(true);
    return r;
  }

  @Override
  public Response serve(IHTTPSession s) {
    try {
      String path = s.getUri();
      if (s.getMethod() == Method.GET && guestAssets.containsKey(path)) {
        String mime =
            path.endsWith(".js")
                ? "application/javascript"
                : path.endsWith(".svg")
                    ? "image/svg+xml"
                    : path.endsWith(".css") ? "text/css" : "text/html";
        Response r =
            newFixedLengthResponse(
                Response.Status.OK, mime + "; charset=utf-8", guestAssets.get(path));
        r.addHeader("Cache-Control", "no-cache");
        r.addHeader("Referrer-Policy", "no-referrer");
        r.addHeader("X-Content-Type-Options", "nosniff");
        r.addHeader("X-Frame-Options", "DENY");
        return r;
      }
      if (s.getMethod() == Method.GET && path.equals("/")) {
        Response r =
            htmlETag.equals(s.getHeaders().get("if-none-match"))
                ? newFixedLengthResponse(
                    Response.Status.NOT_MODIFIED, "text/html; charset=utf-8", "")
                : newFixedLengthResponse(Response.Status.OK, "text/html; charset=utf-8", html);
        r.addHeader("ETag", htmlETag);
        r.addHeader("Cache-Control", "private, no-cache");
        r.addHeader("Vary", "Accept-Encoding");
        return r;
      }
      boolean image = path.startsWith("/api/image/");
      String auth =
          (image || path.equals("/api/report.pdf"))
              ? s.getParms().get("key")
              : s.getHeaders().get("x-cafe-key");
      String role = access.role(auth);
      Response guest = guestApi(s, path, role);
      if (guest != null) return guest;
      if (role == null)
        return json(
            Response.Status.FORBIDDEN,
            new JSONObject().put("error", "Немає доступу. Перевірте QR-код або посилання."));
      if (s.getMethod() == Method.GET) {
        if (!access.readAllowed(role, path))
          return json(
              Response.Status.FORBIDDEN,
              new JSONObject().put("error", "Ця дія доступна лише власнику"));
        if (path.equals("/api/backup")) {
          byte[] backup = store.backup();
          Response response =
              newFixedLengthResponse(
                  Response.Status.OK,
                  "application/json; charset=utf-8",
                  new ByteArrayInputStream(backup),
                  backup.length);
          response.addHeader("Cache-Control", "no-store");
          return response;
        }
        if (path.equals("/api/access")) return json(Response.Status.OK, access.staff());
        if (path.equals("/api/ping"))
          return json(Response.Status.OK, new JSONObject().put("ok", true).put("app", "minicafe"));
        if (path.equals("/api/state")) {
          synchronized (store) {
            String etag = store.version();
            if (etag.equals(s.getHeaders().get("if-none-match"))) {
              Response r =
                  newFixedLengthResponse(Response.Status.NOT_MODIFIED, "application/json", "");
              r.addHeader("ETag", etag);
              r.addHeader("Cache-Control", "private, no-cache");
              r.addHeader("Vary", "X-Cafe-Key, Accept-Encoding");
              return r;
            }
            Response r = json(Response.Status.OK, access.state(store.state(), role));
            r.addHeader("ETag", etag);
            r.addHeader("Vary", "X-Cafe-Key, Accept-Encoding");
            return r;
          }
        }
        if (path.equals("/api/stats")) {
          String sid = s.getParms().get("session"),
              day = s.getParms().get("day"),
              zone = s.getParms().get("tz");
          return json(
              Response.Status.OK,
              store.statistics(
                  sid == null ? null : Integer.valueOf(sid),
                  day,
                  zone == null ? 0 : Integer.parseInt(zone),
                  "1".equals(s.getParms().get("live"))));
        }
        if (path.equals("/api/report.pdf")) {
          if (pdfFont == null)
            throw new IllegalArgumentException(
                "Не вдалося завантажити шрифт PDF. Перезапустіть сервер або оновіть застосунок.");
          String sid = s.getParms().get("session"),
              day = s.getParms().get("day"),
              zone = s.getParms().get("tz");
          byte[] bytes =
              PdfReport.create(
                  store.statistics(
                      sid == null ? null : Integer.valueOf(sid),
                      day,
                      zone == null ? 0 : Integer.parseInt(zone)),
                  pdfFont);
          Response response =
              newFixedLengthResponse(
                  Response.Status.OK,
                  "application/pdf",
                  new ByteArrayInputStream(bytes),
                  bytes.length);
          response.addHeader("Content-Disposition", "attachment; filename=MiniCafe-report.pdf");
          response.addHeader("Cache-Control", "no-store");
          return response;
        }
        if (path.equals("/api/transactions")) {
          String before = s.getParms().get("before");
          return json(
              Response.Status.OK,
              store.cardPayments(before == null ? Long.MAX_VALUE : Long.parseLong(before), true));
        }
        if (path.equals("/api/card-payments")) {
          String before = s.getParms().get("before");
          return json(
              Response.Status.OK,
              store.cardPayments(before == null ? Long.MAX_VALUE : Long.parseLong(before),false,s.getParms().containsKey("location_id")?s.getParms().get("location_id"):""));
        }
        if (path.equals("/api/history")) {
          String sid = s.getParms().get("session"),
              day = s.getParms().get("day"),
              zone = s.getParms().get("tz"),
              page = s.getParms().get("page");
          return json(
              Response.Status.OK,
              store.history(
                  sid == null ? null : Integer.valueOf(sid),
                  day,
                  zone == null ? 0 : Integer.parseInt(zone),
                  page == null ? 0 : Integer.parseInt(page)));
        }
        if (image) {
          byte[] content = store.image(Integer.parseInt(path.substring(path.lastIndexOf('/') + 1)));
          if (content != null) {
            Response r =
                newFixedLengthResponse(
                    Response.Status.OK,
                    "image/jpeg",
                    new ByteArrayInputStream(content),
                    content.length);
            r.addHeader("Cache-Control", "private, max-age=86400");
            return r;
          }
        }
      } else if (s.getMethod() == Method.POST) {
        long size =
            Long.parseLong(
                s.getHeaders().containsKey("content-length")
                    ? s.getHeaders().get("content-length")
                    : "0");
        if (size < 1 || size > (path.equals("/api/restore") ? 80000000 : 7000000))
          return json(
              Response.Status.BAD_REQUEST,
              new JSONObject().put("error", "Запит завеликий або порожній"));
        byte[] body = new byte[(int) size];
        int offset = 0;
        while (offset < body.length) {
          int count = s.getInputStream().read(body, offset, body.length - offset);
          if (count < 0) throw new IOException("Неповний запит");
          offset += count;
        }
        JSONObject input = new JSONObject(new String(body, "UTF-8"));
        if (!access.writeAllowed(role, path, input))
          return json(
              Response.Status.FORBIDDEN,
              new JSONObject().put("error", "Недостатньо прав для цієї дії"));
        if (path.equals("/api/restore")) {
          store.restore(input.toString().getBytes("UTF-8"));
          return json(Response.Status.OK, new JSONObject().put("ok", true));
        }
        if (path.equals("/api/import-menu")) {
          store.importMenu(input.getJSONArray("products"));
          return json(Response.Status.OK, new JSONObject().put("ok", true));
        }
        if (path.equals("/api/access/rotate")) {
          access.rotate();
          return json(Response.Status.OK, new JSONObject().put("ok", true));
        }
        if (!"admin".equals(role) && !"service".equals(role) && path.equals("/api/availability")) {
          if (!store.availabilityLocationAllowed(role, input.optString("location_id")))
            return json(
                Response.Status.FORBIDDEN, new JSONObject().put("error", "Інша локація видачі"));
          String route = "bar".equals(role) ? "bar" : "instant";
          if (!route.equals(store.productRoute(input.getInt("id"))))
            return json(
                Response.Status.FORBIDDEN, new JSONObject().put("error", "Інша черга видачі"));
        }
        return json(Response.Status.OK, store.mutate(path, input));
      }
      return json(Response.Status.NOT_FOUND, new JSONObject().put("error", "Не знайдено"));
    } catch (Exception e) {
      try {
        JSONObject error =
            new JSONObject()
                .put("error", e.getMessage() == null ? "Помилка обробки запиту" : e.getMessage());
        if (e instanceof CafeStore.PaymentError)
          error.put("missing", ((CafeStore.PaymentError) e).missing);
        return json(Response.Status.BAD_REQUEST, error);
      } catch (Exception ignored) {
        return newFixedLengthResponse(Response.Status.BAD_REQUEST, "text/plain", "Помилка");
      }
    }
  }

  private JSONObject smallBody(IHTTPSession s) throws Exception {
    if (!s.getHeaders().getOrDefault("content-type", "").startsWith("application/json"))
      throw new IllegalArgumentException("Потрібен JSON");
    int size = Integer.parseInt(s.getHeaders().getOrDefault("content-length", "0"));
    if (size < 1 || size > 65536)
      throw new IllegalArgumentException("Запит завеликий або порожній");
    byte[] body = new byte[size];
    new DataInputStream(s.getInputStream()).readFully(body);
    return new JSONObject(new String(body, "UTF-8"));
  }

  private synchronized boolean guestRate(String ip) {
    long period = System.currentTimeMillis() / 600000;
    if (guestPeriod != period) {
      guestRates.clear();
      guestPeriod = period;
    }
    if (!guestRates.containsKey(ip) && guestRates.size() >= 1024) return false;
    int count = guestRates.containsKey(ip) ? guestRates.get(ip) : 0;
    guestRates.put(ip, count + 1);
    return count < 60;
  }

  private Response guestApi(IHTTPSession s, String path, String role) throws Exception {
    if (s.getMethod() == Method.GET && path.matches("/api/public/image/[0-9]+")) {
      byte[] image = store.publicImage(Integer.parseInt(path.substring(path.lastIndexOf('/') + 1)));
      if (image == null)
        return newFixedLengthResponse(Response.Status.NOT_FOUND, "text/plain", "Not found");
      return newFixedLengthResponse(
          Response.Status.OK, "image/jpeg", new ByteArrayInputStream(image), image.length);
    }

    if (s.getMethod() == Method.GET && path.equals("/api/public/menu-qr")) {
      String cash = s.getParms().getOrDefault("cash", "");
      String host = s.getHeaders().getOrDefault("host", "");
      if (!cash.matches("cash|loc-[a-f0-9]{32}") || !host.matches("[a-zA-Z0-9.:\\[\\]-]{1,255}"))
        throw new IllegalArgumentException("Некоректне посилання");
      if (!guestRate(s.getRemoteIpAddress()))
        return newFixedLengthResponse(Response.Status.TOO_MANY_REQUESTS, "text/plain", "Too many requests");
      store.publicMenu("cash".equals(cash) ? "" : cash);
      String scheme = "https".equals(s.getParms().get("scheme")) ? "https" : "http";
      com.google.zxing.common.BitMatrix qr = new com.google.zxing.qrcode.QRCodeWriter()
          .encode(scheme + "://" + host + "/guest" + ("cash".equals(cash) ? "" : "?cash=" + cash), com.google.zxing.BarcodeFormat.QR_CODE, 0, 0);
      StringBuilder svg = new StringBuilder("<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 ")
          .append(qr.getWidth()).append(" ").append(qr.getHeight())
          .append("' shape-rendering='crispEdges'><rect width='100%' height='100%' fill='white'/><path d='");
      for (int y = 0; y < qr.getHeight(); y++)
        for (int x = 0; x < qr.getWidth(); x++)
          if (qr.get(x, y)) svg.append("M").append(x).append(" ").append(y).append("h1v1h-1z");
      return newFixedLengthResponse(Response.Status.OK, "image/svg+xml", svg.append("'/></svg>").toString());
    }
    boolean pub = path.equals("/api/public/menu") || path.equals("/api/public/code");
    boolean settings = path.equals("/api/public-settings");
    if (!pub && !settings && !path.equals("/api/guest-code") && !path.equals("/api/guest-codes"))
      return null;
    if (!pub
        && (settings
            ? !"admin".equals(role)
            : !Arrays.asList("admin", "cash", "service").contains(role)))
      return json(Response.Status.FORBIDDEN, new JSONObject().put("error", "Недостатньо прав"));
    if (s.getMethod() == Method.GET) {
      if (path.equals("/api/public/menu")) return json(Response.Status.OK, store.publicMenu(s.getParms().getOrDefault("cash", "")));
      if (settings) return json(Response.Status.OK, store.publicSettings(null));
      if (path.equals("/api/guest-codes"))
        return json(Response.Status.OK, store.pendingGuestCodes(s.getParms().getOrDefault("cash", "cash")));
    }
    if (s.getMethod() == Method.POST
        && !path.equals("/api/guest-codes")
        && !path.equals("/api/public/menu")) {
      String origin = s.getHeaders().get("origin");
      if ("cross-site".equals(s.getHeaders().get("sec-fetch-site"))
          || (origin != null
              && (!Arrays.asList("http", "https").contains(new java.net.URI(origin).getScheme())
                  || !s.getHeaders()
                      .getOrDefault("host", "")
                      .equalsIgnoreCase(new java.net.URI(origin).getRawAuthority()))))
        return json(Response.Status.FORBIDDEN, new JSONObject().put("error", "Інший сайт"));
      if (pub && !guestRate(s.getRemoteIpAddress()))
        return json(
            Response.Status.TOO_MANY_REQUESTS,
            new JSONObject().put("error", "Забагато запитів. Спробуйте пізніше."));
      JSONObject input = smallBody(s);
      if (settings) {
        if (!(input.get("enabled") instanceof Boolean))
          throw new IllegalArgumentException("Некоректне значення");
        return json(Response.Status.OK, store.publicSettings(input.getBoolean("enabled")));
      }
      if (pub) return json(Response.Status.OK, store.createGuestCode(input));
      return json(Response.Status.OK, store.guestCode(input.getString("code"), input.optString("cash", "cash")));
    }
    return json(
        Response.Status.METHOD_NOT_ALLOWED,
        new JSONObject().put("error", "Метод не підтримується"));
  }
}
