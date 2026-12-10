/**
 * קריאות מהמסד של מודול רכש. שרת בלבד.
 *
 * כל פונקציה מיוצאת מתחילה בשומר, קוראת מ-mart או מ-app דרך הלקוח של המשתמש (כפוף ל-RLS),
 * ומחזירה נתונים מוכנים לתצוגה. כל חישוב נעשה ב-domain; כאן רק שליפה והרכבה.
 *
 * למה נטענים פריטים לשרת: הכלל "צריך להזמין" משווה בין עמודות (מלאי מול קצב × ימים), ואת זה
 * אי אפשר לסנן דרך ה-API בלי view ייעודי. לכן המסד מסנן את מה שאפשר (נמכר ב-90 יום, או יש
 * מלאי), השרת טוען את השורות האלה בדפים של 1,000 עד הסוף, ורק הסיכום עובר לדפדפן. אם נחצית
 * תקרת הבטיחות, המסך אומר זאת (notes.truncated) במקום לחתוך בשקט כמו במערכת הישנה.
 */
import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { requireModule } from "@/lib/auth";
import { readAll, readAllByIds } from "@/lib/supabase/read-all";
import { createServerSupabase } from "@/lib/supabase/server";
import { resolveSettings, SETTING_DEFS, type ResolvedSettings } from "./domain/settings";
import {
  buildStuckList,
  buildSuggestions,
  orderTotal,
  paginate,
  stuckTotals,
  summarizeSuppliers,
  type ProductFacts,
} from "./domain/suggestions";
import type {
  ExcludedData,
  OfferView,
  OrderDetail,
  OrdersData,
  OrderStatus,
  ProductOverviewRow,
  PurchaseOrderLineRow,
  PurchaseOrderRow,
  SettingRow,
  SettingsData,
  StuckData,
  SupplierOfferRow,
  SupplierSuggestionData,
  SuppliersToOrderData,
} from "./types";

const PRODUCT_COLUMNS =
  "product_id, product_name, item_code, department_name, product_is_active, stock_qty, stock_value, " +
  "sold_30d, sold_60d, sold_90d, last_sale_date, first_receipt_date, last_unit_cost, last_supplier_id, last_supplier_name, is_pseudo";

const FETCH_PAGE = 1000;
/** תקרת בטיחות לשליפה אחת. בקטלוג יש כ-9,700 פריטים; מעבר לזה משהו לא תקין והמסך מודיע. */
const MAX_ROWS = 30_000;
/** הזמנות במצב "נשלחה" שעוד לא התקבלו. מעבר לזה כנראה לא מסמנים הזמנות שהתקבלו, והמסך מודיע. */
const MAX_OPEN_ORDERS = 5_000;
/** שורות הזמנה בקריאה אחת (הזמנות שבדרך, או עמוד של הזמנות). */
const MAX_ORDER_LINES = 100_000;

export const SUPPLIERS_PAGE_SIZE = 30;
export const ORDERS_PAGE_SIZE = 20;
export const STUCK_PAGE_SIZE = 40;

/** היום לפי שעון ישראל, YYYY-MM-DD. */
function todayInIsrael(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
}

