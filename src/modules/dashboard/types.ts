/**
 * טיפוסי השורות שהמצפן קורא מהמסד, כתובים ידנית לפי קובצי ההגירה:
 *   supabase/migrations/20261209000013_mart_tables.sql  (mart.sales_*, mart.data_status)
 *   supabase/migrations/20261209000015_views.sql        (mart.stores, app.cellcom_monthly)
 * אם עמודה משתנה שם, מעדכנים כאן ובקבוע העמודות שב-queries.ts.
 *
 * סכומים (numeric) מגיעים מ-PostgREST כמספר או כמחרוזת, לפי הגודל. ההמרה
 * במקום אחד: toNumber / toNullableNumber.
 */
import type { Role } from "@/lib/auth/roles";
import type { CompassView } from "./domain/compass";
import type { DayKey, MonthKey } from "./domain/dates";

type Numeric = number | string;

/** mart.data_status */
export type DataStatusRow = { sales_through: DayKey | null };

/** mart.sales_daily_network */
export type SalesDailyNetworkRow = {
  sale_date: DayKey;
  revenue: Numeric;
  gross_profit: Numeric | null;
  cost_coverage: Numeric | null;
};

/** mart.sales_daily_store */
export type SalesDailyStoreRow = {
  sale_date: DayKey;
  store_id: number;
  revenue: Numeric;
  revenue_costed: Numeric;
  gross_profit: Numeric | null;
};

/** mart.sales_monthly_network / mart.sales_monthly_store: רק עמודת החודש, לדפדוף. */
export type MonthRow = { month: DayKey };

/** mart.stores (view על core.stores) */
export type StoreRow = {
  id: number;
  name: string;
  short_name: string | null;
  is_sales_point: boolean;
  is_active: boolean;
};

/** app.cellcom_monthly (view) */
export type CellcomMonthlyRow = { store_id: number; units: number; amount: Numeric | null };

export function toNumber(value: Numeric | null | undefined): number {
  const n = typeof value === "number" ? value : Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export function toNullableNumber(value: Numeric | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** מה שהעמוד מקבל מ-queries.ts ומעביר לרכיבים. */
export type CompassResult =
  /** עוד לא נטען למערכת אף יום מכירות. */
  | { status: "no_data_yet" }
  /** מנהל שלא משויך לסניף: אין מה להציג לו. */
  | { status: "no_branch" }
  | {
      status: "ready";
      view: CompassView;
      nav: { previous: MonthKey | null; next: MonthKey | null; latest: MonthKey };
      viewer: {
        role: Role;
        /** בעלים שנכנס לסניף יכול לחזור לתמונת הרשת; מנהל לא. */
        canSeeNetwork: boolean;
      };
    };
