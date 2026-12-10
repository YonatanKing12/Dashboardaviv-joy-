/**
 * מעבר משורות מפוענחות (מזהים של קומקס) לשורות core (מזהים של המסד).
 * הכול כאן טהור: המפות נטענות מהמסד על ידי הכותב ומועברות פנימה.
 *
 * הכללים:
 *   מחסן     המספר בקובצי המכירות הוא המספר הפנימי מ-Store.txt, והוא מתורגם דרך
 *            core.stores.comax_store_id בלבד (כלל 9 ב-07_docs_knowledge.md, קריטי).
 *            הישן תרגם אותו מול Snif.txt וכתב מכירות לסניף הלא נכון. כאן שורה עם
 *            מחסן שאינו במפה נדחית ונרשמת כשגיאה; היא לעולם לא נכתבת למחסן אחר.
 *   מיפוי    מיפוי מחסן קיים (קוד קומקס ↔ מספר פנימי) אינו משתנה מעצמו. אם Store.txt
 *            סותר את מה שכבר רשום, השורה נדחית ובעל המערכת מחליט.
 *   עלות     עלות יחידה נבחרת כמו core.unit_cost_on: ממוצע נע, אחריו קנייה אחרונה,
 *            אחריו מחירון ספק; בכל סוג, המחיר האחרון שבתוקף ביום המכירה. כשאין
 *            עלות ידועה, cost נשאר ריק. ריק אינו אפס (DATA_MODEL סעיף 5).
 *   תאריך    שורה שהתאריך שלה שונה מתאריך הקובץ נדחית (row-policy).
 *   עובדים   שם ושיוך של עובד קיים אינם נדרסים: בעל המערכת עורך אותם במסך ההגדרות.
 *            הצינור משלים רק את המזהים של קומקס, ויוצר עובדים חדשים.
 */
import { addDays, israelDate } from "./dates";
import { belongsToFileDate, isPseudoItemCode } from "./row-policy";
import { round2, round3, round4 } from "./text";
import type {
  AgentRow,
  CostKind,
  DailyBuyRow,
  DailySaleRow,
  KupaHeaderRow,
  KupaLineRow,
  ParseIssue,
  PriceListItemRow,
  ProductCostCoreRow,
  ProductRow,
  ProductSupplierCoreRow,
  ProductSupplierRow,
  ReceiptDocCore,
  ReceiptLineRow,
  SaleLineCoreRow,
  SalesDailyCoreRow,
  StockBalanceRow,
  StockDailyCoreRow,
  StoreRow,
  SupplierReturnHeaderRow,
  SupplierReturnLineRow,
  SupplierRow,
  TransferCoreRow,
  TransferHeaderRow,
  TransferLineRow,
  UnitCost,
} from "./types";

type IdMap = ReadonlyMap<number, number>;

// ───────────────────────── עלות ─────────────────────────

export type ProductCostRow = { productId: number; kind: CostKind; validFrom: string; unitCost: number };

const COST_PRIORITY: Record<CostKind, number> = { moving_avg: 1, last_purchase: 2, supplier_list: 3 };

/** עלות היחידה של מוצר אחד בתאריך נתון, מתוך כל שורות העלות שלו. null = לא ידועה. */
export function pickUnitCost(costs: readonly ProductCostRow[], onDate: string): UnitCost | null {
  let best: ProductCostRow | null = null;
  for (const c of costs) {
    if (c.validFrom > onDate) continue;
    if (
      best === null ||
      COST_PRIORITY[c.kind] < COST_PRIORITY[best.kind] ||
      (c.kind === best.kind && c.validFrom > best.validFrom)
    ) {
      best = c;
    }
  }
  return best ? { unitCost: best.unitCost, kind: best.kind } : null;
}

/** מפה ממוצר לעלות היחידה שלו בתאריך נתון. מוצר בלי עלות לא מופיע במפה. */
export function unitCostsOn(costs: readonly ProductCostRow[], onDate: string): Map<number, UnitCost> {
  const byProduct = new Map<number, ProductCostRow[]>();
  for (const c of costs) {
    const list = byProduct.get(c.productId);
    if (list) list.push(c);
    else byProduct.set(c.productId, [c]);
  }
  const out = new Map<number, UnitCost>();
  for (const [productId, list] of byProduct) {
    const picked = pickUnitCost(list, onDate);
    if (picked) out.set(productId, picked);
  }
  return out;
}

/**
 * המחירון "קנייה אחרונה" → שורות ל-core.product_costs (סוג last_purchase), ליום הקובץ.
 *
 *   - שורה שהתאריך שלה אינו תאריך הקובץ נדחית: בכל הקבצים שנבדקו התאריך זהה, וקובץ
 *     שאינו כזה אינו הקובץ שהמבנה שלו אומת.
 *   - מחיר אפס אינו עלות (אפס במחירון פירושו שאין מחיר). השורה נספרת ואינה נכתבת.
 *   - פריט שאינו במוצרים נספר ואינו נכתב. לא נוצר לו מוצר זמני: עלות בלי מכירה ובלי
 *     כרטיס פריט אינה משמשת דבר.
 */
export function resolveLastPurchaseCosts(
  rows: readonly PriceListItemRow[],
  ctx: { fileDate: string; productIds: IdMap },
): ResolvedRows<ProductCostCoreRow> & { zeroPrices: number; unknownItems: number } {
  const out: ProductCostCoreRow[] = [];
  const issues: ParseIssue[] = [];
  const unknown: number[] = [];
  let zeroPrices = 0;
  for (const row of rows) {
    if (row.priceDate !== ctx.fileDate) {
      issues.push(rejected(row.lineNo, `תאריך השורה (${row.priceDate}) שונה מתאריך הקובץ (${ctx.fileDate})`));
      continue;
    }
    // העלות נשמרת בארבע ספרות. מחיר שמתעגל לאפס אינו עלות, בדיוק כמו אפס: המסד דוחה אותו,
    // וקובץ שלם היה נכשל בגללו.
    const unitCost = round4(row.price);
    if (unitCost === 0) {
      zeroPrices += 1;
      continue;
    }
    const productId = ctx.productIds.get(row.comaxItemId);
    if (productId === undefined) {
      unknown.push(row.comaxItemId);
      continue;
    }
    out.push({ product_id: productId, unit_cost: unitCost });
  }
  if (unknown.length > 0) {
    const shown = unknown.slice(0, 20).join(", ");
    issues.push({
      lineNo: null,
      severity: "warning",
      reason: `${unknown.length} פריטים במחירון אינם ב-Prt.txt, והעלות שלהם לא נכתבה: ${shown}${unknown.length > 20 ? "…" : ""}`,
    });
  }
  return { rows: out, issues, zeroPrices, unknownItems: unknown.length };
}

/** מכמה פריטים להשוואה ומעלה בודקים שינוי גורף במחירון העלות. */
export const COST_GUARD_MIN_COMPARABLE = 200;
/** איזה חלק מהפריטים רשאי להשתנות בבת אחת. מעל זה הקובץ אינו נכתב. */
export const COST_GUARD_MAX_CHANGED_SHARE = 0.5;

