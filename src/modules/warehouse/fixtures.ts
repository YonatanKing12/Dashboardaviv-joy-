/**
 * נתוני דוגמה לתצוגה המקדימה (‎/dev/preview/warehouse). מומצאים לגמרי.
 * ההמלצות עצמן לא כתובות כאן: הן מחושבות מהמלאי שבקובץ באותה פונקציה
 * שהמסך האמיתי משתמש בה, כך שהתצוגה מראה את ההתנהגות האמיתית.
 */
import { recommendTransfers, type MinMax } from "./domain/transfers";
import { toTransferLines } from "./domain/view";
import type { MinMaxScreenData, Option, ProductRow, ReportSummary, StoreDefaultRow, StoreInfo, TransferLine } from "./types";

export const STORES: StoreInfo[] = [
  { id: 1, name: "סניף א", role: "branch", order: 10 },
  { id: 2, name: "סניף ב", role: "branch", order: 20 },
  { id: 3, name: "סניף ג", role: "branch", order: 30 },
  { id: 4, name: "סניף ד", role: "branch", order: 40 },
  { id: 9, name: "מחסן מרכזי", role: "central", order: 90 },
  { id: 7, name: "מעבדה", role: "excluded", order: 95 },
];

export const DEPARTMENTS: Option[] = [
  { id: 1, name: "אביזרים" },
  { id: 2, name: "מכשירים" },
  { id: 3, name: "שמע" },
];

export const DEFAULTS: StoreDefaultRow[] = [
  { store_id: 1, min_qty: 5, max_qty: 12 },
  { store_id: 2, min_qty: 2, max_qty: 6 },
  { store_id: 3, min_qty: 2, max_qty: 6 },
  { store_id: 9, min_qty: 2, max_qty: 2 },
];

const DEPARTMENT_NAME = new Map(DEPARTMENTS.map((d) => [d.id, d.name]));

function product(id: number, name: string, departmentId: number, itemCode: string | null = String(7290000000000 + id)): ProductRow {
  return {
    id,
    name,
    item_code: itemCode,
    department_id: departmentId,
    department_name: DEPARTMENT_NAME.get(departmentId) ?? null,
  };
}

export const PRODUCTS: ProductRow[] = [
  product(101, "כבל טעינה לדוגמה 1 מטר", 1),
  product(102, "מטען קיר לדוגמה 20W", 1),
  product(103, "מגן מסך לדוגמה", 1),
  product(104, "כיסוי סיליקון לדוגמה, שחור", 1),
  product(105, "מעמד לרכב לדוגמה", 1, null),
  product(106, "סוללה ניידת לדוגמה 10,000", 1),
  product(107, "כיסוי ארנק מעור סינתטי לדוגמה עם מקום לשלושה כרטיסים, סגירה מגנטית ורצועת יד, כחול כהה", 1),
  product(201, "מכשיר לדוגמה 128GB", 2),
  product(202, "מכשיר לדוגמה 256GB", 2),
  product(203, "טאבלט לדוגמה 10 אינץ'", 2),
  product(301, "אוזניות אלחוטיות לדוגמה", 3),
  product(302, "רמקול נייד לדוגמה", 3),
  product(303, "אוזניות קשת לדוגמה", 3),
];

/** [פריט, מרכזי, א, ב, ג, ד]. כולל מלאי שלילי, עודף בסניף, ופריט שאין ממנו במרכז. */
const STOCK: Array<[number, number, number, number, number, number]> = [
  [101, 60, 1, 0, 2, 0],
  [102, 30, 4, 6, 1, 0],
  [103, 12, 0, 0, 0, 0],
  [104, 0, 1, 14, 2, 0],
  [105, 8, 12, 6, 6, 0],
  [106, 2, 0, 1, 1, 0],
  [107, 25, 2, 1, 0, 0],
  [201, 9, 1, 0, 0, 3],
  [202, 0, 0, 9, 1, 0],
  [203, 5, 5, 2, 2, 0],
  [301, 40, 3, -1, 0, 0],
  [302, 3, 6, 2, 3, 0],
  [303, 0, 0, 0, 0, 0],
];

const OVERRIDES = [
  { productId: 201, storeId: 1, min: 2, max: 3 },
  { productId: 201, storeId: 2, min: 1, max: 2 },
  { productId: 201, storeId: 3, min: 1, max: 2 },
  { productId: 202, storeId: 1, min: 2, max: 3 },
  { productId: 202, storeId: 2, min: 1, max: 2 },
  { productId: 203, storeId: 4, min: 1, max: 1 },
];

