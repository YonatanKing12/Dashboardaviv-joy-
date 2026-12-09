/**
 * מלאי סלקום: פענוח קובץ המלאי שמועלה ידנית, ויתרה משוערת.
 *
 * מבנה הקובץ, לפי המפענח הישן (lib/cellcom/parse-stock-xls.ts):
 * - דוח "שווי מלאי" של קומקס. הסיומת ‎.xls אבל התוכן הוא טבלת HTML בקידוד UTF-16LE.
 * - שורה ראשונה: שורת סינון, ובה "נכון לתאריך: 12:00 27/08/2026 , מחסנים: 107,106".
 * - שורת כותרות, שורות פריט, שורות סיכום ביניים (בלי מק"ט ובלי שם), ושורת סה"כ.
 * - שני מבנים של שורת פריט: 10 תאים (קוד ספק, שם ספק, מחסן, שם מחסן, מק"ט, שם פריט, כמות,
 *   מחיר, שווי, אחוז) או 8 תאים (אותו דבר בלי שני תאי הספק).
 * - שורת פריט מזוהה לפי מספר מחסן, מק"ט ושם פריט. כל השאר מדולג.
 * - הסה"כ מחושב תמיד מהשורות ולא נקרא משורת הסיכום (בישן שורת הסיכום הוזזה בקובץ
 *   שנשמר מחדש, ושווי המלאי יצא שגוי).
 *
 * בנוסף נתמך CSV עם שורת כותרות (מחסן, מק"ט או פריט, שם פריט, כמות, מחיר), לקובץ שנשמר מאקסל.
 * קובץ xlsx מומר לטקסט מופרד בטאבים לפני שהוא מגיע לכאן (lib/excel.ts, בפעולת השרת),
 * ונקרא באותו מסלול של CSV. קובץ ‎.xls בינארי ישן נדחה שם, עם בקשה לשמור כ-xlsx.
 *
 * יתרה משוערת (מיפוי 04 §3.10, lib/cellcom/get-stock-status.ts):
 * - יתרה = הכמות בצילום האחרון פחות המכירות הפעילות שנרשמו אחרי תאריך הצילום.
 *   מכירה מיום הצילום עצמו אינה מופחתת: הצילום כבר כולל אותה.
 * - מכירה בלי דגם מזוהה ("אחר") אינה מפחיתה מלאי, ונספרת בנפרד.
 * - המלאי רשום על מחסן סלקום, והמכירה על הסניף. מחסן סלקום משויך לסניף האם שלו.
 */

export type ParsedStockItem = {
  /** קוד המחסן בקומקס. */
  warehouseCode: number;
  warehouseName: string;
  sku: string;
  itemName: string;
  qty: number;
  unitPrice: number;
};

export type ParsedStock = {
  /** תאריך הדוח מתוך הקובץ, או null כשאין (CSV בלי עמודת תאריך). */
  snapshotDate: string | null;
  items: ParsedStockItem[];
  totalQty: number;
  totalValue: number;
  /** שורות שנראו כמו פריט אבל לא נקלטו (כמות או מחיר לא תקינים). */
  skippedRows: number;
};

export type StockParseResult = { ok: true; stock: ParsedStock } | { ok: false; message: string };

// ───────────────────────── קידוד ─────────────────────────

export type DecodeResult = { ok: true; text: string } | { ok: false; message: string };

