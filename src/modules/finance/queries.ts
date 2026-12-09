/**
 * קריאות מהמסד של מודול כספים. שרת בלבד.
 *
 * כל פונקציה מתחילה בשומר וקוראת דרך הלקוח של המשתמש (כפוף ל-RLS).
 * אין כאן חישוב עסקי: היתרה, הקיבוץ לשבועות והתזרים נמצאים ב-domain.
 * אף שאילתה כאן לא הורצה מול מסד; שמות העמודות הוצמדו לקובצי ההגירה.
 */
import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { requireModule } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { buildCheckFlow, groupByWeek, MONTH_DAYS, summarizeUpcoming } from "./domain/check-flow";
import type { ExistingCheck } from "./domain/check-import-plan";
import { addDays, todayInIsrael, type IsoDate } from "./domain/dates";
import { sumAmounts, toAmount } from "./domain/money";
import type { ReconRow } from "./domain/reconcile";
import { computeSupplierBalance, explainBalance, sortByBalance, type BalanceComponents } from "./domain/supplier-balance";
import type { SupplierRef } from "./domain/supplier-match";
import { toCheckView, toComponents, toLedgerEntry } from "./mappers";
import {
  CHECK_COLUMNS,
  LEDGER_COLUMNS,
  type BalanceComponentsRow,
  type CheckFlowData,
  type CheckRow,
  type ChecksScreenData,
  type ChecksView,
  type FinanceOverview,
  type LedgerRow,
  type SupplierCategory,
  type SupplierLedgerData,
  type SupplierListItem,
  type SupplierOption,
  type SupplierRow,
} from "./types";

const BATCH = 1000;
const OPEN_PAGE = 200;
const LIST_PAGE = 50;

type PageResult<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** PostgREST מחזיר עד 1,000 שורות לקריאה. כאן קוראים עד הסוף, כדי שסכום לא ייחתך בשקט. */
async function fetchAll<T>(what: string, page: (from: number, to: number) => PageResult<T>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += BATCH) {
    const { data, error } = await page(from, from + BATCH - 1);
    if (error) throw new Error(`קריאת ${what} נכשלה: ${error.message}`);
    out.push(...(data ?? []));
    if (!data || data.length < BATCH) return out;
  }
}

function fail(what: string, error: { message: string } | null): void {
  if (error) throw new Error(`קריאת ${what} נכשלה: ${error.message}`);
}

async function loadSuppliers(supabase: SupabaseClient): Promise<SupplierRow[]> {
  return fetchAll<SupplierRow>("רשימת הספקים", (from, to) =>
    supabase.schema("mart").from("suppliers").select("id, comax_code, name, is_placeholder, is_active").order("id").range(from, to),
  );
}

const nameMap = (suppliers: SupplierRow[]) => new Map(suppliers.map((s) => [s.id, s.name]));

