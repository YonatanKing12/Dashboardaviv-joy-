/**
 * נתוני דוגמה לתצוגה המקדימה (/dev/preview/cellcom). הכול מומצא: סניפים, עובדים, ספק,
 * מספרי IMEI, סכומים ותעריף העמלה. שום ערך כאן אינו נתון אמיתי של העסק.
 * כולל את המקרים הקשים: שם ארוך, מכירה מבוטלת, מכירה בלי IMEI, דגם "אחר", יתרה שלילית.
 */
import { rateForDate, summarizeMonthly, type CommissionRate, type MonthlyAgentSales } from "./domain/commission";
import { keyForText } from "./domain/model";
import { summarizeOwed } from "./domain/owed";
import { summarizeStock, type StockLine } from "./domain/stock";
import type { CellcomAliasRow, CellcomModelRow, CellcomRateRow, CellcomSaleRow, Named, SaleFormModel } from "./types";

export const FIXTURE_TODAY = "2026-12-09";
export const FIXTURE_MONTH = "2026-12";

export const fixtureBranches: Named[] = [
  { id: 1, name: "סניף א" },
  { id: 2, name: "סניף ב" },
  { id: 3, name: "סניף ג" },
];

export const fixtureEmployees: Array<Named & { storeId: number }> = [
  { id: 11, name: "עובד 1", storeId: 1 },
  { id: 12, name: "עובד 2", storeId: 1 },
  { id: 21, name: "עובדת 3 עם שם משפחה ארוך במיוחד", storeId: 2 },
  { id: 31, name: "עובד 4", storeId: 3 },
];

const MODEL_LABELS: Array<[string, number | null]> = [
  ["iPhone 18 Pro Max 256 — Silver", 5600],
  ["iPhone 18 Pro Max 256 — Black", 5600],
  ["iPhone 18 Pro Max 512 — Silver", 6400],
  ["iPhone 18 Pro Max 1TB — Black", 7300],
  ["iPhone 18 Pro 256 — Silver", 4900],
  ["iPhone 18 Pro 256 — Black", 4900],
  ["iPhone 18 Pro 512 — Burgundy", 5700],
  ["iPhone 17 Pro 256 — Silver", 4300],
  ["iPhone 17 Pro 256 — Deep Blue", 4300],
  ["iPhone 17 256 — Black", 3500],
  ["iPhone 17 256 — White", 3500],
  ["iPhone 17 256 — Lavender", 3500],
  ["iPhone 16 128 — Black", 2900],
  ["iPhone 16 128 — Pink", null],
];

export const fixtureModels: CellcomModelRow[] = MODEL_LABELS.map(([label, price], index) => ({
  key: keyForText(label),
  label,
  sale_price: price,
  is_active: index !== 13,
  sort_order: 100 + index,
}));

export const fixtureFormModels: SaleFormModel[] = fixtureModels
  .filter((m) => m.is_active)
  .map((m) => ({ key: m.key, label: m.label, salePrice: m.sale_price }));

// תעריף מומצא, לא העמלה האמיתית.
export const fixtureRates: CellcomRateRow[] = [
  { valid_from: "2026-11-01", amount_per_unit: 300, note: null },
  { valid_from: "2026-01-01", amount_per_unit: 250, note: null },
];

const sale = (
  id: number,
  day: number,
  time: string,
  employee: number,
  store: number,
  modelIndex: number | null,
  amount: number,
  serial: string | null,
  payment: string | null,
  extra: Partial<CellcomSaleRow> = {},
): CellcomSaleRow => ({
  id,
  sale_date: `2026-12-${String(day).padStart(2, "0")}`,
  store_id: store,
  employee_id: employee,
  model_key: modelIndex === null ? null : (fixtureModels[modelIndex]?.key ?? null),
  model_text: modelIndex === null ? "מכשיר ישן מהמלאי, לפי בקשה מיוחדת של הלקוח" : (fixtureModels[modelIndex]?.label ?? ""),
  amount,
  serial,
  payment_type: payment,
  status: "active",
  void_reason: null,
  created_at: `2026-12-${String(day).padStart(2, "0")}T${time}:00+02:00`,
  ...extra,
});

/** המכירות של החודש, מהחדשה לישנה. */
export const fixtureSales: CellcomSaleRow[] = [
  sale(109, 9, "14:32", 11, 1, 0, 5600, "490154203237518", "credit"),
  sale(108, 9, "12:05", 11, 1, 9, 3500, "356938035643809", "cash"),
  sale(107, 9, "10:41", 21, 2, 4, 4900, "353456789012342", "credit"),
  sale(106, 8, "17:20", 11, 1, 7, 4300, "358240051111110", "transfer", { status: "void", void_reason: "הלקוח ביטל את העסקה" }),
  sale(105, 8, "13:02", 31, 3, null, 1250.5, "351234567890128", "cash"),
  sale(104, 7, "11:15", 12, 1, 2, 6400, "352099001761481", "credit"),
  sale(103, 5, "16:48", 21, 2, 9, 3500, null, null),
  sale(102, 3, "09:30", 31, 3, 5, 4900, "357111222333448", "credit"),
  sale(101, 1, "18:10", 12, 1, 10, 3500, "359876543210982", "transfer"),
];