/** ממיר את בתי הקובץ לטקסט. מזהה UTF-16LE (הדוח של קומקס), UTF-8, ועברית של חלונות (CSV מאקסל). */
export function decodeStockBytes(bytes: Uint8Array): DecodeResult {
  if (bytes.length === 0) return { ok: false, message: "הקובץ ריק" };
  const [b0, b1, b2, b3] = bytes;
  if (b0 === 0x50 && b1 === 0x4b) {
    return { ok: false, message: "זה קובץ אקסל (xlsx). המערכת קוראת את הדוח כפי שיורד מקומקס, או קובץ CSV. באקסל: שמירה בשם, סוג CSV" };
  }
  if (b0 === 0xd0 && b1 === 0xcf && b2 === 0x11 && b3 === 0xe0) {
    return { ok: false, message: "הקובץ נשמר מחדש באקסל ואי אפשר לקרוא אותו. צריך להעלות את הדוח כפי שירד מקומקס, או לשמור אותו כ-CSV" };
  }
  if (b0 === 0xff && b1 === 0xfe) return { ok: true, text: new TextDecoder("utf-16le").decode(bytes.subarray(2)) };

  // UTF-16LE בלי BOM: בטקסט לטיני כל בית שני הוא אפס.
  const sample = bytes.subarray(0, Math.min(bytes.length, 400));
  let zeros = 0;
  for (let i = 1; i < sample.length; i += 2) if (sample[i] === 0) zeros++;
  if (sample.length >= 8 && zeros > sample.length / 8) {
    return { ok: true, text: new TextDecoder("utf-16le").decode(bytes) };
  }

  try {
    return { ok: true, text: new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^﻿/, "") };
  } catch {
    try {
      return { ok: true, text: new TextDecoder("windows-1255").decode(bytes) };
    } catch {
      return { ok: false, message: "לא הצלחנו לקרוא את הקובץ. כדאי לשמור אותו כ-CSV בקידוד UTF-8" };
    }
  }
}

// ───────────────────────── עזרים ─────────────────────────