/** המסך הראשי: מה יוצא השבוע ובשלושים הימים הקרובים, ויתרה לכל ספק. */
export async function getFinanceOverview(): Promise<FinanceOverview> {
  await requireModule("finance");
  const supabase = await createServerSupabase();
  const today = todayInIsrael(new Date());
  const horizon = addDays(today, MONTH_DAYS - 1);

  const [suppliers, components, settings, upcomingRows, unlinkedRows, anyCheck] = await Promise.all([
    loadSuppliers(supabase),
    fetchAll<BalanceComponentsRow>("מרכיבי היתרות", (from, to) =>
      supabase.schema("app").from("supplier_balance_components").select("*").order("supplier_id").order("year").range(from, to),
    ),
    fetchAll<{ supplier_id: number; category: SupplierCategory }>("הגדרות הספקים", (from, to) =>
      supabase.schema("app").from("supplier_settings").select("supplier_id, category").order("supplier_id").range(from, to),
    ),
    fetchAll<CheckRow>("השיקים הקרובים", (from, to) =>
      supabase
        .schema("app")
        .from("checks_effective")
        .select(CHECK_COLUMNS)
        .eq("direction", "outgoing")
        .eq("is_open", true)
        .lte("due_date", horizon)
        .order("due_date")
        .order("id")
        .range(from, to),
    ),
    fetchAll<{ amount: string | number }>("שיקים בלי ספק", (from, to) =>
      supabase
        .schema("app")
        .from("checks_effective")
        .select("amount")
        .eq("direction", "outgoing")
        .eq("is_open", true)
        .is("supplier_id", null)
        .order("id")
        .range(from, to),
    ),
    supabase.schema("app").from("checks").select("id", { count: "exact", head: true }),
  ]);
  fail("מספר השיקים", anyCheck.error);

  const names = nameMap(suppliers);
  const checks = upcomingRows.map((row) => toCheckView(row, names, today));
  const upcoming = summarizeUpcoming(checks, today);
  const weekEnd = addDays(today, 6);

  const bySupplier = new Map<number, BalanceComponents[]>();
  for (const row of components) {
    const list = bySupplier.get(row.supplier_id) ?? [];
    list.push(toComponents(row));
    bySupplier.set(row.supplier_id, list);
  }
  // מיפוי 02 סעיף 3.2 כלל 4: ספקי טרייד-אין וספקים פנימיים לא מוצגים ברשימת היתרות.
  const hidden = new Set(settings.filter((s) => s.category === "trade_in" || s.category === "internal").map((s) => s.supplier_id));

  const items: SupplierListItem[] = [];
  for (const supplier of suppliers) {
    const rows = bySupplier.get(supplier.id);
    if (!rows || hidden.has(supplier.id) || supplier.is_placeholder) continue;
    const balance = computeSupplierBalance(rows);
    items.push({ id: supplier.id, name: supplier.name, balance: balance.balance, openChecks: balance.openChecks });
  }
  const withBalance = sortByBalance(items.filter((s) => s.balance !== 0));

  return {
    today,
    upcoming,
    totalDebt: sumAmounts(withBalance.map((s) => s.balance)),
    weekChecks: checks.filter((c) => c.dueDate <= weekEnd),
    suppliers: withBalance,
    settled: sortByBalance(items.filter((s) => s.balance === 0)),
    unlinked: { count: unlinkedRows.length, total: sumAmounts(unlinkedRows.map((r) => toAmount(r.amount))) },
    isEmpty: (anyCheck.count ?? 0) === 0 && components.length === 0,
  };
}

/** כרטסת ספק: היתרה, ממה היא מורכבת, והתנועות. */
export async function getSupplierLedger(
  supplierId: number,
  options: { view: "balance" | "all"; page: number },
): Promise<SupplierLedgerData | null> {
  await requireModule("finance");
  const supabase = await createServerSupabase();
  const ledger = () => supabase.schema("app").from("supplier_ledger").select(LEDGER_COLUMNS).eq("supplier_id", supplierId);

  const supplierQuery = supabase.schema("mart").from("suppliers").select("id, name").eq("id", supplierId).maybeSingle();
  const componentsQuery = fetchAll<BalanceComponentsRow>("מרכיבי היתרה", (from, to) =>
    supabase.schema("app").from("supplier_balance_components").select("*").eq("supplier_id", supplierId).order("year").range(from, to),
  );

  let rows: LedgerRow[];
  let total: number;
  let supplierResult: Awaited<typeof supplierQuery>;
  let components: BalanceComponentsRow[];

  if (options.view === "all") {
    const from = (options.page - 1) * LIST_PAGE;
    const [s, c, list] = await Promise.all([
      supplierQuery,
      componentsQuery,
      supabase
        .schema("app")
        .from("supplier_ledger")
        .select(LEDGER_COLUMNS, { count: "exact" })
        .eq("supplier_id", supplierId)
        .order("entry_date", { ascending: false })
        .order("source")
        .order("source_id", { ascending: false })
        .range(from, from + LIST_PAGE - 1),
    ]);
    fail("תנועות הכרטסת", list.error);
    [supplierResult, components] = [s, c];
    rows = (list.data ?? []) as LedgerRow[];
    total = list.count ?? rows.length;
  } else {
    // רק מה שמרכיב את היתרה: שיקים פתוחים ותנועות ידניות. שתי קריאות פשוטות במקביל.
    const [s, c, openChecks, manual] = await Promise.all([
      supplierQuery,
      componentsQuery,
      fetchAll<LedgerRow>("השיקים הפתוחים", (from, to) =>
        ledger().eq("source", "check").eq("is_settled", false).order("entry_date").order("source_id").range(from, to),
      ),
      fetchAll<LedgerRow>("התנועות הידניות", (from, to) =>
        ledger().eq("source", "manual").order("entry_date", { ascending: false }).order("source_id").range(from, to),
      ),
    ]);
    [supplierResult, components] = [s, c];
    rows = [...openChecks, ...manual];
    total = rows.length;
  }

  fail("פרטי הספק", supplierResult.error);
  const supplier = supplierResult.data as { id: number; name: string } | null;
  if (!supplier) return null;

  const balance = computeSupplierBalance(components.map(toComponents));
  return {
    supplier,
    balance,
    lines: explainBalance(balance),
    view: options.view,
    entries: rows.map(toLedgerEntry),
    page: options.page,
    pageCount: Math.max(1, Math.ceil(total / LIST_PAGE)),
    total,
  };
}

