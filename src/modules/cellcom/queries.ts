/**
 * קריאות מהמסד של מודול סלקום. שרת בלבד.
 *
 * כל פונקציה מתחילה בשומר וקוראת דרך הלקוח של המשתמש, כך ש-RLS קובע מה חוזר:
 * בעלים רואה הכול, מנהל את הסניף שלו, סוכן את המכירות של עצמו.
 * אף שאילתה כאן לא הורצה מול מסד; שמות העמודות הוצמדו לקובצי ההגירה.
 */
import "server-only";

import { requireModule, requireRole } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import {
  monthRange,
  summarizeSales,
  type CommissionRate,
  type DailySales,
  type MonthSummary,
} from "./domain/commission";
import { summarizeOwed, type OwedSummary } from "./domain/owed";
import { todayInIsrael } from "./domain/sale";
import { daysSince, summarizeStock, type StockSummary } from "./domain/stock";
import type {
  CellcomAliasRow,
  CellcomModelRow,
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
/** מפתח ההגדרה שמחזיק את מזהה הספק (המפיץ) שמזכה על מכירות סלקום. */
export const DISTRIBUTOR_SETTING_KEY = "cellcom.distributor_supplier_id";

const num = (value: unknown): number => (typeof value === "number" ? value : Number(value ?? 0));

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
 * סיכום החודש: יחידות, סכום, ועמלה לבעלים.
 * קורא את הסיכום היומי (מכירות פעילות בלבד) ואת התעריפים, והחישוב נעשה ב-domain.
 */
export async function getMonthOverview(filter: Pick<SalesFilter, "month" | "storeId" | "employeeId">): Promise<MonthOverview> {
  const user = await requireModule("cellcom");
  const supabase = await createServerSupabase();
  const { from, toExclusive } = monthRange(filter.month);

  let daily = supabase
    .schema("app")
    .from("cellcom_sales_daily")
    .select("sale_date, store_id, employee_id, units, amount")
    .gte("sale_date", from)
    .lt("sale_date", toExclusive);
  if (filter.storeId !== null) daily = daily.eq("store_id", filter.storeId);
  if (filter.employeeId !== null) daily = daily.eq("employee_id", filter.employeeId);

  const isOwner = user.role === "owner";
  const [dailyResult, ratesResult] = await Promise.all([
    daily.limit(2000).returns<DailySales[]>(),
    isOwner
      ? supabase.schema("app").from("cellcom_commission_rates").select("valid_from, amount_per_unit").returns<CommissionRate[]>()
      : Promise.resolve({ data: null, error: null }),
  ]);

  const rows = (dailyResult.data ?? []).map((r) => ({ ...r, units: num(r.units), amount: num(r.amount) }));
  const rates = isOwner ? (ratesResult.data ?? []).map((r) => ({ ...r, amount_per_unit: num(r.amount_per_unit) })) : null;
  return { summary: summarizeSales(rows, rates), loadError: Boolean(dailyResult.error || ratesResult.error) };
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
  /** האם ייתכן שלא כל המכירות מאז הצילום נספרו (יותר מ-1000). */
  salesTruncated: boolean;
  loadError: boolean;
};

const SALES_SINCE_LIMIT = 1000;

/** הצילום האחרון, לפי דגם וסניף, עם הפחתת המכירות שנרשמו אחריו. */
export async function getStockOverview(): Promise<StockOverview> {
  await requireModule("cellcom");
  const supabase = await createServerSupabase();
  const empty: StockOverview = { snapshot: null, summary: null, unmatched: [], modelLabels: {}, salesTruncated: false, loadError: false };

  const { data: snapshot, error: snapshotError } = await supabase
    .schema("app")
    .from("cellcom_stock_snapshots")
    .select("id, snapshot_date, source_file, total_qty, total_value, created_at")
    .order("snapshot_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<CellcomSnapshotRow>();
  if (snapshotError) return { ...empty, loadError: true };
  if (!snapshot) return empty;

  const [items, sales, stores, models] = await Promise.all([
    supabase
      .schema("app")
      .from("cellcom_stock_items")
      .select("id, snapshot_id, store_id, sku, item_name, model_key, qty, unit_price")
      .eq("snapshot_id", snapshot.id)
      .limit(2000)
      .returns<CellcomStockItemRow[]>(),
    supabase
      .schema("app")
      .from("cellcom_sales")
      .select("store_id, model_key")
      .eq("status", "active")
      .gt("sale_date", snapshot.snapshot_date)
      .limit(SALES_SINCE_LIMIT)
      .returns<Array<{ store_id: number; model_key: string | null }>>(),
    supabase.schema("mart").from("stores").select("id, parent_store_id").returns<Array<{ id: number; parent_store_id: number | null }>>(),
    supabase.schema("app").from("cellcom_models").select("key, label").returns<Array<{ key: string; label: string }>>(),
  ]);

  const branchOf = new Map<number, number>();
  for (const store of stores.data ?? []) if (store.parent_store_id !== null) branchOf.set(store.id, store.parent_store_id);

  const lines = (items.data ?? []).map((i) => ({ ...i, qty: num(i.qty), unit_price: num(i.unit_price) }));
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
    summary: summarizeStock(lines, sales.data ?? [], branchOf),
    unmatched: [...unmatchedByName.entries()].map(([itemName, qty]) => ({ itemName, qty })),
    modelLabels: Object.fromEntries((models.data ?? []).map((m) => [m.key, m.label])),
    salesTruncated: (sales.data ?? []).length >= SALES_SINCE_LIMIT,
    loadError: Boolean(items.error || sales.error || stores.error || models.error),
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
 * קורא את app.cellcom_sales_daily לשנה (עד 5,000 שורות), את התעריפים, ואת app.supplier_invoices.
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

  const today = todayInIsrael();
  const year = Number(today.slice(0, 4));
  const from = `${year}-01-01`;
  const toExclusive = `${year + 1}-01-01`;

  const [daily, rates, credits, supplier] = await Promise.all([
    supabase
      .schema("app")
      .from("cellcom_sales_daily")
      .select("sale_date, store_id, employee_id, units, amount")
      .gte("sale_date", from)
      .lt("sale_date", toExclusive)
      .limit(5000)
      .returns<DailySales[]>(),
    supabase.schema("app").from("cellcom_commission_rates").select("valid_from, amount_per_unit").returns<CommissionRate[]>(),
    supabase
      .schema("app")
      .from("supplier_invoices")
      .select("amount, issue_date")
      .eq("supplier_id", supplierId)
      .eq("document_type", "credit_note")
      .eq("status", "approved")
      .gte("issue_date", from)
      .lt("issue_date", toExclusive)
      .order("issue_date", { ascending: false })
      .limit(2000)
      .returns<Array<{ amount: number; issue_date: string }>>(),
    supabase.schema("mart").from("suppliers").select("id, name").eq("id", supplierId).maybeSingle<Named>(),
  ]);
  if (daily.error || rates.error || credits.error) return { status: "error" };

  const summary = summarizeSales(
    (daily.data ?? []).map((r) => ({ ...r, units: num(r.units), amount: num(r.amount) })),
    (rates.data ?? []).map((r) => ({ ...r, amount_per_unit: num(r.amount_per_unit) })),
  );
  const creditRows = credits.data ?? [];
  return {
    status: "ready",
    year,
    supplierName: supplier.data?.name ?? null,
    lastCreditDate: creditRows[0]?.issue_date ?? null,
    owed: summarizeOwed({
      units: summary.units,
      salesAmount: summary.amount,
      commission: summary.commission,
      commissionPartial: summary.commissionState === "partial",
      creditsReceived: creditRows.reduce((sum, row) => sum + num(row.amount), 0),
    }),
  };
}