function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/** "3,861.02" למספר, או null. */
function toNumber(raw: string): number | null {
  const cleaned = raw.replace(/[,₪\s]/g, "");
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

/** "27/08/2026" או "27.8.2026" או "2026-08-27" לתאריך ISO. */
export function parseReportDate(text: string): string | null {
  const iso = text.match(/(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const m = text.match(/(\d{1,2})[/.](\d{1,2})[/.](\d{4})/);
  if (!m || !m[1] || !m[2] || !m[3]) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  return `${m[3]}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function finish(snapshotDate: string | null, items: ParsedStockItem[], skippedRows: number): StockParseResult {
  if (items.length === 0) {
    return { ok: false, message: "לא נמצאו שורות מלאי בקובץ. האם זה דוח שווי מלאי מקומקס?" };
  }
  let totalQty = 0;
  let totalValue = 0;
  for (const item of items) {
    totalQty += item.qty;
    totalValue += item.qty * item.unitPrice;
  }
  return {
    ok: true,
    stock: { snapshotDate, items, totalQty, totalValue: Math.round(totalValue * 100) / 100, skippedRows },
  };
}

function toItem(cells: { warehouse: string; warehouseName: string; sku: string; name: string; qty: string; price: string }):
  | ParsedStockItem
  | "skip"
  | "bad" {
  const sku = cells.sku.trim();
  const itemName = cells.name.trim();
  if (!sku || !itemName) return "skip";
  const warehouseCode = toNumber(cells.warehouse);
  if (warehouseCode === null || !Number.isInteger(warehouseCode)) return "skip";
  const qty = toNumber(cells.qty);
  const unitPrice = toNumber(cells.price);
  if (qty === null || unitPrice === null || unitPrice < 0) return "bad";
  return { warehouseCode, warehouseName: cells.warehouseName.trim(), sku, itemName, qty: Math.round(qty), unitPrice };
}

// ───────────────────────── HTML של קומקס ─────────────────────────

function parseHtml(html: string): StockParseResult {
  const rows: string[][] = [];
  const rowPattern = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowPattern.exec(html)) !== null) {
    const cells: string[] = [];
    const cellPattern = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let cellMatch: RegExpExecArray | null;
    while ((cellMatch = cellPattern.exec(rowMatch[1] ?? "")) !== null) cells.push(stripTags(cellMatch[1] ?? ""));
    rows.push(cells);
  }
  if (rows.length < 3) return { ok: false, message: "בקובץ יש פחות משלוש שורות. זה לא נראה כמו דוח מלאי מקומקס" };

  const snapshotDate = parseReportDate((rows[0] ?? []).join(" "));
  const items: ParsedStockItem[] = [];
  let skipped = 0;
  for (const cells of rows.slice(1)) {
    if (cells.length < 8) continue;
    const o = cells.length >= 10 ? 2 : 0;
    const item = toItem({
      warehouse: cells[o] ?? "",
      warehouseName: cells[o + 1] ?? "",
      sku: cells[o + 2] ?? "",
      name: cells[o + 3] ?? "",
      qty: cells[o + 4] ?? "",
      price: cells[o + 5] ?? "",
    });
    if (item === "bad") skipped++;
    else if (item !== "skip") items.push(item);
  }
  return finish(snapshotDate, items, skipped);
}

// ───────────────────────── CSV ─────────────────────────

/** מפצל שורת CSV, כולל שדות במירכאות. */
export function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let current = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else current += ch;
    } else if (ch === '"' && current === "") quoted = true;
    else if (ch === delimiter) {
      out.push(current.trim());
      current = "";
    } else current += ch;
  }
  out.push(current.trim());
  return out;
}

const CSV_HEADERS: Record<"warehouse" | "warehouseName" | "sku" | "name" | "qty" | "price" | "date", string[]> = {
  warehouse: ["מחסן", "מס מחסן", "מספר מחסן", "קוד מחסן", "warehouse"],
  warehouseName: ["שם מחסן", "warehouse name"],
  sku: ['מק"ט', "מקט", "מק״ט", "פריט", "קוד פריט", "sku"],
  name: ["שם פריט", "תיאור", "תאור פריט", "שם", "item", "name"],
  qty: ["כמות", "יתרה", "qty"],
  price: ["מחיר", "מחיר יחידה", "עלות", "price"],
  date: ["תאריך", "date"],
};

function parseCsv(text: string): StockParseResult {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  if (lines.length < 2) return { ok: false, message: "בקובץ אין שורות נתונים" };

  const first = lines[0] ?? "";
  const delimiter = [",", ";", "\t"].reduce((best, d) => (first.split(d).length > first.split(best).length ? d : best), ",");

  // שורת הכותרות היא הראשונה שיש בה גם כמות וגם שם פריט; מעליה ייתכן טקסט חופשי עם התאריך.
  let headerIndex = -1;
  let columns: Partial<Record<keyof typeof CSV_HEADERS, number>> = {};
  for (let i = 0; i < Math.min(lines.length, 6); i++) {
    const cells = splitCsvLine(lines[i] ?? "", delimiter).map((c) => c.toLowerCase());
    const found: Partial<Record<keyof typeof CSV_HEADERS, number>> = {};
    for (const key of Object.keys(CSV_HEADERS) as Array<keyof typeof CSV_HEADERS>) {
      const index = cells.findIndex((cell) => CSV_HEADERS[key].includes(cell));
      if (index !== -1) found[key] = index;
    }
    if (found.qty !== undefined && found.name !== undefined) {
      headerIndex = i;
      columns = found;
      break;
    }
  }
  const missing: string[] = [];
  if (headerIndex === -1) {
    return { ok: false, message: "לא נמצאה שורת כותרות. הקובץ צריך עמודות: מחסן, מק\"ט, שם פריט, כמות, מחיר" };
  }
  if (columns.warehouse === undefined) missing.push("מחסן");
  if (columns.sku === undefined) missing.push('מק"ט');
  if (columns.price === undefined) missing.push("מחיר");
  if (missing.length > 0) return { ok: false, message: `חסרות בקובץ העמודות: ${missing.join(", ")}` };

  let snapshotDate = parseReportDate(lines.slice(0, headerIndex).join(" "));
  const items: ParsedStockItem[] = [];
  let skipped = 0;
  const at = (cells: string[], index: number | undefined) => (index === undefined ? "" : (cells[index] ?? ""));
  for (const line of lines.slice(headerIndex + 1)) {
    const cells = splitCsvLine(line, delimiter);
    if (!snapshotDate && columns.date !== undefined) snapshotDate = parseReportDate(at(cells, columns.date));
    const item = toItem({
      warehouse: at(cells, columns.warehouse),
      warehouseName: at(cells, columns.warehouseName),
      sku: at(cells, columns.sku),
      name: at(cells, columns.name),
      qty: at(cells, columns.qty),
      price: at(cells, columns.price),
    });
    if (item === "bad") skipped++;
    else if (item !== "skip") items.push(item);
  }
  return finish(snapshotDate, items, skipped);
}

/** מפענח את תוכן קובץ המלאי: דוח קומקס (טבלת HTML) או CSV. */
export function parseStockText(text: string): StockParseResult {
  if (text.trim() === "") return { ok: false, message: "הקובץ ריק" };
  return /<tr[\s>]/i.test(text) ? parseHtml(text) : parseCsv(text);
}

// ───────────────────────── יתרה משוערת ─────────────────────────

export type StockLine = {
  /** המחסן שהמלאי רשום עליו. */
  store_id: number;
  model_key: string | null;
  item_name: string;
  qty: number;
  unit_price: number;
};

/** מכירה פעילה שנרשמה אחרי תאריך הצילום. */
/**
 * מכירות מאז הצילום, לפי מחסן ודגם: שורה של app.cellcom_sales_since_snapshot, שהמסד כבר ספר
 * (units). בלי units השורה היא מכירה אחת.
 */
export type SaleSince = { store_id: number; model_key: string | null; units?: number };

export type StockByStore = { storeId: number; qty: number; sold: number; estimated: number };

export type StockModelRow = {
  /** מפתח הדגם, או שם הפריט כשהדגם לא זוהה. */
  id: string;
  modelKey: string | null;
  /** שם הפריט כפי שהופיע בקובץ. */
  itemName: string;
  qty: number;
  sold: number;
  estimated: number;
  /** שווי היתרה המשוערת לפי מחיר היחידה בקובץ. */
  estimatedValue: number;
  byStore: StockByStore[];
};

export type StockSummary = {
  rows: StockModelRow[];
  totalQty: number;
  totalSold: number;
  totalEstimated: number;
  totalEstimatedValue: number;
  /** שורות בקובץ שהדגם שלהן לא זוהה: מכירות לא יופחתו מהן. */
  unmatchedItems: number;
  /** מכירות בלי דגם ("אחר"): לא הופחתו. */
  salesWithoutModel: number;
  /** מכירות של דגם מזוהה שלא נמצא לו מלאי באותו סניף. */
  salesNotInStock: number;
  /** יש דגם וסניף שנמכר בהם יותר ממה שהיה בצילום: סימן שהצילום ישן או שחסרה קליטה. */
  hasNegative: boolean;
};

/**
 * מלאי לפי דגם וסניף, עם הפחתת המכירות שנרשמו מאז הצילום.
 * `branchOf`: לאיזה סניף שייך כל מחסן (מחסן סלקום לסניף האם שלו). מחסן שלא במפה נחשב לסניף בפני עצמו.
 */
export function summarizeStock(
  lines: readonly StockLine[],
  salesSince: readonly SaleSince[],
  branchOf: ReadonlyMap<number, number> = new Map(),
): StockSummary {
  type Cell = { qty: number; value: number; sold: number };
  const models = new Map<string, { modelKey: string | null; itemName: string; cells: Map<number, Cell> }>();
  let unmatchedItems = 0;

  for (const line of lines) {
    if (line.model_key === null) unmatchedItems++;
    const id = line.model_key ?? `name:${line.item_name}`;
    const branch = branchOf.get(line.store_id) ?? line.store_id;
    let model = models.get(id);
    if (!model) {
      model = { modelKey: line.model_key, itemName: line.item_name, cells: new Map() };
      models.set(id, model);
    }
    const cell = model.cells.get(branch) ?? { qty: 0, value: 0, sold: 0 };
    cell.qty += line.qty;
    cell.value += line.qty * line.unit_price;
    model.cells.set(branch, cell);
  }

  let salesWithoutModel = 0;
  let salesNotInStock = 0;
  for (const sale of salesSince) {
    const units = sale.units ?? 1;
    if (units <= 0) continue;
    if (sale.model_key === null) {
      salesWithoutModel += units;
      continue;
    }
    const cell = models.get(sale.model_key)?.cells.get(branchOf.get(sale.store_id) ?? sale.store_id);
    if (!cell) {
      salesNotInStock += units;
      continue;
    }
    cell.sold += units;
  }

  const rows: StockModelRow[] = [];
  let totalQty = 0;
  let totalSold = 0;
  let totalValue = 0;
  let hasNegative = false;
  for (const [id, model] of models) {
    let qty = 0;
    let sold = 0;
    let value = 0;
    const byStore: StockByStore[] = [];
    for (const [storeId, cell] of model.cells) {
      const estimated = cell.qty - cell.sold;
      if (estimated < 0) hasNegative = true;
      const unit = cell.qty !== 0 ? cell.value / cell.qty : 0;
      qty += cell.qty;
      sold += cell.sold;
      value += estimated * unit;
      byStore.push({ storeId, qty: cell.qty, sold: cell.sold, estimated });
    }
    byStore.sort((a, b) => a.storeId - b.storeId);
    rows.push({
      id,
      modelKey: model.modelKey,
      itemName: model.itemName,
      qty,
      sold,
      estimated: qty - sold,
      estimatedValue: Math.round(value * 100) / 100,
      byStore,
    });
    totalQty += qty;
    totalSold += sold;
    totalValue += value;
  }
  rows.sort((a, b) => b.estimated - a.estimated || a.itemName.localeCompare(b.itemName, "he"));

  return {
    rows,
    totalQty,
    totalSold,
    totalEstimated: totalQty - totalSold,
    totalEstimatedValue: Math.round(totalValue * 100) / 100,
    unmatchedItems,
    salesWithoutModel,
    salesNotInStock,
    hasNegative,
  };
}

/** כמה ימים עברו מתאריך הצילום. */
export function daysSince(isoDate: string, today: string): number {
  const a = new Date(`${isoDate}T00:00:00Z`).getTime();
  const b = new Date(`${today}T00:00:00Z`).getTime();
  return Math.max(0, Math.round((b - a) / 86_400_000));
}

// ───────────────────────── שמירה ─────────────────────────

/** שורה אחת ב-p_items של app.save_cellcom_stock_snapshot. */
export type SnapshotItem = {
  store_id: number;
  sku: string;
  item_name: string;
  model_key: string | null;
  qty: number;
  unit_price: number;
};

/**
 * הפרמטרים של app.save_cellcom_stock_snapshot (0023_cellcom.sql), שכותבת את הצילום ואת
 * כל שורותיו יחד. השמות חייבים להיות זהים לאלה שב-SQL; הבדיקה משווה מול קובץ ההגירה.
 * סך הכמות והשווי אינם שליליים (אילוץ בטבלה), גם אם בקובץ יש שורות שליליות.
 */
export function stockSnapshotArgs(input: {
  snapshotDate: string;
  sourceFile: string;
  sourceHash: string;
  totalQty: number;
  totalValue: number;
  items: readonly SnapshotItem[];
}) {
  return {
    p_snapshot_date: input.snapshotDate,
    p_source_file: input.sourceFile,
    p_source_hash: input.sourceHash,
    p_total_qty: Math.max(0, Math.round(input.totalQty)),
    p_total_value: Math.max(0, Math.round(input.totalValue * 100) / 100),
    p_items: input.items.map((item) => ({
      store_id: item.store_id,
      sku: item.sku,
      item_name: item.item_name,
      model_key: item.model_key,
      qty: item.qty,
      unit_price: item.unit_price,
    })),
  };
}