/** שם הספק בלבד, לכותרת של מסך. */
export async function getSupplierName(supplierId: number): Promise<{ id: number; name: string } | null> {
  await requireModule("finance");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.schema("mart").from("suppliers").select("id, name").eq("id", supplierId).maybeSingle();
  fail("פרטי הספק", error);
  return data as { id: number; name: string } | null;
}

/** רשימת ספקים לבחירה בטופס. */
export async function getSupplierOptions(): Promise<SupplierOption[]> {
  await requireModule("finance");
  const supabase = await createServerSupabase();
  const suppliers = await loadSuppliers(supabase);
  return suppliers
    .filter((s) => s.is_active && !s.is_placeholder)
    .map((s) => ({ id: s.id, name: s.name }))
    .sort((a, b) => a.name.localeCompare(b.name, "he"));
}

/** מסך השיקים: עתידיים לפי שבוע, או רשימת שיקים שנפרעו או בוטלו. */
export async function getChecksScreen(options: { view: ChecksView; page: number }): Promise<ChecksScreenData> {
  await requireModule("finance");
  const supabase = await createServerSupabase();
  const today = todayInIsrael(new Date());
  const size = options.view === "open" ? OPEN_PAGE : LIST_PAGE;
  const from = (options.page - 1) * size;

  let list = supabase.schema("app").from("checks_effective").select(CHECK_COLUMNS, { count: "exact" }).eq("direction", "outgoing");
  if (options.view === "open") list = list.eq("is_open", true).order("due_date").order("id");
  else if (options.view === "paid") list = list.eq("is_paid", true).order("due_date", { ascending: false }).order("id");
  else list = list.eq("status", "canceled").order("due_date", { ascending: false }).order("id");

  const [suppliers, result] = await Promise.all([loadSuppliers(supabase), list.range(from, from + size - 1)]);
  fail("השיקים", result.error);

  const names = nameMap(suppliers);
  const checks = ((result.data ?? []) as CheckRow[]).map((row) => toCheckView(row, names, today));
  const total = result.count ?? checks.length;
  return {
    today,
    view: options.view,
    weeks: options.view === "open" ? groupByWeek(checks, today) : [],
    checks: options.view === "open" ? [] : checks,
    total,
    // הסכום מוצג רק כשכל השיקים נמצאים בעמוד; אחרת הוא חלקי ולא מציגים אותו.
    totalAmount: total <= checks.length ? sumAmounts(checks.map((c) => c.amount)) : null,
    page: options.page,
    pageCount: Math.max(1, Math.ceil(total / size)),
    suppliers: suppliers
      .filter((s) => s.is_active && !s.is_placeholder)
      .map((s) => ({ id: s.id, name: s.name }))
      .sort((a, b) => a.name.localeCompare(b.name, "he")),
  };
}

