/**
 * קריאות מהמסד של מודול מצפן. שרת בלבד.
 *
 * פונקציה אחת, getCompass: קוראת את השורות היומיות של החודש הנבחר ושל הקודם לו
 * מ-mart (בזהות המשתמש, כפוף ל-RLS) ומעבירה אותן ל-buildCompass שב-domain.
 * כל חישוב נעשה שם; כאן רק קריאה והמרת טיפוסים.
 *
 * מי רואה מה:
 *   בעלים: כל הרשת (mart.sales_daily_network + sales_daily_store), או סניף אחד שבחר.
 *   מנהל:  הסניף שלו בלבד. ה-RLS מחזיר לו רק את השורות שלו, וטבלאות הרשת ריקות
 *          בשבילו, ולכן הוא מקבל תמיד את תצוגת הסניף.
 *
 * שום שאילתה כאן לא הורצה מול מסד; שמות העמודות הוצמדו לקובצי ההגירה (types.ts).
 */
import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { requireModule } from "@/lib/auth";
import { readAll } from "@/lib/supabase/read-all";
import { createServerSupabase } from "@/lib/supabase/server";
import {
  buildCompass,
  latestMonth,
  monthNavigation,
  type CellcomSummary,
  type CompassScope,
  type SalesDay,
  type StoreSales,
} from "./domain/compass";
import { addMonths, isMonthKey, monthEnd, monthOf, monthStart, type DayKey, type MonthKey } from "./domain/dates";
import {
  toNullableNumber,
  toNumber,
  type CellcomMonthlyRow,
  type CompassResult,
  type DataStatusRow,
  type MonthRow,
  type SalesDailyNetworkRow,
  type SalesDailyStoreRow,
  type StoreRow,
} from "./types";

export type CompassRequest = {
  /** "YYYY-MM" מהכתובת. ערך לא תקין או חודש בלי נתונים מתעלמים ממנו. */
  month?: string;
  /** מזהה סניף מהכתובת. רק לבעלים. */
  branch?: string;
};

const NETWORK_DAY_COLUMNS = "sale_date, revenue, gross_profit, cost_coverage";
const STORE_DAY_COLUMNS = "sale_date, store_id, revenue, revenue_costed, gross_profit";
const STORE_COLUMNS = "id, name, short_name, is_sales_point, is_active";

/** שגיאת מסד לא מגיעה לדפדפן כמו שהיא: נרשמת בשרת, והמסך מציג את מצב השגיאה. */
function unwrap<T>(result: { data: T | null; error: { message: string } | null }, what: string): T {
  if (result.error) {
    console.error(`[dashboard] ${what}: ${result.error.message}`);
    throw new Error(`קריאת ${what} נכשלה`);
  }
  return result.data as T;
}

function networkDay(row: SalesDailyNetworkRow): SalesDay {
  const revenue = toNumber(row.revenue);
  const grossProfit = toNullableNumber(row.gross_profit);
  // cost_coverage: איזה חלק ממכירות היום מכוסה בעלות. 1 כשהרווח מדוח קומקס.
  const coverage = toNullableNumber(row.cost_coverage) ?? 1;
  return { date: row.sale_date, revenue, grossProfit, costedRevenue: grossProfit === null ? 0 : revenue * coverage };
}

function storeDay(row: SalesDailyStoreRow): SalesDay {
  const grossProfit = toNullableNumber(row.gross_profit);
  return {
    date: row.sale_date,
    revenue: toNumber(row.revenue),
    grossProfit,
    costedRevenue: grossProfit === null ? 0 : toNumber(row.revenue_costed),
  };
}

function storeName(store: StoreRow): string {
  return store.short_name?.trim() || store.name;
}

function parseBranch(value: string | undefined): number | null {
  if (!value || !/^\d{1,9}$/.test(value)) return null;
  return Number(value);
}