/**
 * האם מחירון העלות של היום שונה באופן גורף מהעלות הרשומה.
 *
 * מחירון 5 מזוהה במספר בלבד (אין בקבצים שם למחירון), והעלות שבו כמעט אינה משתנה מיום ליום:
 * בקבצים האמיתיים 0 מתוך כ-9,050 פריטים השתנו בכל מעבר, ומחיר משתנה רק בעקבות תעודת
 * כניסה. לכן קובץ שבו רוב הפריטים קיבלו מחיר אחר אינו עדכון מחירים: סביר יותר שהמחירונים
 * מוספרו מחדש, ושמספר 5 הוא עכשיו מחירון אחר (למשל מחירון המכירה). עלות כזו הייתה נכתבת
 * לכל המכירות מאותו יום, והרווח היה שגוי בלי שום סימן. במצב כזה לא כותבים דבר.
 *
 * ההשוואה היא רק לפריטים שכבר יש להם עלות "קנייה אחרונה" בתוקף; בטעינה הראשונה אין כאלה.
 */
export function massCostChange(
  rows: readonly ProductCostCoreRow[],
  previous: ReadonlyMap<number, UnitCost>,
): { comparable: number; changed: number; refuse: boolean } {
  let comparable = 0;
  let changed = 0;
  for (const row of rows) {
    const prev = previous.get(row.product_id);
    if (!prev || prev.kind !== "last_purchase") continue;
    comparable += 1;
    if (Math.abs(prev.unitCost - row.unit_cost) > 0.00005) changed += 1;
  }
  const refuse = comparable >= COST_GUARD_MIN_COMPARABLE && changed > comparable * COST_GUARD_MAX_CHANGED_SHARE;
  return { comparable, changed, refuse };
}

/**
 * העלות שתעודות הכניסה של יום אחד קובעות: עלות היחידה בשורה האחרונה של כל מוצר (לפי
 * מזהה התעודה ואחריו מספר השורה). החזרות לספק אינן קובעות עלות, ושורה בעלות אפס
 * (סחורה בלי חיוב) אינה "קנייה אחרונה".
 */
export function receiptCosts(docs: readonly ReceiptDocCore[]): ProductCostCoreRow[] {
  const ordered = docs.filter((d) => d.kind === "receipt").sort((a, b) => a.comax_doc_id - b.comax_doc_id);
  const byProduct = new Map<number, number>();
  for (const doc of ordered) {
    for (const line of [...doc.lines].sort((a, b) => a.line_no - b.line_no)) {
      if (line.unit_cost > 0) byProduct.set(line.product_id, line.unit_cost);
    }
  }
  return [...byProduct].map(([product_id, unit_cost]) => ({ product_id, unit_cost }));
}

// ───────────────────────── מכר יומי ─────────────────────────

export type ResolvedRows<T> = { rows: T[]; issues: ParseIssue[] };

/** מזהי הפריטים שמופיעים בשורות ואינם במפת המוצרים. */
export function unknownItemIds(rows: readonly { comaxItemId: number }[], productIds: IdMap): number[] {
  const out = new Set<number>();
  for (const row of rows) if (!productIds.has(row.comaxItemId)) out.add(row.comaxItemId);
  return [...out];
}

/**
 * DailySales → core.sales_daily. שורות לאותו מחסן ופריט מסוכמות לשורה אחת
 * (המפתח הוא יום × מחסן × פריט), עם הסימן.
 */
export function resolveDailySales(
  parsed: readonly DailySaleRow[],
  ctx: { fileDate: string; storeIds: IdMap; productIds: IdMap; unitCosts: ReadonlyMap<number, UnitCost> },
): ResolvedRows<SalesDailyCoreRow> {
  const issues: ParseIssue[] = [];
  const agg = new Map<string, { storeId: number; productId: number; qty: number; revenue: number }>();

  for (const row of parsed) {
    if (!belongsToFileDate(row.saleDate, ctx.fileDate)) {
      issues.push(rejected(row.lineNo, `תאריך השורה (${row.saleDate}) שונה מתאריך הקובץ (${ctx.fileDate})`));
      continue;
    }
    const storeId = ctx.storeIds.get(row.comaxStoreId);
    if (storeId === undefined) {
      issues.push(rejected(row.lineNo, unknownStoreReason(row.comaxStoreId)));
      continue;
    }
    const productId = ctx.productIds.get(row.comaxItemId);
    if (productId === undefined) {
      issues.push(rejected(row.lineNo, `פריט ${row.comaxItemId} אינו רשום במוצרים`));
      continue;
    }
    const key = `${storeId}|${productId}`;
    const prev = agg.get(key);
    if (prev) {
      prev.qty += row.qty;
      prev.revenue += row.revenue;
    } else {
      agg.set(key, { storeId, productId, qty: row.qty, revenue: row.revenue });
    }
  }

  const rows: SalesDailyCoreRow[] = [];
  for (const a of agg.values()) {
    const qty = round3(a.qty);
    const cost = ctx.unitCosts.get(a.productId);
    rows.push({
      sale_date: ctx.fileDate,
      store_id: a.storeId,
      product_id: a.productId,
      qty,
      revenue: round2(a.revenue),
      cost: cost ? round2(qty * cost.unitCost) : null,
      cost_kind: cost ? cost.kind : null,
    });
  }
  return { rows, issues };
}

// ───────────────────────── שורות קופה ─────────────────────────

