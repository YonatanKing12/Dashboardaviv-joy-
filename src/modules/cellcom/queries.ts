/**
 * קריאות מהמסד של מודול סלקום. שרת בלבד.
 *
 * כל פונקציה מתחילה בשומר וקוראת דרך הלקוח של המשתמש, כך ש-RLS קובע מה חוזר:
 * בעלים רואה הכול, מנהל את הסניף שלו, סוכן את המכירות של עצמו.
 *
 * סיכומים נקראים מ-views שמסכמים במסד (0023, 0027) ומחזירים שורה לסניף, לסוכן או לדגם,
 * ולא שורה למכירה: כך תקרת 1,000 השורות של PostgREST לא חותכת סכום בשקט. הרשימה היחידה
 * של מכירות בודדות (listSales) מדופדפת.
 * אף שאילתה כאן לא הורצה מול מסד שמחובר לאפליקציה; שמות העמודות הוצמדו לקובצי ההגירה.
 */
import "server-only";

import { requireModule, requireRole } from "@/lib/auth";
import { readAll } from "@/lib/supabase/read-all";
import { createServerSupabase } from "@/lib/supabase/server";
import { monthRange, summarizeMonthly, summarizeTotals, type CommissionAccess, type MonthSummary } from "./domain/commission";
import { summarizeOwed, type OwedSummary } from "./domain/owed";
import { todayInIsrael } from "./domain/sale";
import { daysSince, summarizeStock, type StockSummary } from "./domain/stock";
import type {
  CellcomAliasRow,
  CellcomDistributorCreditsRow,
  CellcomModelRow,
  CellcomMonthlyAgentRow,
  CellcomSalesSinceRow,
  CellcomYearlyRow,
  CellcomRateRow,
  CellcomSaleRow,
  CellcomSnapshotRow,
  CellcomStockItemRow,
  EmployeeRow,
  Named,
  SaleFormModel,
  StoreRow,
} from "./types";

const SALE_COLUMNS =
  "id, sale_date, store_id, employee_id, model_key, model_text, amount, serial, payment_type, status, void_reason, created_at";
const STORE_COLUMNS = "id, comax_code, name, short_name, kind, is_sales_point, parent_store_id, is_active, display_order";

export const SALES_PAGE_SIZE = 25;
/** שורות בצילום מלאי אחד. הן נקראות כולן (הסיכום מחושב מהן); מעבר לזה המסך מסמן שגיאת טעינה. */
const STOCK_ITEMS_MAX = 20_000;
/** מפתח ההגדרה שמחזיק את מזהה הספק (המפיץ) שמזכה על מכירות סלקום. */
export const DISTRIBUTOR_SETTING_KEY = "cellcom.distributor_supplier_id";

const num = (value: unknown): number => (typeof value === "number" ? value : Number(value ?? 0));
/** ערך שיכול להיות ריק במסד (עמלה שנסתרת או שאין לה תעריף): ריק נשאר ריק, לא אפס. */
const numOrNull = (value: unknown): number | null => (value === null || value === undefined ? null : num(value));

function toSale(row: CellcomSaleRow): CellcomSaleRow {
  return { ...row, amount: num(row.amount) };
}

// ───────────────────────── הפורטל של הסוכן ─────────────────────────

export type AgentSaleScreen = {
  /** false כשהמשתמש לא משויך לעובד או לסניף: אי אפשר לרשום מכירה. */
  ready: boolean;
  today: string;
  models: SaleFormModel[];
  todaySales: CellcomSaleRow[];
  loadError: boolean;
};

/** כל מה שמסך רישום המכירה צריך: הדגמים הפעילים והמכירות של הסוכן מהיום. */
export async function getAgentSaleScreen(): Promise<AgentSaleScreen> {
  const user = await requireModule("portal");
  const today = todayInIsrael();
  if (user.employeeId === null || user.branchId === null) {
    return { ready: false, today, models: [], todaySales: [], loadError: false };
  }

  const supabase = await createServerSupabase();
  const [models, sales] = await Promise.all([
    supabase
      .schema("app")
      .from("cellcom_models")
      .select("key, label, sale_price, is_active, sort_order")
      .eq("is_active", true)
      .order("sort_order")
      .order("label")
      .returns<CellcomModelRow[]>(),
    supabase
      .schema("app")
      .from("cellcom_sales")
      .select(SALE_COLUMNS)
      .eq("employee_id", user.employeeId)
      .eq("sale_date", today)
      .order("created_at", { ascending: false })
      .limit(50)
      .returns<CellcomSaleRow[]>(),
  ]);

  return {
    ready: true,
    today,
    models: (models.data ?? []).map((m) => ({
      key: m.key,
      label: m.label,
      salePrice: m.sale_price === null ? null : num(m.sale_price),
    })),
    todaySales: (sales.data ?? []).map(toSale),
    loadError: Boolean(models.error || sales.error),
  };
}

