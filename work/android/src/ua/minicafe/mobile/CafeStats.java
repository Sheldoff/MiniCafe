package ua.minicafe.mobile;

import java.text.SimpleDateFormat;
import java.util.*;
import org.json.*;

public final class CafeStats {
  public static long total(JSONObject o) throws Exception {
    long sum = 0;
    JSONArray items = o.getJSONArray("items");
    for (int i = 0; i < items.length(); i++) {
      JSONObject it = items.getJSONObject(i);
      sum += it.getLong("price") * it.getInt("qty");
    }
    return sum;
  }

  public static long utc(String value) throws Exception {
    SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US);
    f.setTimeZone(TimeZone.getTimeZone("UTC"));
    return f.parse(value).getTime();
  }

  public static JSONObject report(JSONObject data, Integer session, String day, int offset)
      throws Exception {
    JSONArray all = data.getJSONArray("orders"),
        chosen = new JSONArray(),
        sessions = data.getJSONArray("sessions");
    String title = "Сьогодні · " + day;
    if (session != null) {
      title = "Сесія №" + session;
      for (int i = 0; i < sessions.length(); i++)
        if (sessions.getJSONObject(i).getInt("id") == session)
          title = sessions.getJSONObject(i).getString("name");
    }
    SimpleDateFormat date = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
    date.setTimeZone(new SimpleTimeZone(offset * 60000, "report"));
    long cashCount = 0, cardCount = 0;
    long giftCount = 0, checkCount = 0, checkRevenue = 0;
    long revenue = 0,
        cash = 0,
        card = 0,
        unknown = 0,
        cancelled = 0,
        min = Long.MAX_VALUE,
        max = 0,
        foodQty = 0,
        foodOrders = 0;
    String first = "", last = "";
    Map<String, long[]> drinks = new TreeMap<>(),
        food = new TreeMap<>(),
        categories = new TreeMap<>();
    long drinksAmount = 0, foodAmount = 0;
    JSONObject largest = null;
    for (int n = 0; n < all.length(); n++) {
      JSONObject o = all.getJSONObject(n);
      if (o.optBoolean("stats_cleared") || o.optBoolean("payment_pending")) continue;
      if (session != null
          ? o.optInt("session_id", 0) != session
          : !date.format(new Date(utc(o.optString("paid_at", o.getString("created"))))).equals(day)) continue;
      chosen.put(o);
      long amount = total(o);
      revenue += amount;
      if (o.optBoolean("gift")) giftCount++;
      else {
        min = Math.min(min, amount);
        checkCount++;
        checkRevenue += amount;
      }
      if (largest == null || amount > max) {
        max = amount;
        JSONArray items = new JSONArray();
        JSONArray source = o.getJSONArray("items");
        for (int i = 0; i < source.length(); i++) {
          JSONObject item = source.getJSONObject(i);
          if (!"cancelled".equals(item.getString("status")))
            items.put(new JSONObject().put("name", item.getString("name")).put("qty", item.getInt("qty")));
        }
        largest = new JSONObject().put("guest", o.optString("guest")).put("items", items);
      }
      String created = o.getString("created");
      if (first.isEmpty() || created.compareTo(first) < 0) first = created;
      if (last.isEmpty() || created.compareTo(last) > 0) last = created;
      JSONObject payment = o.optJSONObject("payment");
      if (payment == null) unknown += amount;
      else {
        cash += payment.getLong("cash_amount");
        card += payment.getLong("card_amount");
        if (payment.optLong("cash_given", Math.max(0, payment.getLong("cash_amount"))) > 0)
          cashCount++;
        if (payment.getLong("card_amount") > 0) cardCount++;
      }
      boolean hasFood = false;
      JSONArray its = o.getJSONArray("items");
      for (int j = 0; j < its.length(); j++) {
        JSONObject it = its.getJSONObject(j);
        long value = it.getLong("price") * it.getInt("qty");
        if (it.getString("status").equals("cancelled")) {
          cancelled += value;
          continue;
        }
        String category =
            it.optString("category", it.getString("route").equals("bar") ? "Напої" : "Їжа");
        long[] categorySum = categories.get(category);
        if (categorySum == null) {
          categorySum = new long[2];
          categories.put(category, categorySum);
        }
        categorySum[0] += it.getInt("qty");
        categorySum[1] += value;
        if (it.getString("route").equals("bar")) drinksAmount += value;
        else foodAmount += value;
        Map<String, long[]> bucket = it.getString("route").equals("bar") ? drinks : food;
        String name = it.getString("name");
        long[] sums = bucket.get(name);
        if (sums == null) {
          sums = new long[2];
          bucket.put(name, sums);
        }
        sums[0] += it.getInt("qty");
        sums[1] += value;
        if (it.getString("route").equals("instant")) {
          foodQty += it.getInt("qty");
          hasFood = true;
        }
      }
      if (hasFood) foodOrders++;
    }
    long expenses = 0, calculatorExpenses = 0, additionalExpenses = 0;
    JSONArray details = new JSONArray(), costs = data.optJSONArray("calculator_expenses");
    if (costs != null)
      for (int i = 0; i < costs.length(); i++) {
        JSONObject expense = costs.getJSONObject(i);
        if (session != null
            ? (!expense.optBoolean("pending_session") && expense.optInt("session_id", 0) == session)
            : date.format(new Date(utc(expense.getString("created")))).equals(day)) {
          long cost = expense.getLong("cost");
          expenses += cost;
          if ("additional".equals(expense.optString("kind"))) {
            additionalExpenses += cost;
            details.put(
                new JSONObject()
                    .put("id", expense.getString("id"))
                    .put("cost", cost)
                    .put("note", expense.optString("note", ""))
                    .put("created", expense.getString("created")));
          } else calculatorExpenses += cost;
        }
      }
    Map<String, JSONObject> grouped = new LinkedHashMap<>();
    for (int i = 0; i < details.length(); i++) {
      JSONObject e = details.getJSONObject(i);
      String label = e.optString("note", "").trim().replaceAll("\\s+", " ");
      if (label.isEmpty()) label = "Додаткові витрати";
      String key = label.toLowerCase(Locale.ROOT);
      JSONObject group = grouped.get(key);
      if (group == null) {
        group = new JSONObject().put("note", label).put("cost", 0L);
        grouped.put(key, group);
      }
      group.put("cost", group.getLong("cost") + e.getLong("cost"));
    }
    JSONArray expenseGroups = new JSONArray();
    for (JSONObject group : grouped.values()) expenseGroups.put(group);
    JSONArray categoryRows = new JSONArray();
    for (Map.Entry<String, long[]> e : categories.entrySet())
      categoryRows.put(
          new JSONObject()
              .put("name", e.getKey())
              .put("qty", e.getValue()[0])
              .put("amount", e.getValue()[1]));
    JSONArray beverages = new JSONArray(), foods = new JSONArray();
    for (Map.Entry<String, long[]> e : drinks.entrySet())
      beverages.put(
          new JSONObject()
              .put("name", e.getKey())
              .put("qty", e.getValue()[0])
              .put("amount", e.getValue()[1]));
    for (Map.Entry<String, long[]> e : food.entrySet())
      foods.put(
          new JSONObject()
              .put("name", e.getKey())
              .put("qty", e.getValue()[0])
              .put("amount", e.getValue()[1]));
    return new JSONObject()
        .put("title", title)
        .put("session_id", session == null ? JSONObject.NULL : session)
        .put("day", day == null ? JSONObject.NULL : day)
        .put("revenue", revenue)
        .put("expenses", expenses)
        .put("calculator_expenses", calculatorExpenses)
        .put("additional_expenses", additionalExpenses)
        .put("expense_details", details)
        .put("expense_groups", expenseGroups)
        .put("net_revenue", revenue - expenses)
        .put("cash_count", cashCount)
        .put("card_count", cardCount)
        .put("cash", cash)
        .put("card", card)
        .put("unknown", unknown)
        .put("cancelled", cancelled)
        .put("order_count", chosen.length())
        .put("food_qty", foodQty)
        .put("food_orders", foodOrders)
        .put("gift_count", giftCount)
        .put("check_count", checkCount)
        .put("min_check", checkCount == 0 ? 0 : min)
        .put("max_check", max)
        .put("max_check_order", largest)
        .put("avg_check", checkCount == 0 ? 0 : Math.round((double) checkRevenue / checkCount))
        .put("first_order", first)
        .put("last_order", last)
        .put("duration_seconds", first.isEmpty() ? 0 : (utc(last) - utc(first)) / 1000)
        .put("drinks_amount", drinksAmount)
        .put("food_amount", foodAmount)
        .put("categories", categoryRows)
        .put("drinks", beverages)
        .put("food", foods)
        .put(
            "note",
            "Подарункові замовлення не враховуються в найменшому та середньому чеку. Виручка та"
                + " оплати — за оформленими чеками. Змішана оплата враховується в обох лічильниках."
                + " Решта, включно з переплатою карткою, віднімається від готівки. Витрати — із"
                + " підтверджених розрахунків калькулятора та окремих додаткових витрат; повторне"
                + " збереження оновлює той самий розрахунок. Виручка після витрат = сума продажів"
                + " мінус усі записані витрати. Скасовані позиції показано окремо; повернення"
                + " коштів не реєструються автоматично. Кількості страв і напоїв не включають"
                + " скасовані позиції.");
  }

  public static JSONObject live(JSONObject data, Integer session) throws Exception {
    JSONArray orders = data.getJSONArray("orders"), chosen = new JSONArray();
    long start = Long.MAX_VALUE, end = 0;
    for (int n = 0; n < orders.length(); n++) {
      JSONObject o = orders.getJSONObject(n);
      if (o.optBoolean("stats_cleared") || o.optBoolean("payment_pending") || session == null || o.optInt("session_id") != session)
        continue;
      chosen.put(o);
      long at = utc(o.optString("paid_at", o.getString("created")));
      start = Math.min(start, at);
      end = Math.max(end, at);
    }
    if (session != null && session == data.optInt("active_session", 0))
      end = System.currentTimeMillis();
    else if (session != null) {
      JSONArray sessions = data.optJSONArray("sessions");
      if (sessions != null)
        for (int i = 0; i < sessions.length(); i++) {
          JSONObject entry = sessions.getJSONObject(i);
          String ended = entry.optString("ended", "");
          if (entry.optInt("id") == session && !ended.isEmpty()) end = Math.max(end, utc(ended));
        }
    }
    long interval = 31536000;
    for (long n : new long[] {900, 3600, 21600, 86400, 604800, 2592000})
      if (chosen.length() == 0 || (double) (end - start) / (n * 1000) <= 48) {
        interval = n;
        break;
      }
    Map<Long, JSONObject> buckets = new TreeMap<>();
    Map<String, JSONObject> cashiers = new LinkedHashMap<>();
    SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
    iso.setTimeZone(TimeZone.getTimeZone("UTC"));
    long pendingUnits = 0, pendingOrders = 0, oldest = Long.MAX_VALUE;
    for (int n = 0; n < chosen.length(); n++) {
      JSONObject o = chosen.getJSONObject(n);
      long at = utc(o.optString("paid_at", o.getString("created"))),
          key = at / (interval * 1000) * interval * 1000,
          amount = total(o);
      JSONObject bucket = buckets.get(key);
      if (bucket == null)
        bucket =
            new JSONObject()
                .put("time", iso.format(new Date(key)))
                .put("revenue", 0L)
                .put("orders", 0L);
      bucket
          .put("revenue", bucket.getLong("revenue") + amount)
          .put("orders", bucket.getLong("orders") + 1);
      buckets.put(key, bucket);
      String id = o.optString("cash_location", "cash");
      JSONObject cash = cashiers.get(id);
      if (cash == null)
        cash =
            new JSONObject()
                .put("id", id)
                .put("name", o.optString("cash_location_name", "Каса"))
                .put("revenue", 0L)
                .put("orders", 0L)
                .put("pending_units", 0L);
      cash.put("revenue", cash.getLong("revenue") + amount)
          .put("orders", cash.getLong("orders") + 1);
      JSONArray items = o.getJSONArray("items");
      long pending = 0;
      for (int j = 0; j < items.length(); j++) {
        JSONObject it = items.getJSONObject(j);
        if (Arrays.asList("delivered", "cancelled").contains(it.getString("status"))) continue;
        JSONArray flags = it.optJSONArray("unit_issued");
        int qty = it.getInt("qty");
        if (flags != null && flags.length() == qty) {
          for (int k = 0; k < qty; k++) if (!flags.getBoolean(k)) pending++;
        } else pending += qty;
      }
      if (pending > 0) {
        pendingOrders++;
        pendingUnits += pending;
        oldest = Math.min(oldest, at);
      }
      cash.put("pending_units", cash.getLong("pending_units") + pending);
      cashiers.put(id, cash);
    }
    JSONArray timeline = new JSONArray(), sources = new JSONArray();
    if (chosen.length() > 0)
      for (long at = start / (interval * 1000) * interval * 1000; at <= end; at += interval * 1000)
        timeline.put(
            buckets.containsKey(at)
                ? buckets.get(at)
                : new JSONObject()
                    .put("time", iso.format(new Date(at)))
                    .put("revenue", 0L)
                    .put("orders", 0L));
    for (JSONObject cash : cashiers.values()) sources.put(cash);
    JSONArray events = new JSONArray();
    for(int n=0;n<chosen.length();n++){
      JSONObject o=chosen.getJSONObject(n);JSONArray lines=new JSONArray(),items=o.getJSONArray("items");
      for(int j=0;j<items.length();j++){JSONObject i=items.getJSONObject(j);lines.put(new JSONObject().put("name",i.getString("name")).put("qty",i.getInt("qty")).put("price",i.getLong("price")).put("route",i.getString("route")).put("destinations",CafeStore.itemDestinations(i)).put("status",i.getString("status")));}
      events.put(new JSONObject().put("id",o.getInt("id")).put("created",o.getString("created")).put("paid_at",o.optString("paid_at",o.getString("created"))).put("guest",o.optString("guest")).put("session_number",o.opt("session_number")).put("payment",o.optJSONObject("payment")).put("cash_location",o.optString("cash_location","cash")).put("items",lines));
    }
    return new JSONObject()
        .put("events",events)
        .put("generated_at", iso.format(end > 0 ? new Date(end) : new Date()))
        .put("interval_seconds", interval)
        .put("timeline", timeline)
        .put("cashiers", sources)
        .put("pending_units", pendingUnits)
        .put("pending_orders", pendingOrders)
        .put(
            "oldest_wait_seconds",
            oldest == Long.MAX_VALUE
                ? 0
                : Math.max(0, (System.currentTimeMillis() - oldest) / 1000));
  }
}