/** KupaDoc_Header + KupaDoc_Lines → core.sale_lines. הבעיות מופרדות לפי קובץ המקור. */
export function resolveSaleLines(
  headers: readonly KupaHeaderRow[],
  lines: readonly KupaLineRow[],
  ctx: {
    fileDate: string;
    storeIds: IdMap;
    productIds: IdMap;
    employeeIds: IdMap;
    unitCosts: ReadonlyMap<number, UnitCost>;
  },
): { rows: SaleLineCoreRow[]; headerIssues: ParseIssue[]; lineIssues: ParseIssue[] } {
  const headerIssues: ParseIssue[] = [];
  const lineIssues: ParseIssue[] = [];

  type Doc = { storeId: number; employeeId: number | null; saleDate: string };
  const docs = new Map<number, Doc>();
  const badDocs = new Map<number, string>();

  for (const h of headers) {
    if (!belongsToFileDate(h.saleDate, ctx.fileDate)) {
      const reason = `תאריך המסמך (${h.saleDate}) שונה מתאריך הקובץ (${ctx.fileDate})`;
      headerIssues.push(rejected(h.lineNo, reason));
      badDocs.set(h.docId, reason);
      continue;
    }
    const storeId = ctx.storeIds.get(h.comaxStoreId);
    if (storeId === undefined) {
      const reason = unknownStoreReason(h.comaxStoreId);
      headerIssues.push(rejected(h.lineNo, reason));
      badDocs.set(h.docId, reason);
      continue;
    }
    let employeeId: number | null = null;
    if (h.comaxAgentId !== null) {
      employeeId = ctx.employeeIds.get(h.comaxAgentId) ?? null;
      if (employeeId === null) {
        headerIssues.push({
          lineNo: h.lineNo,
          severity: "warning",
          reason: `סוכן ${h.comaxAgentId} אינו רשום בעובדים; המסמך נרשם בלי סוכן`,
        });
      }
    }
    docs.set(h.docId, { storeId, employeeId, saleDate: h.saleDate });
  }

  const rows: SaleLineCoreRow[] = [];
  for (const l of lines) {
    const doc = docs.get(l.docId);
    if (!doc) {
      const why = badDocs.get(l.docId);
      lineIssues.push(
        rejected(l.lineNo, why ? `המסמך ${l.docId} נדחה: ${why}` : `המסמך ${l.docId} אינו בקובץ הכותרות`),
      );
      continue;
    }
    const productId = ctx.productIds.get(l.comaxItemId);
    if (productId === undefined) {
      lineIssues.push(rejected(l.lineNo, `פריט ${l.comaxItemId} אינו רשום במוצרים`));
      continue;
    }
    const cost = ctx.unitCosts.get(productId);
    rows.push({
      comax_doc_id: l.docId,
      comax_line_id: l.lineId,
      sale_date: doc.saleDate,
      store_id: doc.storeId,
      product_id: productId,
      employee_id: doc.employeeId,
      qty: round3(l.qty),
      revenue: round2(l.revenue),
      list_price: l.listPrice === null ? null : round2(l.listPrice),
      discount_pct: l.discountPct === null ? null : round3(l.discountPct),
      cost: cost ? round2(l.qty * cost.unitCost) : null,
    });
  }
  return { rows, headerIssues, lineIssues };
}

// ───────────────────────── תמונת מלאי ─────────────────────────

export type SnapshotDate = { ok: true; date: string } | { ok: false; reason: string };

/**
 * היום שתמונת המלאי שבקובץ היתרות שייכת לו.
 *
 * שם הקובץ נושא את ה-1 בחודש, אבל התוכן הוא היתרה ברגע שקומקס כתב את הקובץ (ראו
 * parsers/stock.ts). לכן היום נקבע לפי מועד השינוי של הקובץ בשרת, בשעון ישראל.
 * הנחה שלא אומתה: קומקס כותב את הקובץ בייצוא הלילי, לפני חצות. אם הייצוא רץ אחרי
 * חצות, התמונה תירשם על היום שאחרי.
 *
 * בלי מועד שינוי, או כשהמועד מחוץ לחודש של הקובץ (קובץ של חודש שעבר שנכתב שוב
 * אחרי שהחודש נגמר), אין דרך לדעת לאיזה יום היתרה שייכת, ולא מנחשים: הקובץ נוחת
 * ב-raw ושום דבר לא נכתב ל-core.
 */
export function snapshotDate(fileDate: string, modifiedAt: Date | null, today: string): SnapshotDate {
  if (modifiedAt === null || Number.isNaN(modifiedAt.getTime())) {
    return { ok: false, reason: "השרת לא דיווח מתי הקובץ נכתב, ולכן לא ידוע לאיזה יום היתרות שייכות" };
  }
  const date = israelDate(modifiedAt);
  if (date.slice(0, 7) !== fileDate.slice(0, 7)) {
    return {
      ok: false,
      reason: `הקובץ שייך לחודש ${fileDate.slice(0, 7)} ונכתב ב-${date}, ולכן לא ידוע לאיזה יום היתרות שייכות`,
    };
  }
  if (date > addDays(today, 1)) return { ok: false, reason: `מועד הכתיבה של הקובץ (${date}) מאוחר מהיום` };
  return { ok: true, date };
}

/**
 * Prt_ItrotStore → core.stock_daily. יתרה אפס אינה נכתבת (ואינה שגיאה). שורה שהחודש
 * שלה שונה מהחודש של הקובץ, או שהמחסן או הפריט שלה אינם מוכרים, נדחית.
 */
export function resolveStockSnapshot(
  parsed: readonly StockBalanceRow[],
  ctx: { stockDate: string; fileDate: string; storeIds: IdMap; productIds: IdMap },
): ResolvedRows<StockDailyCoreRow> & { zeroRows: number } {
  const issues: ParseIssue[] = [];
  const rows: StockDailyCoreRow[] = [];
  const seen = new Set<string>();
  const fileYear = Number(ctx.fileDate.slice(0, 4));
  const fileMonth = Number(ctx.fileDate.slice(5, 7));
  let zeroRows = 0;

  for (const row of parsed) {
    if (row.year !== fileYear || row.month !== fileMonth) {
      issues.push(
        rejected(row.lineNo, `החודש של השורה (${row.month}/${row.year}) שונה מהחודש של הקובץ (${fileMonth}/${fileYear})`),
      );
      continue;
    }
    const qty = round3(row.qty);
    if (qty === 0) {
      zeroRows += 1;
      continue;
    }
    const storeId = ctx.storeIds.get(row.comaxStoreId);
    if (storeId === undefined) {
      issues.push(rejected(row.lineNo, unknownStoreReason(row.comaxStoreId)));
      continue;
    }
    const productId = ctx.productIds.get(row.comaxItemId);
    if (productId === undefined) {
      issues.push(rejected(row.lineNo, `פריט ${row.comaxItemId} אינו רשום במוצרים`));
      continue;
    }
    const key = `${storeId}|${productId}`;
    if (seen.has(key)) {
      issues.push(rejected(row.lineNo, `יתרה לפריט ${row.comaxItemId} במחסן ${row.comaxStoreId} מופיעה פעמיים`));
      continue;
    }
    seen.add(key);
    rows.push({
      stock_date: ctx.stockDate,
      store_id: storeId,
      product_id: productId,
      qty,
      unit_cost: null,
      stock_value: null,
    });
  }
  return { rows, issues, zeroRows };
}

// ───────────────────────── תעודות כניסה והחזרות לספק ─────────────────────────

/** סוג המסמך שנרשם ב-core.receipts. להחזרות אין מספר סוג מאומת, ולכן שם משפחת הקבצים. */
export const RECEIPT_DOC_TYPE = "270";
export const SUPPLIER_RETURN_DOC_TYPE = "hechzer_spk";

/** תנועת החזרה לספק כפי שהיא בקבצים: מחסן, פריט, כמות ושווי עם סימן. */
export type ReturnMovement = { comaxStoreId: number; comaxItemId: number; qty: number; value: number };

/**
 * כל שורות ההחזרה של היום, עם המחסן שבכותרת שלהן. משמש רק להסבר של DailyBuy (שהוא
 * נטו מהחזרות), ולכן כולל גם שורות שלא ייכתבו ל-core, כמו תעודה שמבטלת החזרה.
 */
