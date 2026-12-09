/**
 * קריאות מהמסד של מודול מחסנים. שרת בלבד.
 *
 * כל פונקציה מיוצאת מתחילה בשומר, קוראת מ-mart או מ-app דרך הלקוח של המשתמש
 * (כפוף ל-RLS), ומחזירה נתונים מוכנים. החישוב עצמו ב-domain/transfers.ts.
 *
 * אף שאילתה כאן לא הורצה מול מסד. שמות העמודות הוצמדו לקובצי ההגירה.
 */
import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { requireModule, type CurrentUser } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { classifyStore, recommendTransfers, type MinMax } from "./domain/transfers";
import { toTransferLines } from "./domain/view";
import type {
  DepartmentRow,
  ItemMinMaxRow,
  MinMaxScreenData,
  ProductMinMax,
  Option,
  ProductRow,
  ReportSummary,
  StockOverviewRow,
  StoreDefaultRow,
  StoreInfo,
  StoreRow,
  TransferLine,
  TransferReportLineRow,
  TransferReportRow,
} from "./types";

type Db = SupabaseClient;
type DbError = { message: string } | null;

const FETCH_PAGE = 1000;
/** מעבר לזה עוצרים בשגיאה גלויה. לא חותכים בשקט (באג B15 במערכת הישנה). */
const MAX_ROWS = 200_000;
const ID_CHUNK = 300;

function fail(what: string, error: DbError): never {
  throw new Error(`${what}: ${error?.message ?? "שגיאה לא ידועה"}`);
}

type Ranged = {
  range(from: number, to: number): PromiseLike<{ data: unknown; error: DbError; count: number | null }>;
};

/**
 * קורא את כל השורות של שאילתה, 1,000 בכל פעם. השאילתה חייבת להיות ממוינת
 * במיון קבוע (אחרת דפים חופפים, באג B14 בישנה) ולבקש count: "exact".
 */