// ───────────────────────── רישום בשביל עובד (מנהל, בעלים) ─────────────────────────

export type EmployeeSaleScreen = {
  /** false כשמנהל לא משויך לסניף: אין על איזה סניף לרשום. */
  ready: boolean;
  today: string;
  models: SaleFormModel[];
  /** העובדים שאפשר לרשום על שמם. למנהל: הפעילים של הסניף שלו. לבעלים: כל הפעילים. */
  employees: Array<Named & { storeId: number | null }>;
  /** הסניפים לבחירה. לבעלים בלבד; למנהל ריק, כי הסניף הוא שלו. */
  branches: Named[];
  /** שם הסניף של המנהל, לתצוגה. */
  branchName: string | null;
  loadError: boolean;
};

/** מה שטופס "מכירה בשביל עובד" צריך: דגמים, עובדים, ולבעלים גם סניפים. */
export async function getEmployeeSaleScreen(): Promise<EmployeeSaleScreen> {
  const user = await requireRole("owner", "manager");
  const today = todayInIsrael();
  const isOwner = user.role === "owner";
  if (!isOwner && user.branchId === null) {
    return { ready: false, today, models: [], employees: [], branches: [], branchName: null, loadError: false };
  }

  const supabase = await createServerSupabase();
  const [models, stores, employees] = await Promise.all([
    supabase
      .schema("app")
      .from("cellcom_models")
      .select("key, label, sale_price, is_active, sort_order")
      .eq("is_active", true)
      .order("sort_order")
      .order("label")
      .returns<CellcomModelRow[]>(),
    supabase.schema("mart").from("stores").select(STORE_COLUMNS).order("display_order").returns<StoreRow[]>(),
    supabase
      .schema("mart")
      .from("employees")
      .select("id, full_name, store_id, is_active")
      .eq("is_active", true)
      .order("full_name")
      .returns<EmployeeRow[]>(),
  ]);

  const salesPoints = (stores.data ?? []).filter((s) => s.is_sales_point && s.is_active);
  const own = salesPoints.find((s) => s.id === user.branchId);
  return {
    ready: true,
    today,
    models: (models.data ?? []).map((m) => ({ key: m.key, label: m.label, salePrice: m.sale_price === null ? null : num(m.sale_price) })),
    employees: (employees.data ?? [])
      .filter((e) => isOwner || e.store_id === user.branchId)
      .map((e) => ({ id: e.id, name: e.full_name, storeId: e.store_id })),
    branches: isOwner ? salesPoints.map((s) => ({ id: s.id, name: s.short_name || s.name })) : [],
    branchName: own ? own.short_name || own.name : null,
    loadError: Boolean(models.error || stores.error || employees.error),
  };
}

// ───────────────────────── שמות סניפים ועובדים ─────────────────────────

export type Lookups = {
  /** נקודות מכירה, לבורר הסניף. */
  branches: Named[];
  /** כל המחסנים לפי מזהה, כולל מחסני סלקום. */
  stores: StoreRow[];
  employees: Array<Named & { storeId: number | null; isActive: boolean }>;
};

/** רשימות קטנות שנטענות פעם אחת לעמוד (DATA_MODEL §1.1: אין חיבור בין סכמות בשאילתה אחת). */
export async function getLookups(): Promise<Lookups> {
  await requireModule("cellcom");
  const supabase = await createServerSupabase();
  const [stores, employees] = await Promise.all([
    supabase.schema("mart").from("stores").select(STORE_COLUMNS).order("display_order").returns<StoreRow[]>(),
    supabase
      .schema("mart")
      .from("employees")
      .select("id, full_name, store_id, is_active")
      .order("full_name")
      .returns<EmployeeRow[]>(),
  ]);
  const allStores = stores.data ?? [];
  return {
    stores: allStores,
    branches: allStores.filter((s) => s.is_sales_point && s.is_active).map((s) => ({ id: s.id, name: s.short_name || s.name })),
    employees: (employees.data ?? []).map((e) => ({ id: e.id, name: e.full_name, storeId: e.store_id, isActive: e.is_active })),
  };
}

// ───────────────────────── מסך הניהול ─────────────────────────

export type SalesFilter = {
  month: string;
  storeId: number | null;
  employeeId: number | null;
  page: number;
};