/** שורות יום × מחסן לחודש אחד. מעבר לזה משהו לא תקין, והמסך מציג שגיאה ולא סכום חלקי. */
const STORE_DAYS_MAX = 10_000;

/**
 * שורה לכל יום ומחסן שמכר. עם 30 מחסנים חודש מלא הוא עד 930 שורות, קרוב מדי לתקרת 1,000
 * השורות של PostgREST, ולכן הקריאה היא בדפים עד הסוף ולא בקשה אחת שעלולה להיחתך בשקט.
 */
async function storeDays(supabase: SupabaseClient, from: DayKey, to: DayKey, storeId: number | null, what: string) {
  try {
    return await readAll<SalesDailyStoreRow>(
      what,
      (start, end) => {
        let query = supabase
          .schema("mart")
          .from("sales_daily_store")
          .select(STORE_DAY_COLUMNS, { count: "exact" })
          .gte("sale_date", from)
          .lte("sale_date", to);
        if (storeId !== null) query = query.eq("store_id", storeId);
        return query.order("sale_date").order("store_id").range(start, end);
      },
      { maxRows: STORE_DAYS_MAX },
    );
  } catch (error) {
    console.error(`[dashboard] ${error instanceof Error ? error.message : String(error)}`);
    throw new Error(`קריאת ${what} נכשלה`);
  }
}

function networkDays(supabase: SupabaseClient, from: DayKey, to: DayKey) {
  return supabase
    .schema("mart")
    .from("sales_daily_network")
    .select(NETWORK_DAY_COLUMNS)
    .gte("sale_date", from)
    .lte("sale_date", to)
    .order("sale_date")
    .returns<SalesDailyNetworkRow[]>();
}

function cellcomMonth(supabase: SupabaseClient, month: MonthKey, storeId: number | null) {
  let query = supabase
    .schema("app")
    .from("cellcom_monthly")
    .select("store_id, units, amount")
    .eq("month", monthStart(month));
  if (storeId !== null) query = query.eq("store_id", storeId);
  return query.returns<CellcomMonthlyRow[]>();
}

function earliestMonth(supabase: SupabaseClient, table: "sales_monthly_network" | "sales_monthly_store", storeId: number | null) {
  let query = supabase.schema("mart").from(table).select("month").order("month").limit(1);
  if (storeId !== null) query = query.eq("store_id", storeId);
  return query.returns<MonthRow[]>();
}

function sumCellcom(rows: CellcomMonthlyRow[]): CellcomSummary | null {
  if (rows.length === 0) return null;
  return {
    units: rows.reduce((total, r) => total + r.units, 0),
    amount: rows.reduce((total, r) => total + toNumber(r.amount), 0),
  };
}