async function fetchAll<Row>(what: string, build: () => Ranged): Promise<Row[]> {
  const first = await build().range(0, FETCH_PAGE - 1);
  if (first.error) fail(what, first.error);
  const rows = (first.data ?? []) as Row[];
  const total = first.count ?? rows.length;
  if (total > MAX_ROWS) throw new Error(`${what}: ${total} שורות, יותר ממה שהמסך יודע לחשב בבת אחת`);
  if (total <= FETCH_PAGE) return rows;

  const starts: number[] = [];
  for (let from = FETCH_PAGE; from < total; from += FETCH_PAGE) starts.push(from);
  const rest = await Promise.all(starts.map((from) => build().range(from, from + FETCH_PAGE - 1)));
  for (const page of rest) {
    if (page.error) fail(what, page.error);
    rows.push(...((page.data ?? []) as Row[]));
  }
  return rows;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// ───────────────────────── בסיס: מחסנים, מחלקות, תאריך המלאי ─────────────────────────

export type WarehouseBase = {
  user: CurrentUser;
  /** בעלים וקניין עורכים. מנהל סניף רואה בלבד (כך גם ה-RLS). */
  canEdit: boolean;
  stores: StoreInfo[];
  departments: Option[];
  /** התאריך של תמונת המלאי שעליה נשען החישוב. null = עוד לא נטען מלאי. */
  stockDate: string | null;
  defaults: StoreDefaultRow[];
};

async function loadBase(db: Db, user: CurrentUser): Promise<WarehouseBase> {
  const [stores, departments, status, defaults] = await Promise.all([
    db
      .schema("mart")
      .from("stores")
      .select("id, name, short_name, kind, is_active, display_order")
      .order("display_order")
      .order("id"),
    db.schema("mart").from("departments").select("id, name").order("name"),
    db.schema("mart").from("data_status").select("stock_through").maybeSingle(),
    db.schema("app").from("store_minmax_defaults").select("store_id, min_qty, max_qty"),
  ]);
  if (stores.error) fail("קריאת המחסנים נכשלה", stores.error);
  if (departments.error) fail("קריאת המחלקות נכשלה", departments.error);
  if (status.error) fail("קריאת מצב הנתונים נכשלה", status.error);
  if (defaults.error) fail("קריאת ברירות המחדל נכשלה", defaults.error);

  const storeRows = (stores.data ?? []) as Array<
    Pick<StoreRow, "id" | "name" | "short_name" | "kind" | "is_active" | "display_order">
  >;
  return {
    user,
    canEdit: user.role !== "manager",
    stores: storeRows.map((s) => ({
      id: s.id,
      name: s.short_name?.trim() || s.name,
      role: classifyStore({ kind: s.kind, isActive: s.is_active }),
      order: s.display_order,
    })),
    departments: ((departments.data ?? []) as DepartmentRow[]).map((d) => ({ id: d.id, name: d.name })),
    stockDate: (status.data as { stock_through: string | null } | null)?.stock_through ?? null,
    defaults: (defaults.data ?? []) as StoreDefaultRow[],
  };
}

export async function getWarehouseBase(): Promise<WarehouseBase> {
  const user = await requireModule("warehouse");
  return loadBase(await createServerSupabase(), user);
}

// ───────────────────────── החישוב החי ─────────────────────────

export type LiveRecommendations = {
  lines: TransferLine[];
  /** פריטים שחסרים בסניף ואין מאיפה להשלים, מתוך פריטים שיש להם מלאי ברשת. */
  shortageCount: number;
};

async function loadLive(db: Db, base: WarehouseBase, departmentId: number | null): Promise<LiveRecommendations> {
  const participating = base.stores.filter((s) => s.role !== "excluded").map((s) => s.id);
  if (participating.length === 0) return { lines: [], shortageCount: 0 };

  // רק שורות עם מלאי חיובי: פריט בלי מלאי בשום מחסן משתתף אין מאיפה להעביר,
  // ויעד בלי שורה נחשב 0. זה מקטין מאוד את מספר השורות.
  const [stockRows, overrideRows] = await Promise.all([
    fetchAll<StockOverviewRow>("קריאת המלאי נכשלה", () => {
      let query = db
        .schema("mart")
        .from("product_store_overview")
        .select("product_id, store_id, stock_qty, product_name, item_code, department_id", { count: "exact" })
        .in("store_id", participating)
        .gt("stock_qty", 0);
      if (departmentId !== null) query = query.eq("department_id", departmentId);
      return query.order("product_id").order("store_id");
    }),
    fetchAll<ItemMinMaxRow>("קריאת ההגדרות לפריטים נכשלה", () =>
      db
        .schema("app")
        .from("item_minmax")
        .select("product_id, store_id, min_qty, max_qty", { count: "exact" })
        .in("store_id", participating)
        .order("product_id")
        .order("store_id"),
    ),
  ]);

  const products = new Map<number, { name: string; itemCode: string | null; departmentId: number | null }>();
  for (const row of stockRows) {
    if (!products.has(row.product_id)) {
      products.set(row.product_id, {
        name: row.product_name,
        itemCode: row.item_code,
        departmentId: row.department_id,
      });
    }
  }

  const result = recommendTransfers({
    stores: base.stores,
    stock: stockRows.map((r) => ({ productId: r.product_id, storeId: r.store_id, qty: Number(r.stock_qty) })),
    defaults: new Map<number, MinMax>(base.defaults.map((d) => [d.store_id, { min: d.min_qty, max: d.max_qty }])),
    overrides: overrideRows.map((o) => ({
      productId: o.product_id,
      storeId: o.store_id,
      min: o.min_qty,
      max: o.max_qty,
    })),
  });

  return {
    lines: toTransferLines(result.transfers, products),
    shortageCount: new Set(result.shortages.map((s) => s.productId)).size,
  };
}

/** ההמלצות לפי המלאי העדכני. משמש גם את המסך וגם את שמירת הדוח, כדי שיישמר בדיוק מה שהוצג. */
export async function getLiveRecommendations(departmentId: number | null): Promise<LiveRecommendations> {
  const user = await requireModule("warehouse");
  const db = await createServerSupabase();
  return loadLive(db, await loadBase(db, user), departmentId);
}

// ───────────────────────── דוחות שמורים ─────────────────────────

async function loadProducts(db: Db, ids: number[]): Promise<Map<number, ProductRow>> {
  const unique = [...new Set(ids)];
  const pages = await Promise.all(
    chunk(unique, ID_CHUNK).map((part) =>
      db.schema("mart").from("products").select("id, item_code, name, department_id, department_name").in("id", part),
    ),
  );
  const map = new Map<number, ProductRow>();
  for (const page of pages) {
    if (page.error) fail("קריאת שמות הפריטים נכשלה", page.error);
    for (const row of (page.data ?? []) as ProductRow[]) map.set(row.id, row);
  }
  return map;
}

const REPORT_LINE_COLUMNS =
  "id, report_id, product_id, from_store_id, to_store_id, suggested_qty, qty, is_removed, done_at, done_by";

async function loadReportLines(db: Db, reportId: number): Promise<TransferLine[]> {
  const rows = await fetchAll<TransferReportLineRow>("קריאת שורות הדוח נכשלה", () =>
    db
      .schema("app")
      .from("transfer_report_lines")
      .select(REPORT_LINE_COLUMNS, { count: "exact" })
      .eq("report_id", reportId)
      .eq("is_removed", false)
      .order("id"),
  );
  const products = await loadProducts(
    db,
    rows.map((r) => r.product_id),
  );
  return rows.map((row) => {
    const product = products.get(row.product_id);
    return {
      key: String(row.id),
      lineId: row.id,
      productId: row.product_id,
      productName: product?.name ?? `פריט ${row.product_id}`,
      itemCode: product?.item_code ?? null,
      departmentId: product?.department_id ?? null,
      fromStoreId: row.from_store_id,
      toStoreId: row.to_store_id,
      qty: row.qty,
      toMinQty: null,
      toStockBefore: null,
      toMin: null,
      done: row.done_at !== null,
    };
  });
}

const REPORT_COLUMNS = "id, title, department_id, stock_date, is_starred, notes, created_by, created_at";

async function summarize(db: Db, base: WarehouseBase, reports: TransferReportRow[]): Promise<ReportSummary[]> {
  if (reports.length === 0) return [];
  const creators = [...new Set(reports.map((r) => r.created_by).filter((id): id is string => !!id))];
  const lines = () => db.schema("app").from("transfer_report_lines").select("id", { count: "exact", head: true });

  const [names, totals, dones] = await Promise.all([
    creators.length
      ? db.schema("app").from("user_directory").select("user_id, display_name").in("user_id", creators)
      : Promise.resolve({ data: [], error: null }),
    Promise.all(reports.map((r) => lines().eq("report_id", r.id).eq("is_removed", false))),
    Promise.all(
      reports.map((r) => lines().eq("report_id", r.id).eq("is_removed", false).not("done_at", "is", null)),
    ),
  ]);
  const nameOf = new Map(
    ((names.data ?? []) as Array<{ user_id: string; display_name: string | null }>).map((u) => [
      u.user_id,
      u.display_name,
    ]),
  );
  const departmentOf = new Map(base.departments.map((d) => [d.id, d.name]));
  for (const result of [...totals, ...dones]) {
    if (result.error) fail("ספירת שורות הדוח נכשלה", result.error);
  }

  return reports.map((r, i) => ({
    id: r.id,
    title: r.title,
    stockDate: r.stock_date,
    createdAt: r.created_at,
    createdByName: (r.created_by && nameOf.get(r.created_by)) || null,
    departmentName: r.department_id === null ? null : (departmentOf.get(r.department_id) ?? null),
    lineCount: totals[i]?.count ?? 0,
    doneCount: dones[i]?.count ?? 0,
  }));
}

export const REPORTS_PAGE_SIZE = 10;

export async function getReportHistory(page: number): Promise<{
  base: WarehouseBase;
  reports: ReportSummary[];
  page: number;
  pageCount: number;
}> {
  const user = await requireModule("warehouse");
  const db = await createServerSupabase();
  const current = Math.max(1, Math.floor(page) || 1);
  const from = (current - 1) * REPORTS_PAGE_SIZE;

  const [base, list] = await Promise.all([
    loadBase(db, user),
    db
      .schema("app")
      .from("transfer_reports")
      .select(REPORT_COLUMNS, { count: "exact" })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + REPORTS_PAGE_SIZE - 1),
  ]);
  if (list.error) fail("קריאת הדוחות נכשלה", list.error);

  return {
    base,
    reports: await summarize(db, base, (list.data ?? []) as TransferReportRow[]),
    page: current,
    pageCount: Math.max(1, Math.ceil((list.count ?? 0) / REPORTS_PAGE_SIZE)),
  };
}