function num(value: number | string | null): number | null {
  if (value === null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toFacts(row: ProductOverviewRow): ProductFacts {
  return {
    productId: row.product_id,
    name: row.product_name,
    itemCode: row.item_code,
    departmentName: row.department_name,
    isActive: row.product_is_active,
    stockQty: num(row.stock_qty) ?? 0,
    stockValue: num(row.stock_value),
    sold30d: num(row.sold_30d) ?? 0,
    sold60d: num(row.sold_60d) ?? 0,
    sold90d: num(row.sold_90d) ?? 0,
    lastSaleDate: row.last_sale_date,
    firstReceiptDate: row.first_receipt_date,
    lastUnitCost: num(row.last_unit_cost),
    supplierId: row.last_supplier_id,
    supplierName: row.last_supplier_name,
  };
}

type ProductFilter = {
  /** "sold": נמכר ב-90 הימים האחרונים ופעיל. "stock": יש מלאי. */
  scope: "sold" | "stock";
  /** מספר ספק, או null לפריטים בלי ספק ידוע. undefined: כל הספקים. */
  supplierId?: number | null;
};

async function fetchProducts(supabase: SupabaseClient, filter: ProductFilter): Promise<{ products: ProductFacts[]; truncated: boolean }> {
  const products: ProductFacts[] = [];
  for (let from = 0; from < MAX_ROWS; from += FETCH_PAGE) {
    // פריטי דמה (פריטים חשבונאיים, למשל טרייד-אין) אינם סחורה: לא מזמינים אותם והם אינם עודף.
    let query = supabase.schema("mart").from("product_overview").select(PRODUCT_COLUMNS).eq("is_pseudo", false);
    query = filter.scope === "sold" ? query.gt("sold_90d", 0).eq("product_is_active", true) : query.gt("stock_qty", 0);
    if (filter.supplierId === null) query = query.is("last_supplier_id", null);
    else if (filter.supplierId !== undefined) query = query.eq("last_supplier_id", filter.supplierId);

    const { data, error } = await query.order("product_id").range(from, from + FETCH_PAGE - 1);
    if (error) throw new Error(`טעינת נתוני הפריטים נכשלה: ${error.message}`);
    const rows = (data ?? []) as unknown as ProductOverviewRow[];
    for (const row of rows) products.push(toFacts(row));
    if (rows.length < FETCH_PAGE) return { products, truncated: false };
  }
  return { products, truncated: true };
}

async function fetchSettings(supabase: SupabaseClient): Promise<{ resolved: ResolvedSettings; rows: SettingRow[] }> {
  const { data, error } = await supabase
    .schema("app")
    .from("settings")
    .select("key, value_number, label, unit, min_value, max_value")
    .like("key", "procurement.%");
  if (error) throw new Error(`טעינת הגדרות הרכש נכשלה: ${error.message}`);
  const rows = (data ?? []) as SettingRow[];
  return { resolved: resolveSettings(rows.map((row) => ({ key: row.key, value_number: num(row.value_number) }))), rows };
}

/** יחידות בדרך לכל פריט: שורות בהזמנות שלנו שסומנו "נשלחה" ועוד לא התקבלו. */
async function fetchOnOrder(supabase: SupabaseClient): Promise<Map<number, number>> {
  const onOrder = new Map<number, number>();
  // שתי הקריאות עד הסוף: שורה שנחתכת כאן היא פריט שכבר הוזמן ויוצע להזמין אותו שוב.
  const orders = await readAll<{ id: number }>(
    "ההזמנות שבדרך",
    (from, to) => supabase.schema("app").from("purchase_orders").select("id", { count: "exact" }).eq("status", "sent").order("id").range(from, to),
    { maxRows: MAX_OPEN_ORDERS },
  );
  const ids = orders.map((order) => order.id);
  if (ids.length === 0) return onOrder;

  const lines = await readAllByIds<Pick<PurchaseOrderLineRow, "product_id" | "qty">, number>(
    "שורות ההזמנות שבדרך",
    ids,
    (part, from, to) =>
      supabase
        .schema("app")
        .from("purchase_order_lines")
        .select("order_id, product_id, qty", { count: "exact" })
        .in("order_id", part)
        .order("order_id")
        .order("product_id")
        .range(from, to),
    { maxRows: MAX_ORDER_LINES },
  );
  for (const line of lines) {
    onOrder.set(line.product_id, (onOrder.get(line.product_id) ?? 0) + (num(line.qty) ?? 0));
  }
  return onOrder;
}

async function fetchExcluded(supabase: SupabaseClient): Promise<Set<number>> {
  // עד הסוף: פריט מסומן שנחתך כאן היה חוזר להצעות ההזמנה.
  const rows = await readAll<{ product_id: number }>(
    'הפריטים שסומנו "לא להזמין"',
    (from, to) =>
      supabase
        .schema("app")
        .from("product_settings")
        .select("product_id", { count: "exact" })
        .eq("exclude_from_procurement", true)
        .order("product_id")
        .range(from, to),
    { maxRows: MAX_ROWS },
  );
  return new Set(rows.map((row) => row.product_id));
}

async function loadSuggestionLines(supabase: SupabaseClient, supplierId?: number | null) {
  const [{ resolved }, fetched, onOrder, excluded] = await Promise.all([
    fetchSettings(supabase),
    fetchProducts(supabase, { scope: "sold", supplierId }),
    fetchOnOrder(supabase),
    fetchExcluded(supabase),
  ]);
  const lines = buildSuggestions(fetched.products, { settings: resolved.settings, today: todayInIsrael(), onOrder, excluded });
  return { lines, settings: resolved.settings, notes: { missingSettings: resolved.missing, truncated: fetched.truncated } };
}

/** המסך הראשי: ספקים שצריך להזמין מהם, לפי דחיפות. */
export async function getSuppliersToOrder(page = 1): Promise<SuppliersToOrderData> {
  await requireModule("procurement");
  const supabase = await createServerSupabase();
  const { lines, settings, notes } = await loadSuggestionLines(supabase);

  const all = summarizeSuppliers(lines);
  const paged = paginate(all, page, SUPPLIERS_PAGE_SIZE);
  const total = orderTotal(lines.map((line) => ({ qty: line.suggestedQty, unitCost: line.unitCost })));
  return {
    suppliers: paged.rows,
    page: paged.page,
    pages: paged.pages,
    totalSuppliers: all.filter((supplier) => supplier.supplierId !== null).length,
    totalItems: lines.length,
    urgentItems: lines.filter((line) => line.urgency === "urgent").length,
    totalAmount: total.amount,
    linesWithoutCost: total.linesWithoutCost,
    settings,
    notes,
  };
}

/** הצעת ההזמנה לספק אחד. supplierId = null: הפריטים שאין להם ספק ידוע. null בתוצאה: הספק לא נמצא. */
export async function getSupplierSuggestion(supplierId: number | null): Promise<SupplierSuggestionData | null> {
  await requireModule("procurement");
  const supabase = await createServerSupabase();

  const supplierQuery =
    supplierId === null
      ? Promise.resolve({ data: null, error: null })
      : supabase.schema("mart").from("suppliers").select("id, name").eq("id", supplierId).maybeSingle();
  const [supplier, loaded] = await Promise.all([supplierQuery, loadSuggestionLines(supabase, supplierId)]);
  if (supplier.error) throw new Error(`טעינת הספק נכשלה: ${supplier.error.message}`);
  if (supplierId !== null && !supplier.data) return null;

  const productIds = loaded.lines.map((line) => line.productId);
  let offers: OfferView[] = [];
  if (productIds.length > 0) {
    // רשימת הפריטים יכולה להיות אלפים (בעיקר ב"בלי ספק ידוע"), ולכן בקבוצות ועד הסוף.
    const rows = await readAllByIds<SupplierOfferRow, number>(
      "הצעות המחיר",
      productIds,
      (part, from, to) =>
        supabase
          .schema("app")
          .from("supplier_offers")
          .select("id, product_id, supplier_id, supplier_name, unit_cost, offered_on, notes", { count: "exact" })
          .in("product_id", part)
          .order("offered_on", { ascending: false })
          .order("id")
          .range(from, to),
      { maxRows: MAX_ROWS },
    );
    // כל קבוצה חוזרת ממוינת; אחרי האיחוד ממיינים שוב, החדשות קודם.
    rows.sort((a, b) => (a.offered_on === b.offered_on ? a.id - b.id : a.offered_on < b.offered_on ? 1 : -1));
    offers = rows.map((row) => ({
      id: row.id,
      productId: row.product_id,
      supplierName: row.supplier_name?.trim() || "ספק קיים",
      unitCost: num(row.unit_cost) ?? 0,
      offeredOn: row.offered_on,
      notes: row.notes,
    }));
  }

  return {
    supplierId,
    supplierName: supplierId === null ? "בלי ספק ידוע" : (supplier.data as { name: string }).name,
    lines: loaded.lines,
    offers,
    settings: loaded.settings,
    notes: loaded.notes,
  };
}

async function supplierNames(supabase: SupabaseClient, ids: number[]): Promise<Map<number, string>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await supabase.schema("mart").from("suppliers").select("id, name").in("id", ids);
  if (error) throw new Error(`טעינת שמות הספקים נכשלה: ${error.message}`);
  return new Map(((data ?? []) as Array<{ id: number; name: string }>).map((row) => [row.id, row.name]));
}

/** הזמנות שמורות, החדשות קודם. */
export async function getOrders(page = 1): Promise<OrdersData> {
  await requireModule("procurement");
  const supabase = await createServerSupabase();
  const current = Math.max(1, Math.floor(page) || 1);
  const from = (current - 1) * ORDERS_PAGE_SIZE;

  const { data, error, count } = await supabase
    .schema("app")
    .from("purchase_orders")
    .select("id, supplier_id, status, horizon_days, notes, sent_at, created_at", { count: "exact" })
    .order("created_at", { ascending: false })
    .range(from, from + ORDERS_PAGE_SIZE - 1);
  if (error) throw new Error(`טעינת ההזמנות נכשלה: ${error.message}`);
  const orders = (data ?? []) as PurchaseOrderRow[];
  const ids = orders.map((order) => order.id);

  // הסכום של כל הזמנה מחושב מהשורות שלה, ולכן הן נקראות עד הסוף.
  const [names, lines] = await Promise.all([
    supplierNames(supabase, [...new Set(orders.map((order) => order.supplier_id))]),
    readAllByIds<Pick<PurchaseOrderLineRow, "order_id" | "qty" | "unit_cost">, number>(
      "שורות ההזמנות",
      ids,
      (part, from, to) =>
        supabase
          .schema("app")
          .from("purchase_order_lines")
          .select("order_id, product_id, qty, unit_cost", { count: "exact" })
          .in("order_id", part)
          .order("order_id")
          .order("product_id")
          .range(from, to),
      { maxRows: MAX_ORDER_LINES },
    ),
  ]);

  const byOrder = new Map<number, Array<{ qty: number; unitCost: number | null }>>();
  for (const line of lines) {
    const list = byOrder.get(line.order_id) ?? [];
    list.push({ qty: num(line.qty) ?? 0, unitCost: num(line.unit_cost) });
    byOrder.set(line.order_id, list);
  }

  const total = count ?? orders.length;
  return {
    orders: orders.map((order) => ({
      id: order.id,
      supplierName: names.get(order.supplier_id) ?? `ספק ${order.supplier_id}`,
      status: order.status,
      createdAt: order.created_at,
      total: orderTotal(byOrder.get(order.id) ?? []),
    })),
    page: current,
    pages: Math.max(1, Math.ceil(total / ORDERS_PAGE_SIZE)),
    total,
  };
}

/** הזמנה שמורה אחת, עם השורות שלה. null כשלא נמצאה. */
export async function getOrder(orderId: number): Promise<OrderDetail | null> {
  await requireModule("procurement");
  const supabase = await createServerSupabase();

  const [order, lines] = await Promise.all([
    supabase
      .schema("app")
      .from("purchase_orders")
      .select("id, supplier_id, status, horizon_days, notes, sent_at, created_at")
      .eq("id", orderId)
      .maybeSingle(),
    // עד הסוף: מהשורות האלה נבנים גם הסכום וגם הקובץ שנשלח לספק.
    readAll<PurchaseOrderLineRow>(
      "שורות ההזמנה",
      (from, to) =>
        supabase
          .schema("app")
          .from("purchase_order_lines")
          .select("order_id, product_id, suggested_qty, qty, unit_cost", { count: "exact" })
          .eq("order_id", orderId)
          .order("product_id")
          .range(from, to),
      { maxRows: MAX_ROWS },
    ),
  ]);
  if (order.error) throw new Error(`טעינת ההזמנה נכשלה: ${order.error.message}`);
  if (!order.data) return null;
  const row = order.data as PurchaseOrderRow;
  const lineRows = lines;
  const productIds = lineRows.map((line) => line.product_id);

  const [names, products] = await Promise.all([
    supplierNames(supabase, [row.supplier_id]),
    readAllByIds<{ id: number; name: string; item_code: string | null }, number>(
      "שמות הפריטים",
      productIds,
      (part, from, to) =>
        supabase.schema("mart").from("products").select("id, name, item_code", { count: "exact" }).in("id", part).order("id").range(from, to),
      { maxRows: MAX_ROWS },
    ),
  ]);
  const productById = new Map(products.map((product) => [product.id, product]));

  const view = lineRows
    .map((line) => ({
      productId: line.product_id,
      name: productById.get(line.product_id)?.name ?? `פריט ${line.product_id}`,
      itemCode: productById.get(line.product_id)?.item_code ?? null,
      qty: num(line.qty) ?? 0,
      suggestedQty: num(line.suggested_qty),
      unitCost: num(line.unit_cost),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "he"));

  return {
    id: row.id,
    supplierName: names.get(row.supplier_id) ?? `ספק ${row.supplier_id}`,
    status: row.status as OrderStatus,
    createdAt: row.created_at,
    sentAt: row.sent_at,
    horizonDays: row.horizon_days,
    notes: row.notes,
    lines: view,
    total: orderTotal(view),
  };
}

/** עודפים ומלאי שלא זז, לפי הכסף שתקוע. */
export async function getStuckStock(page = 1): Promise<StuckData> {
  await requireModule("procurement");
  const supabase = await createServerSupabase();
  const [{ resolved }, fetched] = await Promise.all([fetchSettings(supabase), fetchProducts(supabase, { scope: "stock" })]);

  const all = buildStuckList(fetched.products, { settings: resolved.settings, today: todayInIsrael() });
  const paged = paginate(all, page, STUCK_PAGE_SIZE);
  return {
    lines: paged.rows,
    page: paged.page,
    pages: paged.pages,
    totals: stuckTotals(all),
    settings: resolved.settings,
    notes: { missingSettings: resolved.missing, truncated: fetched.truncated },
  };
}

/** הגדרות הרכש למסך ההגדרות. כולם רואים; רק בעלים משנה. */
export async function getProcurementSettings(): Promise<SettingsData> {
  const user = await requireModule("procurement");
  const supabase = await createServerSupabase();
  const { rows } = await fetchSettings(supabase);
  const byKey = new Map(rows.map((row) => [row.key, row]));

  return {
    canEdit: user.role === "owner",
    fields: SETTING_DEFS.map((def) => {
      const value = num(byKey.get(def.key)?.value_number ?? null);
      return {
        key: def.key,
        label: def.label,
        unit: def.unit,
        min: def.min,
        max: def.max,
        value: value ?? def.fallback,
        isMissing: value === null,
        options: def.options ? [...def.options] : null,
      };
    }),
  };
}

export const EXCLUDED_LIMIT = 200;

/** הפריטים שסומנו "לא להזמין יותר", האחרונים קודם. מכאן מחזירים פריט להצעות. */
export async function getExcludedProducts(): Promise<ExcludedData> {
  await requireModule("procurement");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .schema("app")
    .from("product_settings")
    .select("product_id, exclude_reason, updated_at")
    .eq("exclude_from_procurement", true)
    .order("updated_at", { ascending: false })
    .order("product_id")
    .limit(EXCLUDED_LIMIT + 1);
  if (error) throw new Error(`טעינת הפריטים שסומנו "לא להזמין" נכשלה: ${error.message}`);
  const rows = (data ?? []) as Array<{ product_id: number; exclude_reason: string | null; updated_at: string | null }>;
  const shown = rows.slice(0, EXCLUDED_LIMIT);
  if (shown.length === 0) return { items: [], truncated: false };

  const products = await supabase
    .schema("mart")
    .from("products")
    .select("id, name, item_code")
    .in(
      "id",
      shown.map((row) => row.product_id),
    );
  if (products.error) throw new Error(`טעינת שמות הפריטים נכשלה: ${products.error.message}`);
  const byId = new Map(
    ((products.data ?? []) as Array<{ id: number; name: string; item_code: string | null }>).map((product) => [product.id, product]),
  );

  return {
    items: shown.map((row) => ({
      productId: row.product_id,
      name: byId.get(row.product_id)?.name ?? `פריט ${row.product_id}`,
      itemCode: byId.get(row.product_id)?.item_code ?? null,
      reason: row.exclude_reason,
      updatedAt: row.updated_at,
    })),
    truncated: rows.length > EXCLUDED_LIMIT,
  };
}
