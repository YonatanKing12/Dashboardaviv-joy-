/**
 * העברת ההיסטוריה מהמסד הישן: פונקציות המיפוי. הכול כאן טהור (בלי מסד, בלי קבצים).
 * הכללים הם של docs/DATA_MODEL.md סעיף 7; ליד כל כלל רשום הסעיף שממנו הוא בא.
 * מה שסעיף 7 לא קובע, או מסמן כהנחה, לא ממומש כאן (ראו docs/LEGACY_MIGRATION.md).
 */

/** האילוץ על התאריך בטבלאות core (sale_date >= 2015-01-01). */
export const MIN_DATE = "2015-01-01";

/** סיבות הדילוג. המפתח נשמר בדוח; הטקסט מוצג לקורא. */
export const SKIP_REASONS = {
  // מחסנים
  store_no_code: "מחסן בלי מספר",
  store_no_name: "מחסן בלי שם",
  // עובדים
  agent_no_code: "עובד בלי מספר סוכן",
  agent_no_name: "עובד בלי שם",
  agent_duplicate_code: "מספר סוכן שמופיע פעמיים במסד הישן (נשארה השורה הראשונה)",
  // מוצרים
  product_no_sales_unknown_space:
    "מוצר שאינו ב-Prt ואין לו שורת מכירה שמגלה אם המזהה שלו פנימי או קוד מוצג (7.1 סעיף 2)",
  product_ambiguous_code: "כמה מוצרים בקומקס עם אותו קוד מוצג",
  product_no_code: "מוצר בלי מזהה",
  // מכירות
  date_out_of_range: "תאריך חסר או לפני 2015 (האילוץ על התאריך חוסם)",
  no_store: "שורה בלי מספר מחסן",
  unknown_store_code: "מספר המחסן אינו קוד קומקס של מחסן רשום (7.1 סעיף 3)",
  unknown_store_internal: "המספר הפנימי אינו רשום לאף מחסן (Store.txt עוד לא נטען למחסן הזה)",
  bad_product_id: "מזהה מוצר חסר, או מזהה פנימי שאינו מספר",
  ambiguous_item_code: "כמה מוצרים בקומקס עם אותו קוד מוצג; אי אפשר לדעת למי השורה שייכת",
  product_missing: "המוצר עוד לא נוצר (להריץ קודם את שלב products)",
  bad_number: "כמות או סכום שאינם מספר, או גדולים מהטווח של העמודה",
  superseded_by_sftp_row: "אותו יום, מחסן ומוצר קיימים גם בשורת SFTP; נשארה שורת ה-SFTP",
  day_owned_by_pipeline: "ליום הזה כבר יש מכירות מהצינור החדש; היום שייך לצינור",
  // סיכום יומי
  day_has_comax_report: "ליום הזה כבר יש דוח קומקס במסד החדש",
};

// ───────────────────────── עזר ─────────────────────────

