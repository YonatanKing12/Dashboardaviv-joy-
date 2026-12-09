/**
 * מהנתונים של פריט לרשימות שהמסכים מציגים: הצעת הזמנה, סיכום לפי ספק, ורשימת העודפים.
 *
 * כללים:
 * - הכמות מחושבת רק ב-computeOrderQty (order-qty.ts), והעודפים רק ב-classifyStuck (stuck.ts).
 *   הקובץ הזה מחבר בין נתוני הפריט לשתי הפונקציות, ולא מחשב כמות בעצמו.
 * - הספק של פריט הוא הספק שממנו נקנה בפעם האחרונה. במערכת הישנה ההזמנה קובצה לפי "הספק הזול"
 *   מהיסטוריית הקניות; הנתון הזה לא קיים בסכמה החדשה.
 * - מחיר היחידה המשוער הוא מחיר הקנייה האחרון. כשאין, הסכום של השורה הוא "אין נתון" והיא
 *   לא נכנסת לסכום הספק; המסך מציין כמה שורות כאלה יש.
 * - פריט שסומן "לא להזמין" (app.product_settings) לא מקבל הצעה. הוא עדיין נכנס לרשימת העודפים.
 * - פריט לא פעיל בקומקס לא מקבל הצעה.
 * - סדר הדחיפות של ספקים: קודם מי שיש לו יותר פריטים דחופים, ואז לפי הסכום המשוער.
 * - "ימים מאז" נספרים מיום הנתונים האחרון שהועבר (today), לפי תאריכי לוח.
 */
import { computeOrderQty, type OrderUrgency } from "./order-qty";
import type { ProcurementSettings } from "./settings";
import { byStuckValueDesc, classifyStuck, type StuckKind } from "./stuck";

export type ProductFacts = {
  productId: number;
  name: string;
  itemCode: string | null;
  departmentName: string | null;
  isActive: boolean;
  stockQty: number;
  stockValue: number | null;
  sold30d: number;
  sold60d: number;
  sold90d: number;
  lastSaleDate: string | null;
  firstReceiptDate: string | null;
  lastUnitCost: number | null;
  supplierId: number | null;
  supplierName: string | null;
};

export type SuggestionContext = {
  settings: ProcurementSettings;
  /** תאריך בצורת YYYY-MM-DD. */
  today: string;
  /** יחידות בדרך לכל פריט (הזמנות שנשלחו ועוד לא התקבלו). */
  onOrder?: ReadonlyMap<number, number>;
  /** פריטים שסומנו "לא להזמין". */
  excluded?: ReadonlySet<number>;
};

export type SuggestionLine = {
  productId: number;
  name: string;
  itemCode: string | null;
  supplierId: number | null;
  supplierName: string | null;
  suggestedQty: number;
  urgency: Exclude<OrderUrgency, "none">;
  unitCost: number | null;
  /** ההסבר: מה נמכר, מה יש, לכמה זה מספיק. */
  soldInWindow: number;
  windowDays: number;
  daysMeasured: number;
  shortHistory: boolean;
  ratePerDay: number;
  stockQty: number;
  stockIsNegative: boolean;
  onOrderQty: number;
  coverDays: number | null;
};

const DAY_MS = 86_400_000;

