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
import { round2, round3 } from "./text";
import type {
  AgentRow,
  CostKind,
  DailySaleRow,
  KupaHeaderRow,
  KupaLineRow,
  ParseIssue,
  ProductRow,
  ProductSupplierCoreRow,
  ProductSupplierRow,
  SaleLineCoreRow,
  SalesDailyCoreRow,
  StockBalanceRow,
  StockDailyCoreRow,
  StoreRow,
  SupplierRow,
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

// ───────────────────────── קובצי אב ─────────────────────────

export type ExistingStore = { id: number; comaxCode: number; comaxStoreId: number | null };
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