export type SavedReport = { summary: ReportSummary; lines: TransferLine[] };

async function loadReport(db: Db, base: WarehouseBase, row: TransferReportRow): Promise<SavedReport> {
  const [lines, summaries] = await Promise.all([loadReportLines(db, row.id), summarize(db, base, [row])]);
  const summary = summaries[0]!;
  return {
    // מנהל רואה רק את השורות של הסניף שלו, ולכן הספירה היא של מה שנקרא בפועל.
    summary: { ...summary, lineCount: lines.length, doneCount: lines.filter((l) => l.done).length },
    lines,
  };
}

export async function getReport(reportId: number): Promise<{ base: WarehouseBase; report: SavedReport | null }> {
  const user = await requireModule("warehouse");
  const db = await createServerSupabase();
  const [base, found] = await Promise.all([
    loadBase(db, user),
    db.schema("app").from("transfer_reports").select(REPORT_COLUMNS).eq("id", reportId).maybeSingle(),
  ]);
  if (found.error) fail("קריאת הדוח נכשלה", found.error);
  const row = found.data as TransferReportRow | null;
  return { base, report: row ? await loadReport(db, base, row) : null };
}

// ───────────────────────── המסך הראשי: מה להעביר היום ─────────────────────────

export type TodayData = {
  base: WarehouseBase;
} & (
  | { mode: "live"; live: LiveRecommendations }
  /** דוח שנשמר על תמונת המלאי הנוכחית: זו רשימת העבודה של היום, עם הסימונים. */
  | { mode: "saved"; report: SavedReport }
  /** מנהל סניף: לא רואה מלאי של אחרים, ולכן רואה את הדוח השמור האחרון. */
  | { mode: "manager"; report: SavedReport | null }
);