export function returnMovements(
  headers: readonly SupplierReturnHeaderRow[],
  lines: readonly SupplierReturnLineRow[],
): ReturnMovement[] {
  const storeOf = new Map(headers.map((h) => [h.docNumber, h.comaxStoreId]));
  const out: ReturnMovement[] = [];
  for (const l of lines) {
    const comaxStoreId = storeOf.get(l.docNumber);
    if (comaxStoreId !== undefined) out.push({ comaxStoreId, comaxItemId: l.comaxItemId, qty: l.qty, value: l.lineTotal });
  }
  return out;
}

const QTY_TOLERANCE = 0.0005;

/**
 * Doc270_Lines + DailyBuy → תעודות כניסה ל-core.receipts ול-core.receipt_lines.
 *
 * בשורות התעודה אין מחסן ואין ספק, וקובץ הכותרות לא מגיע. שניהם נגזרים מ-DailyBuy של
 * אותו יום. מה שנבדק מול הקבצים האמיתיים (114 צירופים מתוך 114, ארבעה ימים): לכל מחסן
 * ופריט שיש להם ספק, הכמות והשווי ב-DailyBuy שווים בדיוק לסך שורות ה-270 שנכנסו למחסן
 * הזה ועוד שורות ההחזרה לספק. מכאן הכלל:
 *   1. מ-DailyBuy מורידים את ההחזרות לספק של היום (המחסן והפריט שלהן ידועים), ונשארת
 *      לכל מחסן, פריט וספק הכמות שנכנסה בתעודות כניסה.
 *   2. צירוף (מחסן, ספק) מתאים לתעודה אם לכל פריט שלה נשארה שם כמות שמכסה את הכמות
 *      שבתעודה. כשיש בדיוק צירוף אחד כזה, הוא המחסן והספק של התעודה, והכמויות שלה
 *      יורדות ממה שנשאר.
 *   3. חוזרים על 2 עד שאין התקדמות: תעודה שזוהתה מצמצמת את האפשרויות של האחרות (למשל
 *      כשאותו פריט נכנס באותו יום לשני מחסנים).
 *   4. כמה תעודות שצירוף אחד הוא האפשרות היחידה של כולן, והכמות שנשארה בו אינה מכסה את
 *      כולן (DailyBuy חלקי, או תעודה שנכנסה למקום שאינו בקובץ): אף אחת מהן לא משויכת.
 *      כל התעודות נבדקות מול אותו מצב, כך שהתוצאה אינה תלויה בסדר השורות בקובץ.
 * תעודה שנשארת בלי צירוף, או עם יותר מאחד, אינה נכתבת, וכל שורותיה נרשמות כשגיאה עם
 * ההסבר. היא לעולם לא נכתבת למחסן או לספק "הסביר ביותר". 33 התעודות שנצפו זוהו כולן.
 *
 * התאריך הוא תאריך הקובץ. עלות היחידה היא סכום השורה נטו חלקי הכמות.
 * בסוף, כל שורת DailyBuy שיש בה ספק ונשארה בה כמות שלא הוסברה נרשמת כאזהרה על DailyBuy.
 */