export type MonthOverview = { summary: MonthSummary; loadError: boolean };

/**
 * האם הוגדר תעריף עמלה כלשהו. בעלים בלבד (הטבלה נסתרת מכל אחד אחר). ספירה בלי שורות.
 * נחוץ רק כדי להבדיל, בתקופה בלי מכירות, בין "עמלה 0" ל"לא הוגדר תעריף".
 */
async function commissionAccess(
  supabase: Awaited<ReturnType<typeof createServerSupabase>>,
  isOwner: boolean,
): Promise<{ access: CommissionAccess; error: boolean }> {
  if (!isOwner) return { access: "hidden", error: false };
  const { count, error } = await supabase.schema("app").from("cellcom_commission_rates").select("valid_from", { count: "exact", head: true });
  if (error || count === null) return { access: "rates", error: true };
  return { access: count > 0 ? "rates" : "no_rates", error: false };
}

/**
 * סיכום החודש: יחידות, סכום, ועמלה לבעלים.
 * קורא את app.cellcom_monthly_by_agent: שורה לסניף ולסוכן, כבר מסוכמת במסד כולל העמלה
 * (מכירות פעילות בלבד). למי שאינו בעלים העמלה חוזרת ריקה. ימי המכירה מחושבים מאיחוד sale_days.
 */
export async function getMonthOverview(filter: Pick<SalesFilter, "month" | "storeId" | "employeeId">): Promise<MonthOverview> {
  const user = await requireModule("cellcom");
  const supabase = await createServerSupabase();
  const { from } = monthRange(filter.month);

  let monthly = supabase
    .schema("app")
    .from("cellcom_monthly_by_agent")
    .select("month, store_id, employee_id, units, amount, commission, units_without_rate, active_days, sale_days")
    .eq("month", from);
  if (filter.storeId !== null) monthly = monthly.eq("store_id", filter.storeId);
  if (filter.employeeId !== null) monthly = monthly.eq("employee_id", filter.employeeId);

  const [result, rates] = await Promise.all([
    monthly.returns<CellcomMonthlyAgentRow[]>(),
    commissionAccess(supabase, user.role === "owner"),
  ]);

  const rows = (result.data ?? []).map((r) => ({
    store_id: r.store_id,
    employee_id: r.employee_id,
    units: num(r.units),
    amount: num(r.amount),
    commission: numOrNull(r.commission),
    units_without_rate: numOrNull(r.units_without_rate),
    sale_days: r.sale_days ?? [],
  }));
  return { summary: summarizeMonthly(rows, rates.access), loadError: Boolean(result.error) || rates.error };
}

export type SalesPage = { rows: CellcomSaleRow[]; total: number; page: number; pageCount: number; loadError: boolean };

/** רשימת העסקאות של החודש, מדופדפת, כולל מכירות שבוטלו. */
export async function listSales(filter: SalesFilter): Promise<SalesPage> {
  await requireModule("cellcom");
  const supabase = await createServerSupabase();
  const { from, toExclusive } = monthRange(filter.month);
  const page = Math.max(1, filter.page);
  const start = (page - 1) * SALES_PAGE_SIZE;

  let query = supabase
    .schema("app")
    .from("cellcom_sales")
    .select(SALE_COLUMNS, { count: "exact" })
    .gte("sale_date", from)
    .lt("sale_date", toExclusive);
  if (filter.storeId !== null) query = query.eq("store_id", filter.storeId);
  if (filter.employeeId !== null) query = query.eq("employee_id", filter.employeeId);

  const { data, count, error } = await query
    .order("sale_date", { ascending: false })
    .order("created_at", { ascending: false })
    .range(start, start + SALES_PAGE_SIZE - 1)
    .returns<CellcomSaleRow[]>();

  const total = count ?? 0;
  return {
    rows: (data ?? []).map(toSale),
    total,
    page,
    pageCount: Math.max(1, Math.ceil(total / SALES_PAGE_SIZE)),
    loadError: Boolean(error),
  };
}

// ───────────────────────── מלאי ─────────────────────────

export type UnmatchedItem = { itemName: string; qty: number };

export type StockOverview = {
  snapshot: (CellcomSnapshotRow & { ageDays: number }) | null;
  summary: StockSummary | null;
  /** שמות פריטים מהקובץ שלא זוהו כדגם, לשיוך ידני. */
  unmatched: UnmatchedItem[];
  /** תווית לכל מפתח דגם. */
  modelLabels: Record<string, string>;
  loadError: boolean;
};