/** ימים בין שני תאריכי לוח (YYYY-MM-DD). null כשאחד מהם חסר או לא תקין. */
export function daysBetween(from: string | null, to: string): number | null {
  if (!from) return null;
  const a = Date.parse(`${from.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${to.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / DAY_MS);
}

export function soldInWindow(product: ProductFacts, windowDays: number): number {
  if (windowDays >= 90) return product.sold90d;
  if (windowDays >= 60) return product.sold60d;
  return product.sold30d;
}

function measure(product: ProductFacts, ctx: SuggestionContext) {
  const { settings } = ctx;
  return computeOrderQty({
    soldInWindow: soldInWindow(product, settings.windowDays),
    windowDays: settings.windowDays,
    daysSinceFirstReceipt: daysBetween(product.firstReceiptDate, ctx.today),
    stockQty: product.stockQty,
    onOrderQty: ctx.onOrder?.get(product.productId) ?? null,
    horizonDays: settings.horizonDays,
    reorderDays: settings.reorderDays,
    urgentDays: settings.urgentDays,
  });
}

const URGENCY_RANK: Record<SuggestionLine["urgency"], number> = { urgent: 0, soon: 1 };

/** הצעת ההזמנה: רק פריטים שצריך להזמין, הדחופים קודם, ואז לפי ימי הכיסוי. */
export function buildSuggestions(products: readonly ProductFacts[], ctx: SuggestionContext): SuggestionLine[] {
  const lines: SuggestionLine[] = [];
  for (const product of products) {
    if (!product.isActive || ctx.excluded?.has(product.productId)) continue;
    const result = measure(product, ctx);
    if (result.qty <= 0 || result.urgency === "none") continue;
    lines.push({
      productId: product.productId,
      name: product.name,
      itemCode: product.itemCode,
      supplierId: product.supplierId,
      supplierName: product.supplierName,
      suggestedQty: result.qty,
      urgency: result.urgency,
      unitCost: product.lastUnitCost !== null && product.lastUnitCost > 0 ? product.lastUnitCost : null,
      soldInWindow: Math.max(0, soldInWindow(product, ctx.settings.windowDays)),
      windowDays: ctx.settings.windowDays,
      daysMeasured: result.daysMeasured,
      shortHistory: result.shortHistory,
      ratePerDay: result.ratePerDay,
      stockQty: result.stockUsed,
      stockIsNegative: product.stockQty < 0,
      onOrderQty: result.onOrderUsed,
      coverDays: result.coverDays,
    });
  }
  return lines.sort(
    (a, b) =>
      URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] ||
      (a.coverDays ?? 0) - (b.coverDays ?? 0) ||
      a.name.localeCompare(b.name, "he"),
  );
}

export type OrderTotal = {
  /** סכום השורות שיש להן מחיר. null כשלאף שורה אין מחיר. */
  amount: number | null;
  /** כמה שורות בלי מחיר, שלא נכנסו לסכום. */
  linesWithoutCost: number;
  lines: number;
  units: number;
};

/** סכום הזמנה. אותה פונקציה למסך, להזמנה השמורה ולהדפסה. */
export function orderTotal(lines: ReadonlyArray<{ qty: number; unitCost: number | null }>): OrderTotal {
  let amount = 0;
  let priced = 0;
  let units = 0;
  let count = 0;
  for (const line of lines) {
    if (!(line.qty > 0)) continue;
    count += 1;
    units += line.qty;
    if (line.unitCost !== null && Number.isFinite(line.unitCost)) {
      amount += line.qty * line.unitCost;
      priced += 1;
    }
  }
  return {
    amount: priced > 0 ? Math.round(amount * 100) / 100 : null,
    linesWithoutCost: count - priced,
    lines: count,
    units,
  };
}

export type SupplierSummary = {
  supplierId: number | null;
  supplierName: string | null;
  items: number;
  urgentItems: number;
  amount: number | null;
  linesWithoutCost: number;
};

/** ספקים שצריך להזמין מהם, לפי דחיפות. פריטים בלי ספק ידוע מקובצים לשורה אחת, בסוף. */
export function summarizeSuppliers(lines: readonly SuggestionLine[]): SupplierSummary[] {
  const groups = new Map<number | null, SuggestionLine[]>();
  for (const line of lines) {
    const group = groups.get(line.supplierId);
    if (group) group.push(line);
    else groups.set(line.supplierId, [line]);
  }
  const summaries: SupplierSummary[] = [];
  for (const [supplierId, group] of groups) {
    const total = orderTotal(group.map((line) => ({ qty: line.suggestedQty, unitCost: line.unitCost })));
    summaries.push({
      supplierId,
      supplierName: group[0]?.supplierName ?? null,
      items: group.length,
      urgentItems: group.filter((line) => line.urgency === "urgent").length,
      amount: total.amount,
      linesWithoutCost: total.linesWithoutCost,
    });
  }
  return summaries.sort(
    (a, b) =>
      Number(a.supplierId === null) - Number(b.supplierId === null) ||
      b.urgentItems - a.urgentItems ||
      (b.amount ?? 0) - (a.amount ?? 0) ||
      b.items - a.items,
  );
}

export type StuckLine = {
  productId: number;
  name: string;
  itemCode: string | null;
  departmentName: string | null;
  supplierName: string | null;
  kind: StuckKind;
  stockQty: number;
  stuckQty: number;
  stuckValue: number | null;
  daysSinceLastSale: number | null;
  coverDays: number | null;
};

/** עודפים ומלאי שלא זז, ברשימה אחת, לפי הכסף שתקוע. */
export function buildStuckList(products: readonly ProductFacts[], ctx: SuggestionContext): StuckLine[] {
  const lines: StuckLine[] = [];
  for (const product of products) {
    const measured = measure(product, ctx);
    const daysSinceLastSale = daysBetween(product.lastSaleDate, ctx.today);
    const result = classifyStuck({
      stockQty: product.stockQty,
      stockValue: product.stockValue,
      lastUnitCost: product.lastUnitCost,
      ratePerDay: measured.ratePerDay,
      daysSinceLastSale,
      daysSinceFirstReceipt: daysBetween(product.firstReceiptDate, ctx.today),
      overstockDays: ctx.settings.overstockDays,
      deadDays: ctx.settings.deadDays,
      newProductGraceDays: ctx.settings.newProductGraceDays,
    });
    if (!result) continue;
    lines.push({
      productId: product.productId,
      name: product.name,
      itemCode: product.itemCode,
      departmentName: product.departmentName,
      supplierName: product.supplierName,
      kind: result.kind,
      stockQty: product.stockQty,
      stuckQty: result.stuckQty,
      stuckValue: result.stuckValue,
      daysSinceLastSale,
      coverDays: result.coverDays,
    });
  }
  return lines.sort(byStuckValueDesc);
}

export type StuckTotals = {
  items: number;
  /** סך הכסף שתקוע, מהשורות שיש להן מחיר. null כשאין אף שורה עם מחיר. */
  value: number | null;
  notMovingValue: number | null;
  overstockValue: number | null;
  itemsWithoutCost: number;
  /** כמה יחידות תקועות שייכות לפריטים בלי מחיר, ולכן אינן בסכום. */
  unitsWithoutCost: number;
};

export function stuckTotals(lines: readonly StuckLine[]): StuckTotals {
  const sum = (subset: readonly StuckLine[]) => {
    const priced = subset.filter((line) => line.stuckValue !== null);
    return priced.length > 0 ? priced.reduce((total, line) => total + (line.stuckValue ?? 0), 0) : null;
  };
  return {
    items: lines.length,
    value: sum(lines),
    notMovingValue: sum(lines.filter((line) => line.kind === "not_moving")),
    overstockValue: sum(lines.filter((line) => line.kind === "overstock")),
    itemsWithoutCost: lines.filter((line) => line.stuckValue === null).length,
    unitsWithoutCost: lines.filter((line) => line.stuckValue === null).reduce((total, line) => total + line.stuckQty, 0),
  };
}

/** דפדוף של רשימה שכבר בזיכרון השרת. העמוד הראשון הוא 1. */
export function paginate<T>(items: readonly T[], page: number, pageSize: number): { rows: T[]; page: number; pages: number; total: number } {
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(Math.max(1, Math.floor(page) || 1), pages);
  return { rows: items.slice((current - 1) * pageSize, current * pageSize), page: current, pages, total: items.length };
}