export function resolveReceipts(
  lines: readonly ReceiptLineRow[],
  buys: readonly DailyBuyRow[],
  returns: readonly ReturnMovement[],
  ctx: { fileDate: string; storeIds: IdMap; productIds: IdMap; supplierIds: IdMap },
): { docs: ReceiptDocCore[]; lineIssues: ParseIssue[]; buyIssues: ParseIssue[] } {
  const lineIssues: ParseIssue[] = [];
  const buyIssues: ParseIssue[] = [];

  // ── מה נכנס לכל מחסן בתעודות כניסה: DailyBuy פחות ההחזרות ──
  type Net = { lineNo: number; comaxStoreId: number; comaxItemId: number; comaxSupplierId: number; qty: number; left: number };
  const net = new Map<string, Net>();
  for (const b of buys) {
    if (!belongsToFileDate(b.buyDate, ctx.fileDate)) {
      buyIssues.push(rejected(b.lineNo, `תאריך השורה (${b.buyDate}) שונה מתאריך הקובץ (${ctx.fileDate})`));
      continue;
    }
    net.set(`${b.comaxStoreId}|${b.comaxItemId}`, {
      lineNo: b.lineNo,
      comaxStoreId: b.comaxStoreId,
      comaxItemId: b.comaxItemId,
      comaxSupplierId: b.comaxSupplierId,
      qty: b.qty,
      left: b.qty,
    });
  }
  for (const r of returns) {
    const row = net.get(`${r.comaxStoreId}|${r.comaxItemId}`);
    if (!row) continue;
    row.qty -= r.qty;
    row.left -= r.qty;
  }
  const rowsByItem = new Map<number, Net[]>();
  for (const row of net.values()) {
    if (row.comaxSupplierId === 0) continue;
    const list = rowsByItem.get(row.comaxItemId);
    if (list) list.push(row);
    else rowsByItem.set(row.comaxItemId, [row]);
  }

  // ── התעודות ──
  type Pending = { comaxDocId: number; docLines: ReceiptLineRow[]; need: Map<number, number>; label: string };
  const byDoc = new Map<number, ReceiptLineRow[]>();
  for (const l of lines) {
    const list = byDoc.get(l.comaxDocId);
    if (list) list.push(l);
    else byDoc.set(l.comaxDocId, [l]);
  }
  const rejectDoc = (doc: Pending, reason: string) => {
    for (const l of doc.docLines) lineIssues.push(rejected(l.lineNo, `${doc.label}: ${reason}. התעודה לא נכתבה`));
  };

  let pending: Pending[] = [];
  for (const [comaxDocId, docLines] of byDoc) {
    const first = docLines[0];
    if (!first) continue;
    const need = new Map<number, number>();
    for (const l of docLines) need.set(l.comaxItemId, (need.get(l.comaxItemId) ?? 0) + Math.max(l.qty, 0));
    const doc: Pending = { comaxDocId, docLines, need, label: `תעודה ${first.docNumber}` };
    if (docLines.some((l) => l.docNumber !== first.docNumber)) {
      rejectDoc(doc, `המזהה הפנימי ${comaxDocId} מופיע עם יותר ממספר תעודה אחד`);
      continue;
    }
    pending.push(doc);
  }

  /** הצירופים (מחסן, ספק) שבהם נשארה לכל פריט של התעודה כמות שמכסה אותה. */
  const pairsFor = (doc: Pending): { pairs: Net[]; missingItem: number | null } => {
    let common: Map<string, Net> | null = null;
    for (const [item, qty] of doc.need) {
      const here = new Map<string, Net>();
      for (const row of rowsByItem.get(item) ?? []) {
        if (row.left > QTY_TOLERANCE && row.left >= qty - QTY_TOLERANCE) here.set(`${row.comaxStoreId}|${row.comaxSupplierId}`, row);
      }
      if (here.size === 0) return { pairs: [], missingItem: item };
      if (common === null) common = here;
      else for (const key of [...common.keys()]) if (!here.has(key)) common.delete(key);
    }
    return { pairs: common ? [...common.values()] : [], missingItem: null };
  };

  const placed = new Map<number, Net>(); // מזהה תעודה → הצירוף שלה
  for (let progress = true; progress && pending.length > 0; ) {
    progress = false;
    // כל התעודות נבדקות מול אותו מצב, ורק אחר כך הכמויות יורדות: כך התוצאה אינה תלויה
    // בסדר השורות בקובץ.
    const candidates = pending.map((doc) => ({ doc, pairs: pairsFor(doc).pairs }));
    // כמה מבקשות מכל כניסה (מחסן ופריט) התעודות שזו האפשרות היחידה שלהן.
    const demand = new Map<string, number>();
    for (const { doc, pairs } of candidates) {
      const [pair] = pairs;
      if (pairs.length !== 1 || !pair) continue;
      for (const [item, qty] of doc.need) {
        const key = `${pair.comaxStoreId}|${item}`;
        demand.set(key, (demand.get(key) ?? 0) + qty);
      }
    }
    const still: Pending[] = [];
    for (const { doc, pairs } of candidates) {
      const [pair] = pairs;
      if (pairs.length !== 1 || !pair) {
        still.push(doc);
        continue;
      }
      // כמה תעודות שזו האפשרות היחידה שלהן, והכניסה אינה מכסה את כולן: אחת מהן לפחות לא
      // נכנסה לשם, ואין דרך לדעת איזו. אף אחת מהן לא משויכת (לא "הראשונה בקובץ").
      const contested = [...doc.need.keys()].some((item) => {
        const key = `${pair.comaxStoreId}|${item}`;
        return (demand.get(key) ?? 0) > (net.get(key)?.left ?? 0) + QTY_TOLERANCE;
      });
      if (contested) {
        still.push(doc);
        continue;
      }
      placed.set(doc.comaxDocId, pair);
      progress = true;
    }
    for (const doc of pending) {
      const pair = placed.get(doc.comaxDocId);
      if (!pair) continue;
      for (const [item, qty] of doc.need) {
        const row = net.get(`${pair.comaxStoreId}|${item}`);
        if (row) row.left -= qty;
      }
    }
    pending = still;
  }
  for (const doc of pending) {
    const { pairs, missingItem } = pairsFor(doc);
    if (missingItem !== null) {
      rejectDoc(
        doc,
        `לפריט ${missingItem} אין ב-DailyBuy של ${ctx.fileDate} כניסה עם ספק שמכסה את הכמות, ולכן המחסן והספק של התעודה אינם ידועים`,
      );
    } else if (pairs.length === 0) {
      rejectDoc(doc, "לפי DailyBuy השורות שלה נכנסו למחסנים או מספקים שונים, ולכן המחסן והספק שלה אינם ידועים");
    } else if (pairs.length === 1) {
      rejectDoc(
        doc,
        "כמה תעודות מתחרות על אותה כניסה ב-DailyBuy, והכמות שנכנסה אינה מכסה את כולן, ולכן אי אפשר לדעת איזו מהן נכנסה למחסן הזה",
      );
    } else {
      rejectDoc(doc, `לפי DailyBuy יש ${pairs.length} צירופים אפשריים של מחסן וספק, ואי אפשר להכריע ביניהם`);
    }
  }

  const docs: ReceiptDocCore[] = [];
  for (const [comaxDocId, docLines] of byDoc) {
    const pair = placed.get(comaxDocId);
    const first = docLines[0];
    if (!pair || !first) continue;
    const label = `תעודה ${first.docNumber}`;
    const storeId = ctx.storeIds.get(pair.comaxStoreId);
    const supplierId = ctx.supplierIds.get(pair.comaxSupplierId);
    if (storeId === undefined || supplierId === undefined) {
      const reason =
        storeId === undefined
          ? `המחסן ${pair.comaxStoreId} אינו רשום כמספר פנימי של אף מחסן`
          : `ספק עם מזהה פנימי ${pair.comaxSupplierId} אינו רשום בספקים`;
      for (const l of docLines) lineIssues.push(rejected(l.lineNo, `${label}: ${reason}. התעודה לא נכתבה`));
      continue;
    }

    const docRows: ReceiptDocCore["lines"] = [];
    let total = 0;
    for (const l of docLines) {
      if (l.qty <= 0) {
        lineIssues.push(rejected(l.lineNo, `${label}: כמות שאינה חיובית (${l.qty}) בתעודת כניסה. השורה לא נכתבה`));
        continue;
      }
      if (l.lineTotal < 0) {
        lineIssues.push(rejected(l.lineNo, `${label}: סכום שורה שלילי (${l.lineTotal}). השורה לא נכתבה`));
        continue;
      }
      const productId = ctx.productIds.get(l.comaxItemId);
      if (productId === undefined) {
        lineIssues.push(rejected(l.lineNo, `פריט ${l.comaxItemId} אינו רשום במוצרים`));
        continue;
      }
      docRows.push({
        line_no: l.docLineNo,
        product_id: productId,
        qty: round3(l.qty),
        unit_cost: round4(l.lineTotal / l.qty),
      });
      total += l.lineTotal;
    }
    if (docRows.length === 0) continue;
    docs.push({
      comax_doc_type: RECEIPT_DOC_TYPE,
      comax_doc_id: comaxDocId,
      doc_number: String(first.docNumber),
      kind: "receipt",
      supplier_id: supplierId,
      store_id: storeId,
      received_on: ctx.fileDate,
      total_cost: round2(total),
      lines: docRows,
    });
  }

  // ── בדיקת התיישבות: כל כניסה עם ספק ב-DailyBuy אמורה להיות מוסברת בתעודות ──
  for (const row of net.values()) {
    if (row.comaxSupplierId === 0 || Math.abs(row.left) <= QTY_TOLERANCE) continue;
    buyIssues.push({
      lineNo: row.lineNo,
      severity: "warning",
      reason: `פריט ${row.comaxItemId} במחסן ${row.comaxStoreId}: לפי DailyBuy נכנסו ${round3(row.qty)} (אחרי החזרות), ובתעודות הכניסה שזוהו ${round3(row.qty - row.left)}`,
    });
  }
  return { docs, lineIssues, buyIssues };
}

/**
 * HechzerSpk_Header + HechzerSpk_Lines → תעודות החזרה לספק (kind = 'supplier_return').
 * המחסן והספק נמצאים בכותרת. בקובץ הכמות והסכום שליליים; ב-core הכמות חיובית והסוג
 * מסמן שזו החזרה. שורה בכמות שאינה שלילית (נצפתה בתעודה שמבטלת החזרה) אינה נכתבת
 * ונרשמת כאזהרה: איך לרשום ביטול של החזרה לא הוגדר, וההחזרה שבוטלה נשארת רשומה.
 */