export function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function round3(n) {
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

/** מספר מהמסד (numeric מגיע כמחרוזת). null כשאינו מספר סופי. */
export function toNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function text(value) {
  return value === null || value === undefined ? "" : String(value).trim();
}

/** תאריך תקין בטווח של core: 'YYYY-MM-DD' מ-2015 והלאה. */
export function isMigratableDate(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= MIN_DATE;
}

export function monthOf(date) {
  return typeof date === "string" && /^\d{4}-\d{2}/.test(date) ? date.slice(0, 7) : "(בלי תאריך)";
}

/** מונה סיבות דילוג, עם סכומים כשיש. */
export function createSkipCounter() {
  const map = new Map();
  return {
    add(reason, qty = 0, revenue = 0) {
      if (!(reason in SKIP_REASONS)) throw new Error(`unknown skip reason: ${reason}`);
      const entry = map.get(reason) ?? { reason, rows: 0, qty: 0, revenue: 0 };
      entry.rows += 1;
      entry.qty += qty;
      entry.revenue += revenue;
      map.set(reason, entry);
    },
    list() {
      return [...map.values()]
        .map((e) => ({ ...e, label: SKIP_REASONS[e.reason], qty: round3(e.qty), revenue: round2(e.revenue) }))
        .sort((a, b) => b.rows - a.rows);
    },
    total() {
      let rows = 0;
      for (const e of map.values()) rows += e.rows;
      return rows;
    },
  };
}

// ───────────────────────── מרחבי המזהים (7.1 סעיפים 1 ו-2) ─────────────────────────

/**
 * שורה עם source ריק הגיעה מה-SFTP ומחזיקה מזהים פנימיים (Store.txt / Prt.txt עמודה 1).
 * כל שורה אחרת (komax-* ודומיה) מחזיקה קוד קומקס וקוד מוצג.
 */
export function sourceSpace(source) {
  return text(source) === "" ? "internal" : "code";
}

/** stores: [{id, comax_code, comax_store_id, name}] */
export function buildStoreIndex(stores) {
  const byCode = new Map();
  const byInternal = new Map();
  const names = new Map();
  for (const s of stores) {
    byCode.set(Number(s.comax_code), s.id);
    if (s.comax_store_id !== null && s.comax_store_id !== undefined) byInternal.set(Number(s.comax_store_id), s.id);
    names.set(s.id, s.name);
  }
  return { byCode, byInternal, names };
}

/** מחזיר את מזהה המחסן במסד החדש, או null. לפי source בלבד: לעולם לא מנסים את המרחב השני. */
export function resolveStore(space, warehouseId, storeIndex) {
  const n = toNumber(warehouseId);
  if (n === null || !Number.isInteger(n)) return null;
  const id = space === "internal" ? storeIndex.byInternal.get(n) : storeIndex.byCode.get(n);
  return id === undefined ? null : id;
}

/** products: [{id, comax_item_id, item_code}] */
export function buildProductIndex(products) {
  const byInternal = new Map(); // comax_item_id → id
  const byCode = new Map(); // item_code → { comax: id[], legacy: id | null }
  for (const p of products) {
    if (p.comax_item_id !== null && p.comax_item_id !== undefined) byInternal.set(Number(p.comax_item_id), p.id);
    const code = text(p.item_code);
    if (code === "") continue;
    const entry = byCode.get(code) ?? { comax: [], legacy: null };
    if (p.comax_item_id !== null && p.comax_item_id !== undefined) entry.comax.push(p.id);
    else entry.legacy = p.id;
    byCode.set(code, entry);
  }
  return { byInternal, byCode };
}

/**
 * מוצר לפי מרחב המזהה.
 *   internal: המזהה הפנימי (core.products.comax_item_id).
 *   code:     הקוד המוצג. מוצר אחד מ-Prt עם הקוד הזה גובר על מוצר היסטורי בלי מזהה
 *             פנימי; כמה מוצרים מ-Prt עם אותו קוד = לא ניתן להכרעה.
 * מחזיר { id } | { missing: true } | { skip: reason }.
 */
export function resolveProduct(space, rawId, productIndex) {
  const key = text(rawId);
  if (key === "") return { skip: "bad_product_id" };
  if (space === "internal") {
    if (!/^\d{1,9}$/.test(key)) return { skip: "bad_product_id" };
    const id = productIndex.byInternal.get(Number(key));
    return id === undefined ? { missing: true } : { id };
  }
  const entry = productIndex.byCode.get(key);
  if (!entry) return { missing: true };
  if (entry.comax.length === 1) return { id: entry.comax[0] };
  if (entry.comax.length > 1) return { skip: "ambiguous_item_code" };
  return entry.legacy === null ? { missing: true } : { id: entry.legacy };
}

// ───────────────────────── מחסנים (7.2: warehouses_config → core.stores) ─────────────────────────

/**
 * שורה אחת לכל מחסן, לפי קוד קומקס (warehouses_config.id). מחסן שכבר רשום לא משתנה
 * בכלל: השם מגיע מ-Store.txt, והסיווג (kind, "נספר במלאי") הוא של בעל המערכת.
 * מחסן חדש נוצר לא מסווג; comax_store_id יושלם על ידי הצינור מ-Store.txt.
 */
export function planStores(legacyWarehouses, existingStores) {
  const existing = new Set(existingStores.map((s) => Number(s.comax_code)));
  const inserts = [];
  const skipped = createSkipCounter();
  let alreadyThere = 0;
  for (const w of legacyWarehouses) {
    const code = toNumber(w.id);
    if (code === null || !Number.isInteger(code)) {
      skipped.add("store_no_code");
      continue;
    }
    if (existing.has(code)) {
      alreadyThere += 1;
      continue;
    }
    const name = text(w.name);
    if (name === "") {
      skipped.add("store_no_name");
      continue;
    }
    existing.add(code);
    inserts.push({ comax_code: code, name });
  }
  return { inserts, alreadyThere, skipped };
}

// ───────────────────────── עובדים (7.2: agents → core.employees) ─────────────────────────

/**
 * agents.comax_id הוא מספר הסוכן המוצג (comax_agent_code). עובד שכבר רשום עם אותו
 * מספר לא משתנה בכלל (שם, תפקיד, סניף ופעיל הם של בעל המערכת). עובד חדש נוצר עם
 * זהות בלבד; תפקיד וסניף נשארים בברירת המחדל, כי סעיף 7 לא קובע להם מיפוי.
 */
export function planEmployees(legacyAgents, existingEmployees) {
  const existing = new Set();
  for (const e of existingEmployees) if (text(e.comax_agent_code) !== "") existing.add(text(e.comax_agent_code));
  const seen = new Set();
  const inserts = [];
  const skipped = createSkipCounter();
  let alreadyThere = 0;
  for (const a of legacyAgents) {
    const code = text(a.comax_id);
    if (code === "") {
      skipped.add("agent_no_code");
      continue;
    }
    if (seen.has(code)) {
      skipped.add("agent_duplicate_code");
      continue;
    }
    seen.add(code);
    if (existing.has(code)) {
      alreadyThere += 1;
      continue;
    }
    const fullName = text(a.full_name);
    if (fullName === "") {
      skipped.add("agent_no_name");
      continue;
    }
    inserts.push({
      comax_agent_code: code,
      full_name: fullName,
      is_active: a.is_active !== false,
      hired_on: isMigratableDate(a.hire_date) ? a.hire_date : null,
    });
  }
  return { inserts, alreadyThere, skipped };
}

// ───────────────────────── מכירות: בדיקת שורה ─────────────────────────

const MAX_QTY = 1e11; // numeric(14,3)
const MAX_REVENUE = 1e12; // numeric(14,2)

/**
 * בדיקות שאינן תלויות במוצר: תאריך, מחסן ומספרים.
 * מחזיר { ok: { date, space, storeId, qty, revenue } } או { skip, qty, revenue }.
 */
export function checkSaleRow(row, storeIndex) {
  const qty = toNumber(row.qty);
  const revenue = toNumber(row.total_amount);
  const amounts = { qty: qty ?? 0, revenue: revenue ?? 0 };
  if (!isMigratableDate(row.sale_date)) return { skip: "date_out_of_range", ...amounts };
  const space = sourceSpace(row.source);
  if (row.warehouse_id === null || row.warehouse_id === undefined) return { skip: "no_store", ...amounts };
  const storeId = resolveStore(space, row.warehouse_id, storeIndex);
  if (storeId === null) {
    return { skip: space === "internal" ? "unknown_store_internal" : "unknown_store_code", ...amounts };
  }
  if (qty === null || revenue === null || Math.abs(qty) >= MAX_QTY || Math.abs(revenue) >= MAX_REVENUE) {
    return { skip: "bad_number", qty: 0, revenue: 0 };
  }
  return { ok: { date: row.sale_date, space, storeId, qty, revenue } };
}

// ───────────────────────── מוצרים (7.2: products → core.products; 7.1 סעיף 2) ─────────────────────────

/**
 * אילו מוצרים צריך ליצור כדי שכל שורת מכירה תקינה תמצא מוצר.
 *
 * products.comax_id במסד הישן מערבב מזהה פנימי וקוד מוצג, והטבלה עצמה לא אומרת מי מהם.
 * מה שמכריע הוא ה-source של שורת המכירה (7.1 סעיף 2). לכן:
 *   שורת komax-* שהקוד שלה אינו ב-Prt  → מוצר לפי item_code בלבד (7.2, "9,816 שורות").
 *   שורת SFTP שהמזהה הפנימי שלה אינו ב-Prt → מוצר לפי comax_item_id, באותו מפתח שהצינור
 *                                          כותב, כך ש-Prt.txt ישלים אותו ולא ייצור כפיל.
 * שורות שנפסלו (תאריך, מחסן, מספרים) לא יוצרות מוצר: כך הזבל של 7.1 סעיף 3 לא נכנס לקטלוג.
 * רק זהות עוברת (קוד ושם). השם: מהשורה האחרונה במכירות, אחריו מ-products הישנה, אחריו הקוד עצמו.
 *
 * מוחזר גם סיווג של שורות products הישנה, לדוח.
 */
export function planProducts(salesRows, legacyProducts, storeIndex, productIndex) {
  const legacyNames = new Map();
  for (const p of legacyProducts) {
    const key = text(p.comax_id);
    if (key !== "" && text(p.name) !== "" && !legacyNames.has(key)) legacyNames.set(key, text(p.name));
  }

  const wanted = new Map(); // `${space}|${key}` → { space, key, name, lastDate }
  for (const row of salesRows) {
    const checked = checkSaleRow(row, storeIndex);
    if (!checked.ok) continue;
    const { space } = checked.ok;
    const resolved = resolveProduct(space, row.product_comax_id, productIndex);
    if (!resolved.missing) continue;
    const key = text(row.product_comax_id);
    const id = `${space}|${key}`;
    const name = text(row.product_name);
    const prev = wanted.get(id);
    if (!prev) wanted.set(id, { space, key, name, lastDate: name === "" ? "" : row.sale_date });
    else if (name !== "" && row.sale_date >= prev.lastDate) {
      prev.name = name;
      prev.lastDate = row.sale_date;
    }
  }

  const inserts = [];
  const createdKeys = new Set();
  for (const w of wanted.values()) {
    const name = w.name !== "" ? w.name : (legacyNames.get(w.key) ?? w.key);
    createdKeys.add(w.key);
    if (w.space === "internal") inserts.push({ comax_item_id: Number(w.key), item_code: null, name });
    else inserts.push({ comax_item_id: null, item_code: w.key, name });
  }

  // סיווג שורות products הישנה (לדוח בלבד).
  const classification = { matchedByCode: 0, matchedByInternalId: 0, createdFromSales: 0 };
  const skipped = createSkipCounter();
  for (const p of legacyProducts) {
    const key = text(p.comax_id);
    if (key === "") {
      skipped.add("product_no_code");
      continue;
    }
    const byCode = resolveProduct("code", key, productIndex);
    if (byCode.id !== undefined) classification.matchedByCode += 1;
    else if (byCode.skip === "ambiguous_item_code") skipped.add("product_ambiguous_code");
    else if (resolveProduct("internal", key, productIndex).id !== undefined) classification.matchedByInternalId += 1;
    else if (createdKeys.has(key)) classification.createdFromSales += 1;
    else skipped.add("product_no_sales_unknown_space");
  }

  return { inserts, classification, skipped };
}

// ───────────────────────── מכירות (7.2: item_daily_sales → core.sales_daily) ─────────────────────────

function addTo(map, key, qty, revenue, rows = 1) {
  const entry = map.get(key) ?? { rows: 0, qty: 0, revenue: 0 };
  entry.rows += rows;
  entry.qty += qty;
  entry.revenue += revenue;
  map.set(key, entry);
}

/**
 * item_daily_sales → שורות core.sales_daily עם origin = 'legacy'. cost נשאר ריק (7.2).
 *
 * ctx.pipelineDays: ימים שכבר יש בהם שורות שאינן 'legacy' במסד החדש. הצינור מחליף יום
 * שלם, ולכן יום כזה שייך לו ושום שורה ישנה לא נכנסת אליו.
 *
 * שתי שורות ישנות שמגיעות לאותו מפתח (יום, מחסן, מוצר):
 *   מאותו מרחב  → מסוכמות (כמו בצינור).
 *   SFTP ו-komax → נשארת שורת ה-SFTP בלבד. חיבור שלהן היה סופר את אותה מכירה פעמיים.
 */
export function planSales(salesRows, ctx) {
  const skipped = createSkipCounter();
  const bySource = new Map(); // source → { rows, migrated, skipped }
  const skippedByMonth = new Map();
  const legacyByStoreMonth = new Map(); // `${storeId|unknown}|${month}`
  const agg = new Map(); // key → { date, storeId, productId, internal: {qty,revenue,rows}|null, code: ... }
  const daysBySpace = { internal: new Set(), code: new Set() };

  const sourceEntry = (source) => {
    const label = text(source) === "" ? "(ריק: SFTP)" : text(source);
    let entry = bySource.get(label);
    if (!entry) {
      entry = { source: label, rows: 0, migrated: 0, skipped: 0 };
      bySource.set(label, entry);
    }
    return entry;
  };
  const skip = (row, reason, qty, revenue, src) => {
    skipped.add(reason, qty, revenue);
    src.skipped += 1;
    addTo(skippedByMonth, monthOf(row.sale_date), qty, revenue);
  };

  for (const row of salesRows) {
    const src = sourceEntry(row.source);
    src.rows += 1;
    const checked = checkSaleRow(row, ctx.storeIndex);
    const storeLabel = checked.ok ? checked.ok.storeId : "unknown";
    addTo(
      legacyByStoreMonth,
      `${storeLabel}|${monthOf(row.sale_date)}`,
      checked.ok ? checked.ok.qty : checked.qty,
      checked.ok ? checked.ok.revenue : checked.revenue,
    );
    if (!checked.ok) {
      skip(row, checked.skip, checked.qty, checked.revenue, src);
      continue;
    }
    const { date, space, storeId, qty, revenue } = checked.ok;
    if (ctx.pipelineDays.has(date)) {
      skip(row, "day_owned_by_pipeline", qty, revenue, src);
      continue;
    }
    const product = resolveProduct(space, row.product_comax_id, ctx.productIndex);
    if (product.id === undefined) {
      skip(row, product.skip ?? "product_missing", qty, revenue, src);
      continue;
    }
    daysBySpace[space].add(date);
    const key = `${date}|${storeId}|${product.id}`;
    let entry = agg.get(key);
    if (!entry) {
      entry = { date, storeId, productId: product.id, internal: null, code: null };
      agg.set(key, entry);
    }
    const bucket = entry[space] ?? { qty: 0, revenue: 0, rows: [] };
    bucket.qty += qty;
    bucket.revenue += revenue;
    bucket.rows.push({ row, src, qty, revenue });
    entry[space] = bucket;
  }

  const rows = [];
  let mergedRows = 0;
  for (const entry of agg.values()) {
    const kept = entry.internal ?? entry.code;
    if (entry.internal && entry.code) {
      for (const r of entry.code.rows) skip(r.row, "superseded_by_sftp_row", r.qty, r.revenue, r.src);
    }
    for (const r of kept.rows) r.src.migrated += 1;
    mergedRows += kept.rows.length - 1;
    rows.push({
      sale_date: entry.date,
      store_id: entry.storeId,
      product_id: entry.productId,
      qty: round3(kept.qty),
      revenue: round2(kept.revenue),
    });
  }

  let overlapDays = 0;
  for (const day of daysBySpace.internal) if (daysBySpace.code.has(day)) overlapDays += 1;

  return {
    rows,
    legacyRows: salesRows.length,
    migratedSourceRows: salesRows.length - skipped.total(),
    mergedRows,
    overlapDays,
    skipped,
    skippedByMonth,
    legacyByStoreMonth,
    bySource: [...bySource.values()].sort((a, b) => a.source.localeCompare(b.source)),
  };
}

/** סיכום שורות יעד לפי חודש ולפי מחסן וחודש. */
export function summarizeTargetRows(rows) {
  const byMonth = new Map();
  const byStoreMonth = new Map();
  for (const r of rows) {
    const month = monthOf(r.sale_date);
    addTo(byMonth, month, r.qty, r.revenue);
    addTo(byStoreMonth, `${r.store_id}|${month}`, r.qty, r.revenue);
  }
  return { byMonth, byStoreMonth };
}

// ───────────────────────── סיכום יומי (7.2: daily_sales → core.sales_day_reported) ─────────────────────────

/**
 * שורה שמקורה SFTP (source מתחיל ב-"sftp:") עוברת עם מחזור בלי רווח: הרווח שם לא נמדד.
 * כל שורה אחרת היא דוח קומקס ועוברת עם הרווח. תאריך לפני 2015 לא עובר.
 * יום שכבר יש לו דוח קומקס במסד החדש (origin שאינו 'legacy') לא נדרס.
 */
export function planReported(dailyRows, existingReportDates) {
  const skipped = createSkipCounter();
  const rows = [];
  let withProfit = 0;
  let withoutProfit = 0;
  for (const d of dailyRows) {
    const revenue = toNumber(d.total_revenue);
    if (!isMigratableDate(d.sale_date)) {
      skipped.add("date_out_of_range", 0, revenue ?? 0);
      continue;
    }
    if (revenue === null || Math.abs(revenue) >= MAX_REVENUE) {
      skipped.add("bad_number");
      continue;
    }
    if (existingReportDates.has(d.sale_date)) {
      skipped.add("day_has_comax_report", 0, revenue);
      continue;
    }
    const fromSftp = text(d.source).startsWith("sftp:");
    const profit = fromSftp ? null : toNumber(d.total_profit);
    const qty = toNumber(d.qty);
    if (profit === null) withoutProfit += 1;
    else withProfit += 1;
    rows.push({
      sale_date: d.sale_date,
      revenue: round2(revenue),
      profit: profit === null ? null : round2(profit),
      qty: qty === null ? null : round3(qty),
      source_ref: text(d.source) === "" ? null : text(d.source),
    });
  }
  return { rows, legacyRows: dailyRows.length, withProfit, withoutProfit, skipped };
}
