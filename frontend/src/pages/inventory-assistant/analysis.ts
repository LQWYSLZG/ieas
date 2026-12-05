import type { Sale, Stock, Row } from "./workbook";
export const round = (v: number, d = 1) => Number(v.toFixed(d));
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const mean = (values: number[]) => sum(values) / values.length;
function std(values: number[]) {
  const avg = mean(values);
  return values.length > 1
    ? Math.sqrt(sum(values.map((x) => (x - avg) ** 2)) / (values.length - 1))
    : 0;
}
function slope(values: number[]) {
  const mid = (values.length - 1) / 2,
    avg = mean(values);
  return values.length > 1
    ? sum(values.map((v, i) => (i - mid) * (v - avg))) /
        sum(values.map((_, i) => (i - mid) ** 2))
    : 0;
}
function groups<T>(rows: T[], key: (r: T) => string) {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(r);
  }
  return m;
}
export function monthlyDemand(rows: Sale[]) {
  const m = new Map<number, number>();
  for (const s of rows)
    if (s.day !== null) {
      const d = new Date(s.day * 86400000),
        k = d.getUTCFullYear() * 12 + d.getUTCMonth();
      m.set(k, (m.get(k) ?? 0) + s.qty);
    }
  return [...m].sort(([a], [b]) => a - b);
}
export function rank(sales: Sale[], byValue = false) {
  const rows = [
    ...groups(
      sales.filter((s) => !byValue || s.value !== null),
      (s) => s.item,
    ),
  ]
    .map(([item, records]) => {
      const monthly = monthlyDemand(records),
        q = monthly.map((x) => x[1]),
        cv = q.length ? std(q) / mean(q) : null;
      return {
        item,
        monthly,
        total: sum(records.map((r) => (byValue ? r.value : r.qty) ?? 0)),
        cv,
        xyz: cv === null ? "—" : cv <= 0.5 ? "X" : cv <= 1 ? "Y" : "Z",
      };
    })
    .sort((a, b) => b.total - a.total || a.item.localeCompare(b.item));
  let cumulative = 0;
  const total = sum(rows.map((r) => r.total));
  return rows.map((r) => {
    cumulative += r.total;
    const pct = total > 0 ? round((cumulative / total) * 100, 2) : null;
    return {
      ...r,
      pct,
      abc: pct === null ? "—" : pct <= 80 ? "A" : pct <= 95 ? "B" : "C",
    };
  });
}
export function history(pairs: [number, number][], last: number) {
  if (!pairs.length) return [];
  const first = Math.max(pairs[0][0], last - 239),
    m = new Map(pairs);
  return Array.from(
    { length: Math.min(240, last - first + 1) },
    (_, i) => m.get(first + i) ?? 0,
  );
}
export const monthName = (n: number) =>
  new Date(Date.UTC(Math.floor(n / 12), n % 12, 1)).toISOString().slice(0, 7);