export async function getTodayData(options: { departmentId: number | null; fresh: boolean }): Promise<TodayData> {
  const user = await requireModule("warehouse");
  const db = await createServerSupabase();
  const base = await loadBase(db, user);
  const reports = () => db.schema("app").from("transfer_reports").select(REPORT_COLUMNS);
  const newest = { ascending: false } as const;

  if (user.role === "manager") {
    const latest = await reports().order("created_at", newest).limit(1).maybeSingle();
    if (latest.error) fail("קריאת הדוח האחרון נכשלה", latest.error);
    const row = latest.data as TransferReportRow | null;
    return { base, mode: "manager", report: row ? await loadReport(db, base, row) : null };
  }

  if (!options.fresh && base.stockDate) {
    let query = reports().eq("stock_date", base.stockDate);
    // דוח של כל המחלקות מתאים לכל סינון; דוח של מחלקה אחת רק כשמסננים לפיה.
    query =
      options.departmentId === null
        ? query.is("department_id", null)
        : query.or(`department_id.is.null,department_id.eq.${options.departmentId}`);
    const todays = await query.order("created_at", newest).limit(1).maybeSingle();
    if (todays.error) fail("קריאת הדוח של היום נכשלה", todays.error);
    const row = todays.data as TransferReportRow | null;
    if (row) return { base, mode: "saved", report: await loadReport(db, base, row) };
  }

  return { base, mode: "live", live: await loadLive(db, base, options.departmentId) };
}

// ───────────────────────── מינימום ומקסימום ─────────────────────────

export const OVERRIDES_PAGE_SIZE = 30;
const SEARCH_LIMIT = 20;

export type MinMaxData = MinMaxScreenData & { base: WarehouseBase };