export async function getCompass(request: CompassRequest = {}): Promise<CompassResult> {
  const user = await requireModule("dashboard");
  const supabase = await createServerSupabase();

  const isOwner = user.role === "owner";
  if (!isOwner && user.branchId === null) return { status: "no_branch" };

  // שלב 1: עד איזה יום יש נתונים, ורשימת המחסנים. שתי קריאות קטנות, במקביל.
  const [statusResult, storesResult] = await Promise.all([
    supabase.schema("mart").from("data_status").select("sales_through").maybeSingle<DataStatusRow>(),
    supabase.schema("mart").from("stores").select(STORE_COLUMNS).returns<StoreRow[]>(),
  ]);
  const dataThrough = unwrap(statusResult, "מצב הנתונים")?.sales_through ?? null;
  const stores = unwrap(storesResult, "רשימת הסניפים") ?? [];
  if (dataThrough === null) return { status: "no_data_yet" };

  const latest = latestMonth(dataThrough);
  const month = isMonthKey(request.month) && request.month <= latest ? request.month : latest;
  const previousMonth = addMonths(month, -1);
  const from = monthStart(month);
  const to = monthEnd(month);
  const previousFrom = monthStart(previousMonth);
  const previousTo = monthEnd(previousMonth);

  // מנהל: תמיד הסניף שלו. בעלים: סניף רק אם ביקש אחד שקיים.
  const requested = isOwner ? parseBranch(request.branch) : user.branchId;
  const branch = requested === null ? undefined : stores.find((s) => s.id === requested);
  const viewer = { role: user.role, canSeeNetwork: isOwner };

  if (branch || !isOwner) {
    // תצוגת סניף. אם הסניף של המנהל לא נמצא ברשימה, עדיין מציגים את מה שה-RLS מחזיר לו.
    const storeId = branch?.id ?? requested;
    const scope: CompassScope = {
      kind: "branch",
      storeId: storeId ?? 0,
      name: branch ? storeName(branch) : "הסניף שלי",
    };
    const [current, previous, cellcom, first] = await Promise.all([
      storeDays(supabase, from, to, storeId, "מכירות החודש"),
      storeDays(supabase, previousFrom, previousTo, storeId, "מכירות החודש הקודם"),
      cellcomMonth(supabase, month, storeId),
      earliestMonth(supabase, "sales_monthly_store", storeId),
    ]);
    const firstMonth = unwrap(first, "החודשים הזמינים")?.[0]?.month;
    return {
      status: "ready",
      view: buildCompass({
        scope,
        month,
        dataThrough,
        days: current.map(storeDay),
        previousDays: previous.map(storeDay),
        stores: [],
        cellcom: sumCellcom(unwrap(cellcom, "מכירות סלקום") ?? []),
      }),
      nav: { ...monthNavigation(month, dataThrough, firstMonth ? monthOf(firstMonth) : null), latest },
      viewer,
    };
  }

  // תצוגת הרשת, לבעלים. שש קריאות במקביל; הגדולה שבהן היא ימים × מחסנים לחודש אחד
  // (עד 31 × 30 שורות). storeDays קורא אותה עד הסוף גם אם תעבור 1,000 שורות.
  const [network, networkPrevious, byStore, byStorePrevious, cellcom, first] = await Promise.all([
    networkDays(supabase, from, to),
    networkDays(supabase, previousFrom, previousTo),
    storeDays(supabase, from, to, null, "מכירות הסניפים"),
    storeDays(supabase, previousFrom, previousTo, null, "מכירות הסניפים בחודש הקודם"),
    cellcomMonth(supabase, month, null),
    earliestMonth(supabase, "sales_monthly_network", null),
  ]);

  const currentByStore = Map.groupBy(byStore.map((r) => ({ id: r.store_id, day: storeDay(r) })), (r) => r.id);
  const previousByStore = Map.groupBy(byStorePrevious.map((r) => ({ id: r.store_id, day: storeDay(r) })), (r) => r.id);

  // סניף פעיל מופיע גם בלי מכירות החודש; מחסן אחר נכנס רק אם יש לו מכירות.
  const storeSales: StoreSales[] = stores
    .filter((s) => currentByStore.has(s.id) || (s.is_sales_point && s.is_active))
    .map((s) => ({
      storeId: s.id,
      name: storeName(s),
      isSalesPoint: s.is_sales_point,
      days: (currentByStore.get(s.id) ?? []).map((r) => r.day),
      previousDays: (previousByStore.get(s.id) ?? []).map((r) => r.day),
    }));

  const firstMonth = unwrap(first, "החודשים הזמינים")?.[0]?.month;
  return {
    status: "ready",
    view: buildCompass({
      scope: { kind: "network" },
      month,
      dataThrough,
      days: (unwrap(network, "מכירות החודש") ?? []).map(networkDay),
      previousDays: (unwrap(networkPrevious, "מכירות החודש הקודם") ?? []).map(networkDay),
      stores: storeSales,
      cellcom: sumCellcom(unwrap(cellcom, "מכירות סלקום") ?? []),
    }),
    nav: { ...monthNavigation(month, dataThrough, firstMonth ? monthOf(firstMonth) : null), latest },
    viewer,
  };
}