export function resolveSupplierReturns(
  headers: readonly SupplierReturnHeaderRow[],
  lines: readonly SupplierReturnLineRow[],
  ctx: { fileDate: string; storeIds: IdMap; productIds: IdMap; supplierIds: IdMap },
): { docs: ReceiptDocCore[]; headerIssues: ParseIssue[]; lineIssues: ParseIssue[] } {
  const headerIssues: ParseIssue[] = [];
  const lineIssues: ParseIssue[] = [];
  type Doc = { header: SupplierReturnHeaderRow; storeId: number; supplierId: number; rows: ReceiptDocCore["lines"]; total: number };
  const docs = new Map<number, Doc>();
  const badDocs = new Map<number, string>();

  for (const h of headers) {
    const fail = (reason: string) => {
      headerIssues.push(rejected(h.lineNo, reason));
      badDocs.set(h.docNumber, reason);
    };
    if (!belongsToFileDate(h.docDate, ctx.fileDate)) {
      fail(`תאריך התעודה (${h.docDate}) שונה מתאריך הקובץ (${ctx.fileDate})`);
      continue;
    }
    const storeId = ctx.storeIds.get(h.comaxStoreId);
    if (storeId === undefined) {
      fail(unknownStoreReason(h.comaxStoreId));
      continue;
    }
    const supplierId = ctx.supplierIds.get(h.comaxSupplierId);
    if (supplierId === undefined) {
      fail(`ספק עם מזהה פנימי ${h.comaxSupplierId} אינו רשום בספקים`);
      continue;
    }
    docs.set(h.docNumber, { header: h, storeId, supplierId, rows: [], total: 0 });
  }

  for (const l of lines) {
    const doc = docs.get(l.docNumber);
    if (!doc) {
      const why = badDocs.get(l.docNumber);
      lineIssues.push(
        rejected(l.lineNo, why ? `התעודה ${l.docNumber} נדחתה: ${why}` : `התעודה ${l.docNumber} אינה בקובץ הכותרות`),
      );
      continue;
    }
    if (l.qty >= 0) {
      // אזהרה ולא דחייה: זה אירוע רגיל בקומקס (נצפה פעם אחת בארבעה ימים), ודחייה הייתה
      // מסמנת את הריצה כחלקית בכל פעם שמבטלים החזרה. השורה נרשמת ב-raw.parse_errors.
      lineIssues.push({
        lineNo: l.lineNo,
        severity: "warning",
        reason: `תעודה ${l.docNumber}: כמות שאינה שלילית (${l.qty}) בתעודת החזרה לספק; ייתכן שהיא מבטלת החזרה. השורה לא נכתבה`,
      });
      continue;
    }
    if (l.lineTotal > 0) {
      lineIssues.push(rejected(l.lineNo, `תעודה ${l.docNumber}: סכום חיובי (${l.lineTotal}) בשורת החזרה. השורה לא נכתבה`));
      continue;
    }
    const productId = ctx.productIds.get(l.comaxItemId);
    if (productId === undefined) {
      lineIssues.push(rejected(l.lineNo, `פריט ${l.comaxItemId} אינו רשום במוצרים`));
      continue;
    }
    doc.rows.push({
      line_no: l.docLineNo,
      product_id: productId,
      qty: round3(-l.qty),
      unit_cost: round4(l.lineTotal / l.qty),
    });
    doc.total += -l.lineTotal;
  }

  const out: ReceiptDocCore[] = [];
  for (const doc of docs.values()) {
    if (doc.rows.length === 0) {
      headerIssues.push({
        lineNo: doc.header.lineNo,
        severity: "warning",
        reason: `לתעודה ${doc.header.docNumber} אין אף שורה תקינה, ולכן היא לא נכתבה`,
      });
      continue;
    }
    out.push({
      comax_doc_type: SUPPLIER_RETURN_DOC_TYPE,
      comax_doc_id: doc.header.docNumber,
      doc_number: String(doc.header.docNumber),
      kind: "supplier_return",
      supplier_id: doc.supplierId,
      store_id: doc.storeId,
      received_on: ctx.fileDate,
      total_cost: round2(doc.total),
      lines: doc.rows,
    });
  }
  return { docs: out, headerIssues, lineIssues };
}

// ───────────────────────── תעודות העברה ─────────────────────────

/**
 * Doc470_Header + Doc470_Lines → core.transfers, שורה לכל שורת תעודה.
 * תעודה שאחד הצדדים שלה הוא מחסן איזון ספירות (adjustmentStoreIds, מספרים פנימיים של
 * קומקס) היא תיקון ספירת מלאי ולא העברה: היא נספרת ואינה נכתבת, וזו אינה שגיאה.
 * הכמות נכתבת עם הסימן שבקובץ. מחיר לא נכתב (ראו parsers/transfers.ts).
 */
export function resolveTransfers(
  headers: readonly TransferHeaderRow[],
  lines: readonly TransferLineRow[],
  ctx: { fileDate: string; storeIds: IdMap; productIds: IdMap; adjustmentStoreIds: ReadonlySet<number> },
): {
  rows: TransferCoreRow[];
  headerIssues: ParseIssue[];
  lineIssues: ParseIssue[];
  adjustmentDocs: number;
  adjustmentLines: number;
} {
  const headerIssues: ParseIssue[] = [];
  const lineIssues: ParseIssue[] = [];
  type Doc = { fromStoreId: number; toStoreId: number };
  const docs = new Map<number, Doc>();
  const badDocs = new Map<number, string>();
  const adjustments = new Set<number>();

  for (const h of headers) {
    const fail = (reason: string) => {
      headerIssues.push(rejected(h.lineNo, reason));
      badDocs.set(h.comaxDocId, reason);
    };
    if (!belongsToFileDate(h.docDate, ctx.fileDate)) {
      fail(`תאריך התעודה (${h.docDate}) שונה מתאריך הקובץ (${ctx.fileDate})`);
      continue;
    }
    if (ctx.adjustmentStoreIds.has(h.fromComaxStoreId) || ctx.adjustmentStoreIds.has(h.toComaxStoreId)) {
      adjustments.add(h.comaxDocId);
      continue;
    }
    const fromStoreId = ctx.storeIds.get(h.fromComaxStoreId);
    if (fromStoreId === undefined) {
      fail(unknownStoreReason(h.fromComaxStoreId));
      continue;
    }
    const toStoreId = ctx.storeIds.get(h.toComaxStoreId);
    if (toStoreId === undefined) {
      fail(unknownStoreReason(h.toComaxStoreId));
      continue;
    }
    docs.set(h.comaxDocId, { fromStoreId, toStoreId });
  }

  const rows: TransferCoreRow[] = [];
  let adjustmentLines = 0;
  for (const l of lines) {
    if (adjustments.has(l.comaxDocId)) {
      adjustmentLines += 1;
      continue;
    }
    const doc = docs.get(l.comaxDocId);
    if (!doc) {
      const why = badDocs.get(l.comaxDocId);
      lineIssues.push(
        rejected(l.lineNo, why ? `התעודה ${l.docNumber} נדחתה: ${why}` : `התעודה ${l.docNumber} אינה בקובץ הכותרות`),
      );
      continue;
    }
    const productId = ctx.productIds.get(l.comaxItemId);
    if (productId === undefined) {
      lineIssues.push(rejected(l.lineNo, `פריט ${l.comaxItemId} אינו רשום במוצרים`));
      continue;
    }
    rows.push({
      comax_doc_id: l.comaxDocId,
      line_no: l.docLineNo,
      transfer_date: ctx.fileDate,
      from_store_id: doc.fromStoreId,
      to_store_id: doc.toStoreId,
      product_id: productId,
      qty: round3(l.qty),
    });
  }
  return { rows, headerIssues, lineIssues, adjustmentDocs: adjustments.size, adjustmentLines };
}