/** מנקה את מחרוזת החיפוש מתווים שיש להם משמעות בסינון של PostgREST. */
function cleanSearch(raw: string): string {
  return raw
    .replace(/[,()%*\\"]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

export async function getMinMaxData(options: {
  query: string;
  productId: number | null;
  page: number;
}): Promise<MinMaxData> {
  const user = await requireModule("warehouse");
  const db = await createServerSupabase();
  const query = cleanSearch(options.query);
  const current = Math.max(1, Math.floor(options.page) || 1);
  const from = (current - 1) * OVERRIDES_PAGE_SIZE;
  const productId = options.productId;

  const [base, search, list, product, productOverrides, productStock] = await Promise.all([
    loadBase(db, user),
    query.length >= 2
      ? db
          .schema("mart")
          .from("products")
          .select("id, item_code, name, department_id, department_name")
          .eq("is_active", true)
          .eq("is_pseudo", false)
          .or(`name.ilike.%${query}%,item_code.ilike.%${query}%`)
          .order("name")
          .limit(SEARCH_LIMIT)
      : null,
    db
      .schema("app")
      .from("item_minmax")
      .select("product_id, store_id, min_qty, max_qty", { count: "exact" })
      .order("product_id")
      .order("store_id")
      .range(from, from + OVERRIDES_PAGE_SIZE - 1),
    productId === null
      ? null
      : db
          .schema("mart")
          .from("products")
          .select("id, item_code, name, department_id, department_name")
          .eq("id", productId)
          .maybeSingle(),
    productId === null
      ? null
      : db.schema("app").from("item_minmax").select("product_id, store_id, min_qty, max_qty").eq("product_id", productId),
    productId === null
      ? null
      : db.schema("mart").from("product_store_overview").select("store_id, stock_qty").eq("product_id", productId),
  ]);
  if (search?.error) fail("חיפוש הפריט נכשל", search.error);
  if (list.error) fail("קריאת ההגדרות לפריטים נכשלה", list.error);
  if (product?.error) fail("קריאת הפריט נכשלה", product.error);
  if (productOverrides?.error) fail("קריאת ההגדרות של הפריט נכשלה", productOverrides.error);
  if (productStock?.error) fail("קריאת המלאי של הפריט נכשלה", productStock.error);

  const listRows = (list.data ?? []) as ItemMinMaxRow[];
  const names = await loadProducts(
    db,
    listRows.map((r) => r.product_id),
  );

  let selected: ProductMinMax | null = null;
  const productRow = (product?.data ?? null) as ProductRow | null;
  if (productRow) {
    const overrideOf = new Map(((productOverrides?.data ?? []) as ItemMinMaxRow[]).map((o) => [o.store_id, o]));
    const stockOf = new Map(
      ((productStock?.data ?? []) as Array<{ store_id: number; stock_qty: number | string }>).map((s) => [
        s.store_id,
        Number(s.stock_qty),
      ]),
    );
    const defaultOf = new Map(base.defaults.map((d) => [d.store_id, d]));
    selected = {
      product: productRow,
      stores: base.stores
        .filter((s) => s.role !== "excluded")
        .map((store) => {
          const override = overrideOf.get(store.id);
          const fallback = defaultOf.get(store.id);
          return {
            store,
            stock: stockOf.get(store.id) ?? null,
            override: override ? { min: override.min_qty, max: override.max_qty } : null,
            fallback: fallback ? { min: fallback.min_qty, max: fallback.max_qty } : null,
          };
        }),
    };
  }

  return {
    base,
    query,
    results: search ? ((search.data ?? []) as ProductRow[]) : null,
    selected,
    overrides: listRows.map((r) => ({
      productId: r.product_id,
      productName: names.get(r.product_id)?.name ?? `פריט ${r.product_id}`,
      itemCode: names.get(r.product_id)?.item_code ?? null,
      storeId: r.store_id,
      min: r.min_qty,
      max: r.max_qty,
    })),
    overrideCount: list.count ?? listRows.length,
    page: current,
    pageCount: Math.max(1, Math.ceil((list.count ?? 0) / OVERRIDES_PAGE_SIZE)),
  };
}