export function status(q: number[], threshold: number) {
  if (q.length < 3) return "Insufficient history";
  const trend = slope(q),
    last = q[q.length - 1];
  if (q.length >= 6 && trend < -0.5 && slope(q.slice(-3)) > 0.5)
    return "Recovering";
  if (last <= (Math.max(...q) * threshold) / 100)
    return last === 0 ? "No recent demand" : trend < -0.5 ? "Declining" : "Stagnant";
  return "Active";
}
function predict(q: number[], model: string, k: number) {
  if (model === "Seasonal naïve") return q[q.length - 12 + (k % 12)];
  if (model === "Trailing mean") return mean(q.slice(-3));
  let previous = -1,
    size = 0,
    interval = 1;
  q.forEach((v, i) => {
    if (v > 0) {
      if (previous < 0) {
        size = v;
        interval = i + 1;
      } else {
        size = 0.1 * v + 0.9 * size;
        interval = 0.1 * (i - previous) + 0.9 * interval;
      }
      previous = i;
    }
  });
  return size / interval;
}
export function forecast(q: number[], n: number) {
  if (q.length < 2) return null;
  const models = [
    "Trailing mean",
    ...(q.length >= 13 ? ["Seasonal naïve"] : []),
    ...(q.includes(0) ? ["Croston"] : []),
  ];
  const hold = Math.min(3, q.length - 1, q.length >= 13 ? q.length - 12 : 3);
  const scored = models
    .map((model) => ({
      model,
      mae: mean(
        q
          .slice(-hold)
          .map((v, i) =>
            Math.abs(v - predict(q.slice(0, q.length - hold + i), model, 0)),
          ),
      ),
    }))
    .sort((a, b) => a.mae - b.mae);
  return {
    ...scored[0],
    hold,
    units: Array.from({ length: n }, (_, i) =>
      round(predict(q, scored[0].model, i)),
    ),
  };
}
export function customers(sales: Sale[]): Row[] {
  const dated = sales.filter((r) => r.day !== null),
    last = dated.reduce((m, r) => Math.max(m, r.day!), -Infinity),
    valid = dated.filter((r) => r.customer);
  const money = valid.some((r) => r.value !== null),
    invoices = valid.some((r) => r.invoice);
  const rows = [...groups(valid, (r) => r.customer)]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, g]) => ({
      name,
      days: last - g.reduce((m, r) => Math.max(m, r.day!), -Infinity),
      orders: new Set(
        g.map((r) => (invoices ? r.invoice : r.day)).filter((x) => x !== ""),
      ).size,
      value: sum(g.map((r) => (money ? (r.value ?? 0) : r.qty))),
      r: 3,
      f: 3,
      m: 3,
    }));
  for (const [field, key] of [
    ["days", "r"],
    ["orders", "f"],
    ["value", "m"],
  ] as const) {
    if (rows.length < 2) continue;
    [...rows]
      .sort((a, b) => a[field] - b[field])
      .forEach((r, i) => {
        const q = Math.max(1, Math.ceil((5 * i) / (rows.length - 1)));
        r[key] = key === "r" ? 6 - q : q;
      });
  }
  const days = rows.map((r) => r.days).sort((a, b) => a - b),
    mid = days.length >> 1,
    median = days.length % 2 ? days[mid] : (days[mid] + days[mid - 1]) / 2;
  return rows
    .map(({ name, days, orders, value, r, f, m }) => {
      const segment =
        r >= 4 && f >= 4 && m >= 4
          ? "Champion"
          : r >= 3 && f >= 3 && m >= 3
            ? "Loyal"
            : r >= 4 && f <= 2
              ? "New customer"
              : r >= 3 && m >= 4
                ? "High spender"
                : r <= 2 && f >= 3 && m >= 3
                  ? "At risk"
                  : r <= 2 && f >= 4
                    ? "Lapsed loyal"
                    : r === 1 && f >= 2
                      ? "Lost"
                      : m <= 2 && f <= 2
                        ? "Low value"
                        : "Occasional";
      return {
        Customer: name,
        Segment: segment,
        "Recency (days)": days,
        Orders: orders,
        [money ? "Revenue" : "Quantity"]: round(value, 2),
        R: r,
        F: f,
        M: m,
        "RFM score": round(((r * 0.3 + f * 0.3 + m * 0.4) * 20) / 3),
        "Churn risk":
          days > median * 2 ? "High" : days > median * 1.3 ? "Medium" : "Low",
      };
    })
    .sort((a, b) => b["RFM score"] - a["RFM score"]);
}
export function plan(
  sales: Sale[],
  stock: Stock[],
  window: number,
  defaultLead: number,
  safetyDays: number,
  stat: boolean,
  weeks: number,
  preferred: Record<string, string> = {},
) {
  const dated = sales.filter((r) => r.day !== null),
    last = dated.reduce((m, r) => Math.max(m, r.day!), -Infinity);
  const byItem = groups(dated, (r) => r.item),
    balances = groups(stock, (r) => r.item);
  const review: Row[] = [],
    schedule: Row[] = [],
    summaries = new Map<string, Row>(),
    options = new Map<string, string[]>();
  for (const r of rank(sales)) {
    const records = byItem.get(r.item) ?? [],
      recent = records.filter((s) => s.day! >= last - window);
    if (!recent.length) continue;
    const q = monthlyDemand(records).map((x) => x[1]),
      daily =
        q.length >= 3
          ? round(Math.max(0, (q[q.length - 1] + slope(q) * 0.5) / 30), 4)
          : sum(recent.map((x) => x.qty)) / window;
    const entries = balances.get(r.item) ?? [],
      suppliers = [...new Set(entries.map((s) => s.supplier).filter(Boolean))];
    options.set(r.item, suppliers);
    const vendor = suppliers.includes(preferred[r.item])
      ? preferred[r.item]
      : suppliers.length === 1
        ? suppliers[0]
        : "";
    const leads = entries
      .filter((e) => !vendor || e.supplier === vendor)
      .flatMap((e) => (e.lead !== null && e.lead > 0 ? [e.lead] : []));
    const lead = leads.length ? Math.max(...leads) : defaultLead;
    let balance: number | null = entries.length ? 0 : null;
    for (const loc of groups(entries, (e) => e.location).values()) {
      if (new Set(loc.map((e) => e.qty)).size > 1) {
        balance = null;
        break;
      }
      balance! += loc[0].qty;
    }
    const z = r.abc === "A" ? 2.33 : r.abc === "B" ? 1.65 : 1.28,
      dev = std(q) / Math.sqrt(30);
    const safety = round(
        stat && dev > 0 ? z * dev * Math.sqrt(lead) : daily * safetyDays,
      ),
      rop = round(daily * lead + safety);
    const prices = records.flatMap((s) =>
        s.price !== null && s.price > 0 ? [s.price] : [],
      ),
      eoq = prices.length
        ? Math.round(Math.sqrt((2 * daily * 365 * 50) / (mean(prices) * 0.25)))
        : null;
    review.push({
      Item: r.item,
      Status:
        balance === null
          ? entries.length
            ? "Check balances"
            : "Stock needed"
          : balance <= rop
            ? "Reorder"
            : balance <= 1.5 * rop
              ? "Watch"
              : balance > 3 * rop && rop > 0
                ? "Overstock"
                : "Covered",
      ABC: r.abc,
      "Daily demand": round(daily, 2),
      "On hand": balance,
      "Lead days": lead,
      "Safety stock": safety,
      "Reorder point": rop,
      EOQ: eoq,
      "Days of cover":
        balance !== null && daily > 0 ? round(balance / daily) : null,
      Supplier: vendor || "Unassigned",
    });
    if (balance === null || daily <= 0) continue;
    let projected = balance;
    const receipts = new Map<number, number>(),
      lag = Math.max(1, Math.ceil(lead / 7));
    for (let week = 1; week <= weeks; week++) {
      const arrival = receipts.get(week) ?? 0;
      receipts.delete(week);
      projected += arrival - daily * 7;
      const position = projected + sum([...receipts.values()]),
        order =
          position < rop
            ? Math.ceil(Math.max(eoq ?? daily * 30, rop - position))
            : 0;
      if (order) {
        receipts.set(week + lag, order);
        const key = JSON.stringify([vendor, week]);
        const rec = summaries.get(key) ?? {
          Supplier: vendor || "Unassigned",
          Week: week,
          "SKU lines": 0,
          "Order units": 0,
        };
        rec["SKU lines"] = Number(rec["SKU lines"]) + 1;
        rec["Order units"] = Number(rec["Order units"]) + order;
        summaries.set(key, rec);
      }
      schedule.push({
        Item: r.item,
        Week: week,
        "Order units": order,
        "Arriving units": arrival,
        "Projected balance": round(projected),
        Supplier: vendor || "Unassigned",
      });
    }
  }
  return { review, schedule, summary: [...summaries.values()], options };
}
