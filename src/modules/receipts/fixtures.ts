/**
 * נתוני דוגמה לתצוגה המקדימה (/dev/preview/receipts). מומצאים לגמרי: אין כאן שם של
 * ספק, מוצר, עובד או סכום אמיתי. התאריכים יחסיים להיום, כדי שהתצוגה תיראה חיה.
 * השורות עוברות דרך אותו domain כמו נתוני אמת, כך שהמצבים בתצוגה הם מצבים אמיתיים.
 */
import { rankTransferTargets, type StoreInfo, type StoreSales, type TransferTarget } from "./domain/decision";
import { takeWholeReceipts } from "./domain/receipt-groups";
import { sortByUrgency, sortStuck, toReceiptLine, type ReceiptLine } from "./domain/receipt-status";
import { readSettings, type ReceiptSettings } from "./domain/settings";
import type { FollowUp, ReceiptsPageData, TodayData } from "./view-models";
import type { DecisionAction, DecisionExecution, OpeningStockBasis, ReceiptAlertRow } from "./types";

const WINDOW_DAYS = 14;
const ALERT_DAYS = 3;

const SETTING_ROWS = [
  { key: "receipts.return_window_days", value_number: WINDOW_DAYS },
  { key: "receipts.alert_days_before", value_number: ALERT_DAYS },
  { key: "receipts.min_unit_cost", value_number: 1000 },
  { key: "receipts.min_sold_pct", value_number: 50 },
];

export const fixtureSettings: ReceiptSettings = readSettings(SETTING_ROWS);