/**
 * הצילום האחרון, לפי דגם וסניף, עם הפחתת המכירות שנרשמו אחריו.
 * המכירות מאז הצילום נקראות מ-app.cellcom_sales_since_snapshot, שסופר אותן במסד לפי מחסן
 * ודגם מול הצילום האחרון (אותו סדר בחירה כמו כאן: תאריך, זמן העלאה, מזהה).
 * אם ה-view ענה על צילום אחר (הועלה קובץ חדש בין שתי הקריאות), המסך מסמן שגיאת טעינה
 * ולא מפחית מכירות של צילום אחד ממלאי של צילום אחר.
 */
export async function getStockOverview(): Promise<StockOverview> {
  await requireModule("cellcom");
  const supabase = await createServerSupabase();
  const empty: StockOverview = { snapshot: null, summary: null, unmatched: [], modelLabels: {}, loadError: false };

  const { data: snapshot, error: snapshotError } = await supabase
    .schema("app")
    .from("cellcom_stock_snapshots")
    .select("id, snapshot_date, source_file, total_qty, total_value, created_at")
    .order("snapshot_date", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle<CellcomSnapshotRow>();
  if (snapshotError) return { ...empty, loadError: true };
  if (!snapshot) return empty;

  const [items, sales, stores, models] = await Promise.all([
    // עד הסוף: המלאי לפי דגם וסניף מסוכם מהשורות האלה, וקובץ של יותר מ-1,000 שורות היה נחתך בשקט.
    readAll<CellcomStockItemRow>(
      "שורות צילום המלאי",
      (from, to) =>
        supabase
          .schema("app")
          .from("cellcom_stock_items")
          .select("id, snapshot_id, store_id, sku, item_name, model_key, qty, unit_price", { count: "exact" })
          .eq("snapshot_id", snapshot.id)
          .order("id")
          .range(from, to),
      { maxRows: STOCK_ITEMS_MAX },
    ).then(
      (data) => ({ data, error: null }),
      (error: unknown) => {
        console.error(`[cellcom] ${error instanceof Error ? error.message : String(error)}`);
        return { data: [] as CellcomStockItemRow[], error: true };
      },
    ),
    supabase
      .schema("app")
      .from("cellcom_sales_since_snapshot")
      .select("snapshot_id, snapshot_date, store_id, model_key, units")
      .returns<CellcomSalesSinceRow[]>(),
    supabase.schema("mart").from("stores").select("id, parent_store_id").returns<Array<{ id: number; parent_store_id: number | null }>>(),
    supabase.schema("app").from("cellcom_models").select("key, label").returns<Array<{ key: string; label: string }>>(),
  ]);

  const sinceRows = sales.data ?? [];
  const otherSnapshot = sinceRows.some((r) => num(r.snapshot_id) !== num(snapshot.id));

  const branchOf = new Map<number, number>();
  for (const store of stores.data ?? []) if (store.parent_store_id !== null) branchOf.set(store.id, store.parent_store_id);

  const lines = items.data.map((i) => ({ ...i, qty: num(i.qty), unit_price: num(i.unit_price) }));
  const unmatchedByName = new Map<string, number>();
  for (const line of lines) {
    if (line.model_key === null) unmatchedByName.set(line.item_name, (unmatchedByName.get(line.item_name) ?? 0) + line.qty);
  }

  return {
    snapshot: {
      ...snapshot,
      total_value: num(snapshot.total_value),
      ageDays: daysSince(snapshot.snapshot_date, todayInIsrael()),
    },
    summary: summarizeStock(
      lines,
      sinceRows.map((r) => ({ store_id: r.store_id, model_key: r.model_key, units: num(r.units) })),
      branchOf,
    ),
    unmatched: [...unmatchedByName.entries()].map(([itemName, qty]) => ({ itemName, qty })),
    modelLabels: Object.fromEntries((models.data ?? []).map((m) => [m.key, m.label])),
    loadError: Boolean(items.error || sales.error || stores.error || models.error) || otherSnapshot,
  };
}

// ───────────────────────── הגדרות (בעלים) ─────────────────────────

export type CellcomSettings = {
  models: CellcomModelRow[];
  rates: CellcomRateRow[];
  aliases: CellcomAliasRow[];
  suppliers: Named[];
  distributorSupplierId: number | null;
  loadError: boolean;
};

export async function getCellcomSettings(): Promise<CellcomSettings> {
  await requireRole("owner");
  const supabase = await createServerSupabase();
  const [models, rates, aliases, suppliers, distributor] = await Promise.all([
    supabase
      .schema("app")
      .from("cellcom_models")
      .select("key, label, sale_price, is_active, sort_order")
      .order("sort_order")
      .order("label")
      .returns<CellcomModelRow[]>(),
    supabase
      .schema("app")
      .from("cellcom_commission_rates")
      .select("valid_from, amount_per_unit, note")
      .order("valid_from", { ascending: false })
      .returns<CellcomRateRow[]>(),
    supabase.schema("app").from("cellcom_model_aliases").select("alias_key, model_key, note").order("alias_key").returns<CellcomAliasRow[]>(),
    supabase
      .schema("mart")
      .from("suppliers")
      .select("id, name")
      .eq("is_active", true)
      .eq("is_placeholder", false)
      .order("name")
      .limit(1000)
      .returns<Named[]>(),
    supabase.schema("app").from("settings").select("value_number").eq("key", DISTRIBUTOR_SETTING_KEY).maybeSingle<{ value_number: number | null }>(),
  ]);
  return {
    models: (models.data ?? []).map((m) => ({ ...m, sale_price: m.sale_price === null ? null : num(m.sale_price) })),
    rates: (rates.data ?? []).map((r) => ({ ...r, amount_per_unit: num(r.amount_per_unit) })),
    aliases: aliases.data ?? [],
    suppliers: suppliers.data ?? [],
    distributorSupplierId: distributor.data?.value_number == null ? null : num(distributor.data.value_number),
    loadError: Boolean(models.error || rates.error || aliases.error || suppliers.error || distributor.error),
  };
}

// ───────────────────────── מה המפיץ חייב (בעלים) ─────────────────────────

export type OwedOverview =
  | { status: "no_distributor" }
  | { status: "error" }
  | { status: "ready"; year: number; supplierName: string | null; owed: OwedSummary; lastCreditDate: string | null };


/**
 * מתחילת השנה: זיכוי צפוי (מכירות ועוד עמלה) מול הודעות הזיכוי המאושרות מהמפיץ.
 * שני הצדדים מסוכמים במסד: app.cellcom_yearly (שורה לסניף) ו-app.cellcom_distributor_credits_yearly
 * (שורה אחת לשנה, לפי ההגדרה של המפיץ). אין כאן קריאה של מכירות או מסמכים בודדים.
 */
export async function getOwedOverview(): Promise<OwedOverview> {
  await requireRole("owner");
  const supabase = await createServerSupabase();

  const { data: setting, error: settingError } = await supabase
    .schema("app")
    .from("settings")
    .select("value_number")
    .eq("key", DISTRIBUTOR_SETTING_KEY)
    .maybeSingle<{ value_number: number | null }>();
  if (settingError) return { status: "error" };
  if (setting?.value_number == null) return { status: "no_distributor" };
  const supplierId = num(setting.value_number);

  const year = Number(todayInIsrael().slice(0, 4));

  const [yearly, rates, credits, supplier] = await Promise.all([
    supabase
      .schema("app")
      .from("cellcom_yearly")
      .select("year, store_id, units, amount, commission, units_without_rate")
      .eq("year", year)
      .returns<CellcomYearlyRow[]>(),
    commissionAccess(supabase, true),
    supabase
      .schema("app")
      .from("cellcom_distributor_credits_yearly")
      .select("year, supplier_id, documents, amount, last_credit_date")
      .eq("year", year)
      .returns<CellcomDistributorCreditsRow[]>(),
    supabase.schema("mart").from("suppliers").select("id, name").eq("id", supplierId).maybeSingle<Named>(),
  ]);
  if (yearly.error || rates.error || credits.error) return { status: "error" };

  // ה-view מסנן לפי ההגדרה בעצמו. שורה של ספק אחר פירושה שההגדרה הוחלפה בין הקריאות.
  const creditRows = credits.data ?? [];
  if (creditRows.some((row) => num(row.supplier_id) !== supplierId)) return { status: "error" };

  const totals = summarizeTotals(
    (yearly.data ?? []).map((r) => ({
      store_id: r.store_id,
      units: num(r.units),
      amount: num(r.amount),
      commission: numOrNull(r.commission),
      units_without_rate: numOrNull(r.units_without_rate),
    })),
    rates.access,
  );
  return {
    status: "ready",
    year,
    supplierName: supplier.data?.name ?? null,
    lastCreditDate: creditRows[0]?.last_credit_date ?? null,
    owed: summarizeOwed({
      units: totals.units,
      salesAmount: totals.amount,
      commission: totals.commission,
      commissionPartial: totals.commissionState === "partial",
      creditsReceived: creditRows.reduce((sum, row) => sum + num(row.amount), 0),
    }),
  };
}