// ───────────────────────── קובצי אב ─────────────────────────

export type ExistingStore = {
  id: number;
  comaxCode: number;
  comaxStoreId: number | null;
  /** מחסן טכני שמולו נרשמים תיקוני ספירת מלאי (core.stores.is_stock_adjustment). */
  isStockAdjustment?: boolean;
};
export type StoreUpsert = { comax_code: number; comax_store_id: number; name: string };

/**
 * Store.txt → core.stores. מחסן חדש נוצר (ומקבל במסד kind = 'unclassified', כך
 * שאינו נספר במלאי עד שבעל המערכת מסווג אותו). למחסן קיים משלימים מספר פנימי
 * חסר ומעדכנים שם. מיפוי שסותר את הרשום נדחה.
 */
export function planStoreUpserts(
  fileRows: readonly StoreRow[],
  existing: readonly ExistingStore[],
): { upserts: StoreUpsert[]; issues: ParseIssue[] } {
  const byCode = new Map(existing.map((s) => [s.comaxCode, s]));
  const codeByStoreId = new Map<number, number>();
  for (const s of existing) if (s.comaxStoreId !== null) codeByStoreId.set(s.comaxStoreId, s.comaxCode);

  const upserts: StoreUpsert[] = [];
  const issues: ParseIssue[] = [];
  for (const row of fileRows) {
    const current = byCode.get(row.comaxCode);
    if (current && current.comaxStoreId !== null && current.comaxStoreId !== row.comaxStoreId) {
      issues.push(
        rejected(
          row.lineNo,
          `מחסן בקוד ${row.comaxCode} רשום עם מספר פנימי ${current.comaxStoreId}, והקובץ אומר ${row.comaxStoreId}. המיפוי לא שונה`,
        ),
      );
      continue;
    }
    const holder = codeByStoreId.get(row.comaxStoreId);
    if (holder !== undefined && holder !== row.comaxCode) {
      issues.push(
        rejected(
          row.lineNo,
          `המספר הפנימי ${row.comaxStoreId} כבר שייך למחסן בקוד ${holder}, והקובץ משייך אותו לקוד ${row.comaxCode}. המיפוי לא שונה`,
        ),
      );
      continue;
    }
    codeByStoreId.set(row.comaxStoreId, row.comaxCode);
    upserts.push({ comax_code: row.comaxCode, comax_store_id: row.comaxStoreId, name: row.name });
  }
  return { upserts, issues };
}

export type ExistingEmployee = { id: number; comaxAgentId: number | null; comaxAgentCode: string | null };
export type EmployeeLink = { id: number; comax_agent_id: number; comax_agent_code: string | null };
export type EmployeeInsert = { comax_agent_id: number; comax_agent_code: string | null; full_name: string };

/**
 * Sochen.txt → core.employees. זהות בלבד: שום נתון שכר לא נקרא ולא נכתב.
 *   עובד שכבר מקושר למזהה הפנימי: מעדכנים רק את המספר המוצג.
 *   עובד שקיים לפי המספר המוצג בלבד (הועבר מהמסד הישן): משלימים את המזהה הפנימי.
 *   אחרת: עובד חדש.
 */
export function planEmployeeUpserts(
  fileRows: readonly AgentRow[],
  existing: readonly ExistingEmployee[],
): { links: EmployeeLink[]; inserts: EmployeeInsert[]; issues: ParseIssue[] } {
  const byAgentId = new Map<number, ExistingEmployee>();
  const byCode = new Map<string, ExistingEmployee>();
  for (const e of existing) {
    if (e.comaxAgentId !== null) byAgentId.set(e.comaxAgentId, e);
    if (e.comaxAgentCode !== null) byCode.set(e.comaxAgentCode, e);
  }

  const links: EmployeeLink[] = [];
  const inserts: EmployeeInsert[] = [];
  const issues: ParseIssue[] = [];
  const codesTaken = new Map<string, number>(); // מספר מוצג → המזהה הפנימי שקיבל אותו בריצה הזו

  for (const row of fileRows) {
    let code = row.comaxAgentCode;
    const linked = byAgentId.get(row.comaxAgentId);
    const codeOwner = code === null ? undefined : byCode.get(code);

    // המספר המוצג ייחודי במסד. אם הוא תפוס אצל עובד אחר, לא נוגעים בו.
    const takenByOther =
      code !== null &&
      ((codeOwner !== undefined && codeOwner.comaxAgentId !== null && codeOwner.comaxAgentId !== row.comaxAgentId) ||
        (codesTaken.has(code) && codesTaken.get(code) !== row.comaxAgentId) ||
        (linked !== undefined && codeOwner !== undefined && codeOwner.id !== linked.id));
    if (takenByOther) {
      issues.push({
        lineNo: row.lineNo,
        severity: "warning",
        reason: `מספר הסוכן ${code} כבר רשום אצל עובד אחר; העובד נרשם בלי מספר מוצג`,
      });
      code = null;
    }
    if (code !== null) codesTaken.set(code, row.comaxAgentId);

    if (linked) {
      // עובד מקושר: כותבים רק כשהמספר המוצג באמת השתנה.
      const nextCode = code ?? linked.comaxAgentCode;
      if (nextCode !== linked.comaxAgentCode) {
        links.push({ id: linked.id, comax_agent_id: row.comaxAgentId, comax_agent_code: nextCode });
      }
    } else if (code !== null && codeOwner && codeOwner.comaxAgentId === null) {
      links.push({ id: codeOwner.id, comax_agent_id: row.comaxAgentId, comax_agent_code: code });
    } else {
      inserts.push({ comax_agent_id: row.comaxAgentId, comax_agent_code: code, full_name: row.fullName });
    }
  }
  return { links, inserts, issues };
}

export type ExistingSupplier = { id: number; comaxCode: number | null; comaxSupplierId: number | null };
export type SupplierUpsert = { comax_code: number; comax_supplier_id: number; name: string };

/**
 * Suppliers.txt → core.suppliers, לפי מספר הספק (המפתח הטבעי). נכתבים רק המזהה הפנימי
 * והשם; "ספק כללי" ו"פעיל" לא נשלחים ולכן לא משתנים. כמו במחסנים, מיפוי קיים בין
 * מספר ספק למזהה פנימי אינו משתנה מעצמו: שורה שסותרת אותו נדחית, כי המזהה הפנימי
 * הוא מה שמקשר פריטים (ובהמשך תעודות) לספק.
 */