const STORE_COLUMNS = [9, 1, 2, 3, 4];

const result = recommendTransfers({
  stores: STORES,
  stock: STOCK.flatMap(([productId, ...quantities]) =>
    quantities.map((qty, i) => ({ productId, storeId: STORE_COLUMNS[i]!, qty })),
  ),
  defaults: new Map<number, MinMax>(DEFAULTS.map((d) => [d.store_id, { min: d.min_qty, max: d.max_qty }])),
  overrides: OVERRIDES,
});

export const LIVE_LINES: TransferLine[] = toTransferLines(
  result.transfers,
  new Map(PRODUCTS.map((p) => [p.id, { name: p.name, itemCode: p.item_code, departmentId: p.department_id }])),
);
export const SHORTAGE_COUNT = new Set(result.shortages.map((s) => s.productId)).size;

export const STOCK_DATE = "2026-12-08";

/** אותה רשימה כדוח שמור: בלי פרטי הדחיפות (לא נשמרים במסד), ועם כמה שורות שבוצעו. */
export function savedLines(doneEvery: number | "all" | "none"): TransferLine[] {
  return LIVE_LINES.map((line, i) => ({
    ...line,
    key: String(i + 1),
    lineId: i + 1,
    toMinQty: null,
    toStockBefore: null,
    toMin: null,
    done: doneEvery === "all" ? true : doneEvery === "none" ? false : i % doneEvery === 0,
  }));
}

export const REPORTS: ReportSummary[] = [
  {
    id: 12,
    title: "העברות, כל המחלקות",
    stockDate: STOCK_DATE,
    createdAt: "2026-12-09T07:40:00+02:00",
    createdByName: "משתמש לדוגמה",
    departmentName: null,
    lineCount: LIVE_LINES.length,
    doneCount: Math.ceil(LIVE_LINES.length / 3),
  },
  {
    id: 11,
    title: "העברות, אביזרים",
    stockDate: "2026-12-07",
    createdAt: "2026-12-08T08:05:00+02:00",
    createdByName: "משתמש לדוגמה",
    departmentName: "אביזרים",
    lineCount: 18,
    doneCount: 18,
  },
  {
    id: 10,
    title: null,
    stockDate: "2026-12-03",
    createdAt: "2026-12-04T09:12:00+02:00",
    createdByName: null,
    departmentName: null,
    lineCount: 31,
    doneCount: 0,
  },
];

type MinMaxPreview = MinMaxScreenData & {
  base: { stores: StoreInfo[]; defaults: StoreDefaultRow[]; canEdit: boolean };
};

export function minMaxFixture(options: { query: string; productId: number | null; canEdit: boolean }): MinMaxPreview {
  const defaultOf = new Map(DEFAULTS.map((d) => [d.store_id, d]));
  const found = PRODUCTS.find((p) => p.id === options.productId) ?? null;
  const stockRow = found ? STOCK.find(([id]) => id === found.id) : undefined;

  return {
    base: { stores: STORES, defaults: DEFAULTS, canEdit: options.canEdit },
    query: options.query,
    results:
      options.query.length >= 2
        ? PRODUCTS.filter((p) => p.name.includes(options.query) || (p.item_code ?? "").includes(options.query))
        : null,
    selected: found
      ? {
          product: found,
          stores: STORES.filter((s) => s.role !== "excluded").map((store) => {
            const override = OVERRIDES.find((o) => o.productId === found.id && o.storeId === store.id);
            const fallback = defaultOf.get(store.id);
            const column = STORE_COLUMNS.indexOf(store.id);
            return {
              store,
              // לסניף ד אין נתון מלאי בדוגמה, כדי להראות את המצב הזה.
              stock: store.id === 4 || !stockRow ? null : (stockRow[column + 1] ?? null),
              override: override ? { min: override.min, max: override.max } : null,
              fallback: fallback ? { min: fallback.min_qty, max: fallback.max_qty } : null,
            };
          }),
        }
      : null,
    overrides: OVERRIDES.map((o) => {
      const p = PRODUCTS.find((x) => x.id === o.productId)!;
      return { productId: o.productId, productName: p.name, itemCode: p.item_code, storeId: o.storeId, min: o.min, max: o.max };
    }),
    overrideCount: OVERRIDES.length,
    page: 1,
    pageCount: 1,
  };
}
