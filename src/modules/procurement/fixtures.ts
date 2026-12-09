/**
 * נתוני דוגמה לתצוגה המקדימה (/dev/preview/procurement). מומצאים לגמרי, ועוברים דרך אותן
 * פונקציות domain כמו הנתונים האמיתיים. כוללים את המקרים הקשים: שם ארוך, מלאי שלילי,
 * פריט בלי מחיר, פריט בלי ספק, פריט חדש, רשימה ריקה.
 */
import { resolveSettings, SETTING_DEFS } from "./domain/settings";
import {
  buildStuckList,
  buildSuggestions,
  orderTotal,
  paginate,
  stuckTotals,
  summarizeSuppliers,
  type ProductFacts,
} from "./domain/suggestions";
import type { ExcludedData, OrderDetail, OrdersData, SettingsData, StuckData, SupplierSuggestionData, SuppliersToOrderData } from "./types";

const TODAY = "2026-12-09";
// כל שבע ההגדרות קיימות, כמו במסד אחרי ההגירות. ?view=missing מציג את המצב שבו אחת חסרה.
const rows = SETTING_DEFS.map((def) => ({ key: def.key, value_number: def.fallback }));
const resolved = resolveSettings(rows);
const notes = { missingSettings: resolved.missing, truncated: false };

const SUPPLIERS = ["ספק לדוגמה א", "ספק לדוגמה ב", "ספק עם שם ארוך במיוחד לבדיקת שבירת שורות בע״מ", "ספק לדוגמה ד", "ספק לדוגמה ה"];

let nextId = 100;
function p(name: string, supplier: number | null, sold30d: number, stockQty: number, cost: number | null, extra: Partial<ProductFacts> = {}): ProductFacts {
  nextId += 1;
  return {
    productId: nextId,
    name,
    itemCode: String(7290000000000 + nextId),
    departmentName: "מחלקה לדוגמה",
    isActive: true,
    stockQty,
    stockValue: cost === null || stockQty <= 0 ? null : stockQty * cost,
    sold30d,
    sold60d: sold30d * 2,
    sold90d: sold30d * 3,
    lastSaleDate: sold30d > 0 ? "2026-12-08" : "2026-02-01",
    firstReceiptDate: "2025-03-01",
    lastUnitCost: cost,
    supplierId: supplier,
    supplierName: supplier === null ? null : (SUPPLIERS[supplier - 1] ?? null),
    ...extra,
  };
}

const PRODUCTS: ProductFacts[] = [
  p("טלפון לדוגמה 256GB שחור", 1, 42, 3, 3150),
  p("טלפון לדוגמה 128GB כחול", 1, 18, 0, 2480),
  p("טלפון לדוגמה 512GB עם שם ארוך מאוד שנועד לבדוק מה קורה כשהשורה נשברת לשתיים או לשלוש", 1, 9, 2, 4390),
  p("אוזניות לדוגמה", 1, 60, 22, 310),
  p("מטען מהיר לדוגמה", 1, 75, -4, 48),
  p("שעון חכם לדוגמה", 1, 12, 9, 890, { firstReceiptDate: "2026-11-29" }),
  p("כיסוי לדוגמה שקוף", 2, 140, 30, 12),
  p("מגן מסך לדוגמה", 2, 95, 0, 9),
  p("כבל לדוגמה 2 מטר", 2, 50, 20, null),
  p("רמקול לדוגמה", 3, 14, 4, 260),
  p("טאבלט לדוגמה", 3, 6, 1, 1720),
  p("מקלדת לדוגמה", 4, 20, 6, 185),
  p("עכבר לדוגמה", 4, 1, 0, 95),
  p("סוללה ניידת לדוגמה", 5, 33, 12, 110),
  p("פריט לדוגמה בלי ספק", null, 8, 1, 140),
  // עודפים ומלאי שלא זז
  p("מחשב נייד לדוגמה דגם קודם", 3, 0, 6, 3900),
  p("מסך לדוגמה 27 אינץ׳", 4, 3, 40, 720),
  p("קונסולה לדוגמה", 5, 0, 4, 1650, { lastSaleDate: null }),
  p("כיסוי לדוגמה דגם ישן", 2, 0, 180, 11),
  p("מדפסת לדוגמה", 4, 0, 2, null, { lastSaleDate: "2025-11-01" }),
  p("אוזניות לדוגמה דגם קודם", 1, 2, 55, 240),
  p("מצלמה לדוגמה", 5, 30, 400, 95),
];

const ctx = { settings: resolved.settings, today: TODAY, onOrder: new Map([[104, 10]]) };
const lines = buildSuggestions(PRODUCTS, ctx);

export function fixtureSuppliers(): SuppliersToOrderData {
  const all = summarizeSuppliers(lines);
  const total = orderTotal(lines.map((line) => ({ qty: line.suggestedQty, unitCost: line.unitCost })));
  return {
    suppliers: all,
    page: 1,
    pages: 1,
    totalSuppliers: all.filter((supplier) => supplier.supplierId !== null).length,
    totalItems: lines.length,
    urgentItems: lines.filter((line) => line.urgency === "urgent").length,
    totalAmount: total.amount,
    linesWithoutCost: total.linesWithoutCost,
    settings: resolved.settings,
    notes,
  };
}