export function planSupplierUpserts(
  fileRows: readonly SupplierRow[],
  existing: readonly ExistingSupplier[],
): { upserts: SupplierUpsert[]; issues: ParseIssue[] } {
  const byCode = new Map<number, ExistingSupplier>();
  const codeByInternalId = new Map<number, number | null>();
  for (const s of existing) {
    if (s.comaxCode !== null) byCode.set(s.comaxCode, s);
    if (s.comaxSupplierId !== null) codeByInternalId.set(s.comaxSupplierId, s.comaxCode);
  }

  const upserts: SupplierUpsert[] = [];
  const issues: ParseIssue[] = [];
  for (const row of fileRows) {
    const current = byCode.get(row.comaxCode);
    if (current && current.comaxSupplierId !== null && current.comaxSupplierId !== row.comaxSupplierId) {
      issues.push(
        rejected(
          row.lineNo,
          `ספק מספר ${row.comaxCode} רשום עם מזהה פנימי ${current.comaxSupplierId}, והקובץ אומר ${row.comaxSupplierId}. המיפוי לא שונה`,
        ),
      );
      continue;
    }
    if (codeByInternalId.has(row.comaxSupplierId) && codeByInternalId.get(row.comaxSupplierId) !== row.comaxCode) {
      const holder = codeByInternalId.get(row.comaxSupplierId);
      issues.push(
        rejected(
          row.lineNo,
          `המזהה הפנימי ${row.comaxSupplierId} כבר שייך לספק ${holder === null ? "בלי מספר" : `מספר ${holder}`}, והקובץ משייך אותו למספר ${row.comaxCode}. המיפוי לא שונה`,
        ),
      );
      continue;
    }
    codeByInternalId.set(row.comaxSupplierId, row.comaxCode);
    upserts.push({ comax_code: row.comaxCode, comax_supplier_id: row.comaxSupplierId, name: row.name });
  }
  return { upserts, issues };
}

/**
 * Prt_Spk.txt → core.product_suppliers. שורה שהפריט או הספק שלה אינם רשומים נדחית.
 * צירוף שחוזר פעמיים נכתב פעם אחת. לפריט יש לכל היותר ספק ראשי אחד (אילוץ במסד):
 * אם הקובץ מסמן שניים, הראשון נשאר והשני נכתב כספק רגיל, עם אזהרה.
 */
export function resolveProductSuppliers(
  parsed: readonly ProductSupplierRow[],
  ctx: { productIds: IdMap; supplierIds: IdMap },
): ResolvedRows<ProductSupplierCoreRow> {
  const issues: ParseIssue[] = [];
  const byPair = new Map<string, ProductSupplierCoreRow>();
  const primaryOf = new Map<number, number>();

  for (const row of parsed) {
    const productId = ctx.productIds.get(row.comaxItemId);
    if (productId === undefined) {
      issues.push(rejected(row.lineNo, `פריט ${row.comaxItemId} אינו רשום במוצרים`));
      continue;
    }
    const supplierId = ctx.supplierIds.get(row.comaxSupplierId);
    if (supplierId === undefined) {
      issues.push(rejected(row.lineNo, `ספק עם מזהה פנימי ${row.comaxSupplierId} אינו רשום בספקים`));
      continue;
    }
    let isPrimary = row.isPrimary;
    if (isPrimary) {
      const holder = primaryOf.get(productId);
      if (holder !== undefined && holder !== supplierId) {
        issues.push({
          lineNo: row.lineNo,
          severity: "warning",
          reason: `לפריט ${row.comaxItemId} מסומנים שני ספקים ראשיים; הראשון נשאר ראשי`,
        });
        isPrimary = false;
      } else {
        primaryOf.set(productId, supplierId);
      }
    }
    const key = `${productId}|${supplierId}`;
    const prev = byPair.get(key);
    if (prev) prev.is_primary = prev.is_primary || isPrimary;
    else byPair.set(key, { product_id: productId, supplier_id: supplierId, is_primary: isPrimary });
  }
  return { rows: [...byPair.values()], issues };
}

export type ProductUpsert = {
  comax_item_id: number;
  item_code: string | null;
  name: string;
  department_id: number | null;
  group_id: number | null;
};

/**
 * Prt.txt → core.products. מחלקה או קבוצה שאינן רשומות נשארות ריקות (אחרת המפתח
 * הזר מפיל את כל האצווה), עם אזהרה מרוכזת אחת לכל ערך. פריטים חשבונאיים
 * מופרדים כדי שהכותב יסמן אותם is_pseudo בלי לגעת בסימון של שאר הפריטים.
 */
export function planProductUpserts(
  fileRows: readonly ProductRow[],
  known: { departments: ReadonlySet<number>; groups: ReadonlySet<number> },
): { regular: ProductUpsert[]; pseudo: ProductUpsert[]; issues: ParseIssue[] } {
  const regular: ProductUpsert[] = [];
  const pseudo: ProductUpsert[] = [];
  const missingDepartments = new Map<number, number>();
  const missingGroups = new Map<number, number>();

  for (const row of fileRows) {
    let departmentId = row.departmentId;
    if (departmentId !== null && !known.departments.has(departmentId)) {
      missingDepartments.set(departmentId, (missingDepartments.get(departmentId) ?? 0) + 1);
      departmentId = null;
    }
    let groupId = row.groupId;
    if (groupId !== null && !known.groups.has(groupId)) {
      missingGroups.set(groupId, (missingGroups.get(groupId) ?? 0) + 1);
      groupId = null;
    }
    const upsert: ProductUpsert = {
      comax_item_id: row.comaxItemId,
      item_code: row.itemCode,
      name: row.name,
      department_id: departmentId,
      group_id: groupId,
    };
    (isPseudoItemCode(row.itemCode) ? pseudo : regular).push(upsert);
  }

  const issues: ParseIssue[] = [];
  for (const [id, count] of missingDepartments) {
    issues.push({
      lineNo: null,
      severity: "warning",
      reason: `מחלקה ${id} אינה רשומה במחלקות; ${count} פריטים נרשמו בלי מחלקה`,
    });
  }
  for (const [id, count] of missingGroups) {
    issues.push({
      lineNo: null,
      severity: "warning",
      reason: `קבוצה ${id} אינה רשומה בקבוצות; ${count} פריטים נרשמו בלי קבוצה`,
    });
  }
  return { regular, pseudo, issues };
}

// ───────────────────────── עזר ─────────────────────────

function rejected(lineNo: number, reason: string): ParseIssue {
  return { lineNo, severity: "rejected", reason };
}

function unknownStoreReason(comaxStoreId: number): string {
  return `מחסן לא מוכר: המספר ${comaxStoreId} אינו רשום כמספר פנימי של אף מחסן. השורה לא נכתבה`;
}
