/**
 * קריאות מהמסד של מודול כספים. שרת בלבד.
 *
 * כל פונקציה מתחילה בשומר וקוראת דרך הלקוח של המשתמש (כפוף ל-RLS).
 * אין כאן חישוב עסקי: הקיבוץ לשבועות והתזרים נמצאים ב-domain.
 * אף שאילתה כאן לא הורצה מול מסד; שמות העמודות הוצמדו לקובצי ההגירה.
 */
import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { requireModule } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { buildCheckFlow, groupByWeek, MONTH_DAYS } from "./domain/check-flow";
import type { ExistingCheck } from "./domain/check-import-plan";
import { addDays, todayInIsrael, type IsoDate } from "./domain/dates";
import { sumAmounts, toAmount } from "./domain/money";
import type { SupplierRef } from "./domain/supplier-match";
import { toCheckView } from "./mappers";
import { CHECK_COLUMNS, type CheckFlowData, type CheckRow, type ChecksScreenData, type ChecksView, type SupplierRow } from "./types";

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