export function fixtureSuppliersEmpty(): SuppliersToOrderData {
  return { ...fixtureSuppliers(), suppliers: [], totalSuppliers: 0, totalItems: 0, urgentItems: 0, totalAmount: null, linesWithoutCost: 0, notes: { missingSettings: [], truncated: false } };
}

export function fixtureSuggestion(supplierId: number | null = 1): SupplierSuggestionData {
  const own = lines.filter((line) => line.supplierId === supplierId);
  return {
    supplierId,
    supplierName: supplierId === null ? "בלי ספק ידוע" : (SUPPLIERS[supplierId - 1] ?? "ספק לדוגמה"),
    lines: own,
    offers: own[0]
      ? [
          { id: 1, productId: own[0].productId, supplierName: "ספק לדוגמה ב", unitCost: 3095.5, offeredOn: "2026-12-02", notes: null },
          { id: 2, productId: own[0].productId, supplierName: "ספק מזדמן לדוגמה", unitCost: 3120, offeredOn: "2026-11-20", notes: null },
        ]
      : [],
    settings: resolved.settings,
    notes,
  };
}

export function fixtureOrder(): OrderDetail {
  const own = lines.filter((line) => line.supplierId === 1);
  const view = own.map((line, index) => ({
    productId: line.productId,
    name: line.name,
    itemCode: line.itemCode,
    qty: line.suggestedQty + (index === 0 ? 5 : 0),
    suggestedQty: line.suggestedQty,
    unitCost: line.unitCost,
  }));
  view.push({ productId: 999, name: "פריט לדוגמה בלי מחיר", itemCode: null, qty: 4, suggestedQty: 4, unitCost: null });
  return {
    id: 1042,
    supplierName: SUPPLIERS[0] ?? "",
    status: "sent",
    createdAt: "2026-12-07T09:30:00+02:00",
    sentAt: "2026-12-07T11:00:00+02:00",
    horizonDays: 14,
    notes: null,
    lines: view,
    total: orderTotal(view),
  };
}

export function fixtureOrders(): OrdersData {
  const order = fixtureOrder();
  return {
    orders: [
      { id: 1043, supplierName: SUPPLIERS[2] ?? "", status: "draft", createdAt: "2026-12-09T08:10:00+02:00", total: { amount: 4680, linesWithoutCost: 0, lines: 2, units: 11 } },
      { id: order.id, supplierName: order.supplierName, status: "sent", createdAt: order.createdAt, total: order.total },
      { id: 1041, supplierName: SUPPLIERS[1] ?? "", status: "received", createdAt: "2026-11-28T14:00:00+02:00", total: { amount: 1215, linesWithoutCost: 1, lines: 3, units: 160 } },
      { id: 1040, supplierName: SUPPLIERS[3] ?? "", status: "canceled", createdAt: "2026-11-21T10:00:00+02:00", total: { amount: null, linesWithoutCost: 1, lines: 1, units: 6 } },
    ],
    page: 1,
    pages: 1,
    total: 4,
  };
}

export function fixtureStuck(): StuckData {
  const all = buildStuckList(PRODUCTS, ctx);
  const paged = paginate(all, 1, 40);
  return { lines: paged.rows, page: 1, pages: 3, totals: stuckTotals(all), settings: resolved.settings, notes };
}

/** פריטים שסומנו "לא להזמין יותר". empty: אף פריט לא סומן. */
export function fixtureExcluded(empty = false): ExcludedData {
  if (empty) return { items: [], truncated: false };
  return {
    items: [
      { productId: 901, name: "טלפון לדוגמה, דגם שיצא מהמגוון", itemCode: "7290000000901", reason: "דגם שיצא מהמגוון", updatedAt: "2026-12-02T10:15:00+02:00" },
      {
        productId: 902,
        name: "אביזר לדוגמה עם שם ארוך מאוד שנועד לבדוק מה קורה כשהשורה נשברת לשתיים או לשלוש שורות",
        itemCode: "7290000000902",
        reason: "מגיע מלקוחות בהחלפה ולא מספק, אז אין ממי להזמין אותו בכלל",
        updatedAt: "2026-11-20T16:40:00+02:00",
      },
      { productId: 903, name: "כיסוי לדוגמה ישן", itemCode: null, reason: null, updatedAt: null },
    ],
    truncated: false,
  };
}

/** missingWindow: המצב החריג שבו שורת חלון התצפית נמחקה מהמסד. */
export function fixtureSettings(canEdit: boolean, missingWindow = false): SettingsData {
  return {
    canEdit,
    fields: SETTING_DEFS.map((def) => ({
      key: def.key,
      label: def.label,
      unit: def.unit,
      min: def.min,
      max: def.max,
      value: def.fallback,
      isMissing: missingWindow && def.key === "procurement.velocity_window_days",
      options: def.options ? [...def.options] : null,
    })),
  };
}