function day(offset: number): string {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

const STORES: StoreInfo[] = [
  { id: 1, name: "מחסן ראשי", kind: "backroom", isActive: true, displayOrder: 1 },
  { id: 2, name: "סניף א", kind: "branch", isActive: true, displayOrder: 2 },
  { id: 3, name: "סניף ב", kind: "branch", isActive: true, displayOrder: 3 },
  { id: 4, name: "סניף ג", kind: "branch", isActive: true, displayOrder: 4 },
  { id: 5, name: "סניף ד", kind: "branch", isActive: true, displayOrder: 5 },
  { id: 6, name: "סניף ה, בקומת הכניסה של המרכז המסחרי", kind: "branch", isActive: true, displayOrder: 6 },
];
const storeName = (id: number) => STORES.find((store) => store.id === id)?.name ?? "";

type Seed = {
  line: number;
  receipt: number;
  supplier: string;
  store: number;
  product: string;
  /** לפני כמה ימים נכנסה. */
  age: number;
  cost: number;
  received: number;
  sold: number;
  /** תאריך החזרה שנקבע ידנית, בימים מהיום. */
  overrideIn?: number;
  /** על מה נשען "נמכר". בלי ערך: תמונת מלאי מלפני הקליטה. */
  basis?: OpeningStockBasis;
  decision?: {
    id: number;
    action: DecisionAction;
    execution: DecisionExecution;
    daysAgo: number;
    target?: number;
    discountPct?: number;
    note?: string;
  };
};

const SEEDS: Seed[] = [
  // דורשות החלטה
  { line: 101, receipt: 11, supplier: "ספק לדוגמה א", store: 1, product: "רמקול נייד לדוגמה, דגם גדול", age: 14, cost: 1800, received: 4, sold: 1 },
  { line: 102, receipt: 12, supplier: "ספק לדוגמה ב", store: 2, product: "טלפון לדוגמה 256GB שחור", age: 13, cost: 3950, received: 6, sold: 0, basis: "unknown" },
  {
    line: 103,
    receipt: 13,
    supplier: "ספק לדוגמה עם שם ארוך במיוחד בע״מ, סחר והפצה",
    store: 1,
    product: "מסך מחשב לדוגמה 34 אינץ׳ קעור עם שם מוצר ארוך מאוד שנשבר לשתי שורות",
    age: 12,
    cost: 2490.5,
    received: 2,
    sold: 0,
  },
  { line: 104, receipt: 13, supplier: "ספק לדוגמה עם שם ארוך במיוחד בע״מ, סחר והפצה", store: 1, product: "אוזניות לדוגמה, מהדורה מיוחדת", age: 12, cost: 1290, received: 10, sold: 3, basis: "back_calculated" },
  { line: 105, receipt: 14, supplier: "ספק לדוגמה ג", store: 3, product: "שעון חכם לדוגמה", age: 4, cost: 1650, received: 5, sold: 1, overrideIn: 3 },
  // במעקב
  { line: 111, receipt: 15, supplier: "ספק לדוגמה א", store: 1, product: "טאבלט לדוגמה 11 אינץ׳", age: 6, cost: 2200, received: 8, sold: 2 },
  { line: 112, receipt: 15, supplier: "ספק לדוגמה א", store: 1, product: "מקלדת מכנית לדוגמה", age: 6, cost: 1100, received: 3, sold: 3 },
  { line: 113, receipt: 16, supplier: "ספק לדוגמה ב", store: 4, product: "מחשב נייד לדוגמה 16GB", age: 2, cost: 4800, received: 3, sold: 0 },
  { line: 114, receipt: 16, supplier: "ספק לדוגמה ב", store: 4, product: "כבל טעינה לדוגמה", age: 2, cost: 35, received: 40, sold: 6 },
  // החלון נסגר
  { line: 121, receipt: 17, supplier: "ספק לדוגמה ג", store: 1, product: "רמקול קולנוע ביתי לדוגמה", age: 75, cost: 3200, received: 4, sold: 1 },
  { line: 122, receipt: 18, supplier: "ספק לדוגמה א", store: 2, product: "מצלמת אקסטרים לדוגמה", age: 31, cost: 1450, received: 6, sold: 4 },
  { line: 123, receipt: 19, supplier: "ספק לדוגמה ב", store: 5, product: "קונסולת משחק לדוגמה", age: 22, cost: 1999, received: 2, sold: 1 },
  { line: 124, receipt: 19, supplier: "ספק לדוגמה ב", store: 5, product: "בקר משחק לדוגמה, מהדורת אספנים", age: 22, cost: 1050, received: 1, sold: 0 },
  { line: 125, receipt: 20, supplier: "ספק לדוגמה ג", store: 3, product: "מקרן לדוגמה", age: 16, cost: 2750, received: 1, sold: 0 },
  // החלטות
  { line: 131, receipt: 21, supplier: "ספק לדוגמה א", store: 1, product: "סאונדבר לדוגמה", age: 15, cost: 2100, received: 3, sold: 1, decision: { id: 901, action: "return_to_supplier", execution: "pending", daysAgo: 2, note: "תואם עם הספק בטלפון, האיסוף ביום ראשון" } },
  { line: 132, receipt: 22, supplier: "ספק לדוגמה ב", store: 2, product: "רחפן לדוגמה", age: 19, cost: 3400, received: 2, sold: 0, decision: { id: 902, action: "transfer", execution: "pending", daysAgo: 1, target: 4 } },
  { line: 133, receipt: 22, supplier: "ספק לדוגמה ב", store: 2, product: "משקפי מציאות מדומה לדוגמה", age: 19, cost: 1890, received: 2, sold: 2, decision: { id: 903, action: "discount", execution: "pending", daysAgo: 5, discountPct: 15, note: "עד סוף החודש" } },
  { line: 134, receipt: 23, supplier: "ספק לדוגמה ג", store: 4, product: "מדפסת לדוגמה", age: 40, cost: 1300, received: 2, sold: 1, decision: { id: 904, action: "keep", execution: "done", daysAgo: 28 } },
];

function toRow(seed: Seed): ReceiptAlertRow {
  const remaining = seed.received - seed.sold;
  const deadlineIn = seed.overrideIn ?? WINDOW_DAYS - seed.age;
  return {
    receipt_line_id: seed.line,
    receipt_id: seed.receipt,
    doc_number: String(47000 + seed.receipt),
    supplier_id: seed.receipt,
    supplier_name: seed.supplier,
    store_id: seed.store,
    store_name: storeName(seed.store),
    product_id: seed.line,
    product_name: seed.product,
    item_code: `X-${seed.line}`,
    received_on: day(-seed.age),
    unit_cost: seed.cost,
    qty_received: seed.received,
    qty_sold: seed.sold,
    qty_remaining: remaining,
    remaining_value: Math.round(remaining * seed.cost * 100) / 100,
    last_sale_date: seed.sold > 0 ? day(-1) : null,
    as_of_date: day(-1),
    deadline_overridden: seed.overrideIn !== undefined,
    return_deadline: day(deadlineIn),
    alert_from: day(deadlineIn - ALERT_DAYS),
    days_left: deadlineIn,
    above_cost_threshold: seed.cost > 1000,
    decision_id: seed.decision?.id ?? null,
    decision_action: seed.decision?.action ?? null,
    decision_execution: seed.decision?.execution ?? null,
    decision_by: seed.decision ? "user-1" : null,
    decision_at: seed.decision ? `${day(-seed.decision.daysAgo)}T09:30:00Z` : null,
    decision_target_store_id: seed.decision?.target ?? null,
    decision_note: seed.decision?.note ?? null,
    decision_qty: null,
    decision_discount_pct: seed.decision?.discountPct ?? null,
    opening_stock_basis: seed.basis ?? "snapshot_before",
  };
}

const LINES: ReceiptLine[] = SEEDS.map((seed) => toReceiptLine(toRow(seed), fixtureSettings));

/** מכירות לפי סניף, רק לכמה מוצרים: לשאר הסניפים יופיעו עם "לא מכר". */
const SALES: StoreSales[] = [
  { productId: 101, storeId: 3, sold30d: 4, sold90d: 11, stockQty: 1 },
  { productId: 101, storeId: 2, sold30d: 1, sold90d: 3, stockQty: 2 },
  { productId: 101, storeId: 5, sold30d: 0, sold90d: 1, stockQty: 0 },
  { productId: 102, storeId: 4, sold30d: 6, sold90d: 14, stockQty: 0 },
  { productId: 102, storeId: 3, sold30d: 2, sold90d: 9, stockQty: 3 },
  { productId: 121, storeId: 4, sold30d: 1, sold90d: 2, stockQty: 0 },
  { productId: 122, storeId: 6, sold30d: 3, sold90d: 5, stockQty: 1 },
];

function followUps(): FollowUp[] {
  return LINES.filter((line) => line.status === "decided_pending" && line.decision).map((line) => {
    const decision = line.decision as NonNullable<ReceiptLine["decision"]>;
    return {
      decisionId: decision.id,
      line,
      action: decision.action,
      targetStoreName: decision.targetStoreId !== null ? storeName(decision.targetStoreId) : null,
      discountPct: decision.discountPct,
      note: decision.note,
      decidedByName: decision.id === 903 ? null : "משתמש לדוגמה",
      decidedAt: decision.at,
    };
  });
}

function targetsFor(lines: ReceiptLine[]): Record<number, TransferTarget[]> {
  return Object.fromEntries(lines.map((line) => [line.lineId, rankTransferTargets(line.productId, line.storeId, STORES, SALES)]));
}

/** המסך הראשי במצב רגיל: יש מה להחליט, יש מעקב, ויש תקועים. */
export function fixtureToday(): TodayData {
  const needsDecision = sortByUrgency(LINES.filter((line) => line.status === "needs_decision"));
  const watching = sortByUrgency(LINES.filter((line) => line.status === "watching"));
  const stuck = sortStuck(LINES.filter((line) => line.status === "window_closed"));
  return {
    settings: fixtureSettings,
    needsDecision,
    watchingCount: watching.length,
    nextWatching: watching[0] ?? null,
    inWindowTruncated: false,
    stuck,
    stuckCount: stuck.length,
    followUps: followUps(),
    transferTargets: targetsFor([...needsDecision, ...stuck]),
    salesThrough: day(-1),
    hasAnyReceipts: true,
  };
}

/** אין היום מה להחליט, אבל יש שורות במעקב. */
export function fixtureQuietDay(): TodayData {
  const today = fixtureToday();
  return { ...today, needsDecision: [], followUps: [], stuck: [], stuckCount: 0, transferTargets: {} };
}

/** עוד לא נטענו תעודות. */
export function fixtureNoReceipts(): TodayData {
  return {
    ...fixtureQuietDay(),
    watchingCount: 0,
    nextWatching: null,
    salesThrough: null,
    hasAnyReceipts: false,
  };
}

/** חסרה הגדרה במסד. */
export function fixtureMissingSettings(): TodayData {
  return { ...fixtureQuietDay(), settings: readSettings(SETTING_ROWS.slice(1)) };
}

/** רשימת כל הקליטות: שורות מעל הסף, מהחדשה לישנה. */
export function fixtureReceiptsPage(empty = false): ReceiptsPageData {
  if (empty) return { settings: fixtureSettings, groups: [], offset: 0, nextOffset: null };
  const lines = LINES.filter((line) => line.aboveCostThreshold).sort(
    (a, b) => b.receivedOn.localeCompare(a.receivedOn) || b.receiptId - a.receiptId || a.lineId - b.lineId,
  );
  const page = takeWholeReceipts(lines, 0, lines.length);
  return { settings: fixtureSettings, groups: page.groups, offset: 0, nextOffset: page.nextOffset };
}