/** תזרים השיקים לשלושים הימים הקרובים. */
export async function getCheckFlow(): Promise<CheckFlowData> {
  await requireModule("finance");
  const supabase = await createServerSupabase();
  const today = todayInIsrael(new Date());
  const horizon = addDays(today, MONTH_DAYS - 1);

  const [suppliers, rows] = await Promise.all([
    loadSuppliers(supabase),
    fetchAll<CheckRow>("השיקים הקרובים", (from, to) =>
      supabase.schema("app").from("checks_effective").select(CHECK_COLUMNS).eq("is_open", true).lte("due_date", horizon).order("due_date").order("id").range(from, to),
    ),
  ]);
  const names = nameMap(suppliers);
  const checks = rows.map((row) => toCheckView(row, names, today));
  const checksByDay: Record<IsoDate, typeof checks> = {};
  for (const check of checks) (checksByDay[check.dueDate] ??= []).push(check);
  return { today, flow: buildCheckFlow(checks, today), checksByDay };
}

/** מה שצריך כדי לתכנן ייבוא: כל השיקים היוצאים הקיימים, והספקים לקישור. */
export async function getCheckImportContext(): Promise<{ existing: ExistingCheck[]; suppliers: SupplierRef[] }> {
  await requireModule("finance");
  const supabase = await createServerSupabase();
  type Row = Pick<CheckRow, "id" | "source" | "status" | "direction" | "edited_manually" | "supplier_id" | "party_name" | "amount" | "due_date" | "check_number">;
  const [suppliers, rows] = await Promise.all([
    loadSuppliers(supabase),
    fetchAll<Row>("השיקים הקיימים", (from, to) =>
      supabase
        .schema("app")
        .from("checks")
        .select("id, source, status, direction, edited_manually, supplier_id, party_name, amount, due_date, check_number")
        .eq("direction", "outgoing")
        .order("id")
        .range(from, to),
    ),
  ]);
  return {
    suppliers: suppliers.map((s) => ({ id: s.id, name: s.name, comaxCode: s.comax_code })),
    existing: rows.map((r) => ({
      id: String(r.id),
      source: r.source,
      status: r.status,
      direction: r.direction,
      editedManually: r.edited_manually,
      supplierId: r.supplier_id,
      partyName: r.party_name,
      amount: toAmount(r.amount),
      dueDate: r.due_date,
      checkNumber: r.check_number,
    })),
  };
}

/**
 * הצד שלנו בהתאמת כרטסת: תנועות הספק בטווח התאריכים של הכרטסת שהוא שלח, והיתרה שלנו.
 * הרכש החודשי מקומקס לא נכלל: הוא סיכום חודשי ולא מסמך, והספק לא רושם שורה כזאת.
 */
export async function getOurSideForReconciliation(
  supplierId: number,
  range: { from: IsoDate; to: IsoDate },
): Promise<{ supplierName: string; rows: ReconRow[]; balance: number } | null> {
  await requireModule("finance");
  const supabase = await createServerSupabase();
  const [supplierResult, components, rows] = await Promise.all([
    supabase.schema("mart").from("suppliers").select("id, name").eq("id", supplierId).maybeSingle(),
    fetchAll<BalanceComponentsRow>("מרכיבי היתרה", (from, to) =>
      supabase.schema("app").from("supplier_balance_components").select("*").eq("supplier_id", supplierId).order("year").range(from, to),
    ),
    fetchAll<LedgerRow>("תנועות הכרטסת", (from, to) =>
      supabase
        .schema("app")
        .from("supplier_ledger")
        .select(LEDGER_COLUMNS)
        .eq("supplier_id", supplierId)
        .neq("source", "comax_purchases")
        .gte("entry_date", range.from)
        .lte("entry_date", range.to)
        .order("entry_date")
        .order("source")
        .order("source_id")
        .range(from, to),
    ),
  ]);
  fail("פרטי הספק", supplierResult.error);
  const supplier = supplierResult.data as { id: number; name: string } | null;
  if (!supplier) return null;
  return {
    supplierName: supplier.name,
    balance: computeSupplierBalance(components.map(toComponents)).balance,
    rows: rows.map((row) => {
      const entry = toLedgerEntry(row);
      return { id: entry.key, date: entry.date, ref: entry.ref, amount: sumAmounts([entry.debit, -entry.credit]), description: entry.title };
    }),
  };
}