/**
 * השורות כפי שהיו חוזרות מ-app.cellcom_monthly_by_agent: שורה לסניף ולסוכן, עם העמלה
 * שהמסד מחשב. כאן, לתצוגה המקדימה בלבד, העמלה מוצמדת לפי אותו כלל (התעריף האחרון שהתחיל
 * עד יום המכירה). `rates` ריק = לא הוגדר תעריף; null = הקורא אינו בעלים.
 */
function fixtureMonthlyRows(rates: CommissionRate[] | null, storeId: number | null): MonthlyAgentSales[] {
  const rows = new Map<string, MonthlyAgentSales & { days: Set<string> }>();
  for (const s of fixtureSales) {
    if (s.status !== "active" || (storeId !== null && s.store_id !== storeId)) continue;
    const key = `${s.store_id}:${s.employee_id}`;
    const row = rows.get(key) ?? {
      store_id: s.store_id,
      employee_id: s.employee_id,
      units: 0,
      amount: 0,
      commission: null,
      units_without_rate: rates === null ? null : 0,
      sale_days: [],
      days: new Set<string>(),
    };
    row.units += 1;
    row.amount += s.amount;
    row.days.add(s.sale_date);
    if (rates !== null) {
      const rate = rateForDate(rates, s.sale_date);
      if (rate === null) row.units_without_rate = (row.units_without_rate ?? 0) + 1;
      else row.commission = (row.commission ?? 0) + rate;
    }
    rows.set(key, row);
  }
  return [...rows.values()].map(({ days, ...row }) => ({ ...row, sale_days: [...days].sort() }));
}

export function fixtureSummary(options: { rates: CommissionRate[] | null; storeId?: number | null; empty?: boolean }) {
  const rows = options.empty ? [] : fixtureMonthlyRows(options.rates, options.storeId ?? null);
  return summarizeMonthly(rows, options.rates === null ? "hidden" : options.rates.length === 0 ? "no_rates" : "rates");
}

export const fixtureMySales: CellcomSaleRow[] = fixtureSales.filter((s) => s.employee_id === 11 && s.sale_date === FIXTURE_TODAY);

// ───────────────────────── מלאי ─────────────────────────

const line = (store: number, modelIndex: number | null, qty: number, price: number, name?: string): StockLine => ({
  store_id: store,
  model_key: modelIndex === null ? null : (fixtureModels[modelIndex]?.key ?? null),
  item_name: name ?? fixtureModels[modelIndex ?? 0]?.label ?? "",
  qty,
  unit_price: price,
});

const fixtureStockLines: StockLine[] = [
  line(1, 0, 4, 5100),
  line(2, 0, 2, 5100),
  line(3, 0, 1, 5100),
  line(1, 4, 3, 4400),
  line(2, 4, 1, 4400),
  line(1, 9, 1, 3100),
  line(2, 9, 5, 3100),
  line(3, 5, 2, 4400),
  line(1, 2, 1, 5900),
  line(3, null, 3, 5100, "iPhone18ProMax | 256GB | רשמי | לבן"),
];

export const fixtureStock = {
  snapshot: { snapshot_date: "2026-11-28", source_file: "דוח-מלאי-לדוגמה.xls", ageDays: 11 },
  summary: summarizeStock(
    fixtureStockLines,
    [
      ...fixtureSales.filter((s) => s.status === "active").map((s) => ({ store_id: s.store_id, model_key: s.model_key })),
      { store_id: 1, model_key: fixtureModels[9]?.key ?? null },
    ],
  ),
  unmatched: [{ itemName: "iPhone18ProMax | 256GB | רשמי | לבן", qty: 3 }],
  modelLabels: Object.fromEntries(fixtureModels.map((m) => [m.key, m.label])),
};

// ───────────────────────── הגדרות וחוב ─────────────────────────

export const fixtureAliases: CellcomAliasRow[] = [
  { alias_key: "iphone_17_pro_256_white", model_key: fixtureModels[7]?.key ?? "", note: "iPhone17Pro | 256GB | רשמי | לבן" },
];

export const fixtureSuppliers: Named[] = [
  { id: 7, name: "ספק לדוגמה" },
  { id: 8, name: "מפיץ לדוגמה" },
];

export const fixtureOwed = summarizeOwed({
  units: 212,
  salesAmount: 918_400,
  commission: 58_300,
  commissionPartial: false,
  creditsReceived: 931_250,
});
