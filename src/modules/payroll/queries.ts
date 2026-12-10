/**
 * קריאות מהמסד של מודול השכר. שרת בלבד.
 *
 * כל פונקציה מיוצאת מתחילה בשומר, קוראת דרך הלקוח של המשתמש (כפוף ל-RLS),
 * ומעבירה את הנתונים ל-domain/payroll.ts. אין כאן חישוב שכר ואין ברירות מחדל:
 * קריאה שנכשלה זורקת שגיאה (מסך השגיאה), ולא ממשיכה עם נתונים חלקיים. זה ההבדל
 * מהמערכת הישנה, שחזרה בשקט לכללים שבקוד כשהקריאה נכשלה.
 *
 * מה כל תפקיד מקבל מה-RLS (supabase/migrations/20261209000017_grants_rls.sql):
 *   בעלים: הכול.
 *   מנהל:  תקופות שאינן טיוטה; שורת התעריפים של המנהלים; כללי הסוכנים וכללי המנהל
 *          של הסניף שלו; מדדי הסניף שלו; המדדים, התעריף, ההתאמות והתוצאות של עצמו
 *          בלבד; יעדים יומיים של הסניף. לא מדדי שכר, שעות או סכומים של אחרים.
 *   סוכן:  שורת התעריפים של הסוכנים; כללי הסוכנים; רק הנתונים של עצמו.
 * לכן השכר מחושב לעובדים אחרים רק במסכי הבעלים; מנהל וסוכן מקבלים חישוב של
 * עצמם בלבד, מאותה פונקציה.
 *
 * מכירות סלקום (כלל 14 של המנוע) נקראות מ-app.cellcom_monthly_by_agent, מסוכמות במסד.
 * ה-view רץ בהרשאות הקורא: בעלים רואה הכול, מנהל את הסניף שלו (הסכום שמצורף לו),
 * סוכן את המכירות של עצמו (הסכום שמצורף לו). לכן כל אחד מקבל לעצמו אותו מספר שהבעלים רואה.
 *
 * אף שאילתה כאן לא הורצה מול מסד (אין מסד בסביבת הבנייה).
 */
import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { requireModule, requireRole, type CurrentUser } from "@/lib/auth";
import { readAll } from "@/lib/supabase/read-all";
import { createServerSupabase } from "@/lib/supabase/server";
import { addCellcomToTurnover, cellcomAmountFor, cellcomTotals, type CellcomMonthlyRow, type CellcomTotals } from "./domain/cellcom-turnover";
import { fromFrozen } from "./domain/frozen";
import {
  computePayroll,
  summarize,
  type Adjustment,
  type BonusRule,
  type PayScope,
  type PeriodTerms,
  type ScopeRates,
} from "./domain/payroll";
import {
  toNumber,
  type AdjustmentRow,
  type AdjustmentView,
  type AgentSalesRow,
  type BonusCategoryRow,
  type BonusRuleRow,
  type CategoryView,
  type DailyTargetRow,
  type DailyTargetView,
  type EmployeeScreen,
  type ManagerScreen,
  type PayrollScreen,
  type PortalScreen,
  type RulesScreen,
  type TargetsScreen,
  type TeamSale,
  type UploadScreen,
  type EmployeeMetricRow,
  type EmployeePayRow,
  type EmployeeRow,
  type MetricDefRow,
  type PayrollRow,
  type PeriodRateRow,
  type PeriodRow,
  type PeriodView,
  type ResultRow,
  type RuleView,
  type StoreMetricRow,
  type StoreRow,
  type StoreView,
} from "./types";

const PERIOD_COLUMNS =
  "id, month, days_in_month, days_elapsed, data_from, data_to, ratio_yellow, ratio_red, status, closed_at, notes";

/** תקרת שורות לקריאה אחת. מעליה התוצאה נחשבת חלקית והקריאה נכשלת, כדי שלא יחושב שכר על נתונים חתוכים. */
const ROW_LIMIT = 1000;
/**
 * מדדי התקופה ותוצאות שמורות הם שורה לכל עובד ומדד (או עובד וגרסה): 18 מדדים × 56 עובדים
 * כבר עוברים 1,000 שורות. הם נקראים בדפים עד הסוף (readAll), ומעל התקרה הזו הקריאה נכשלת.
 */
const PERIOD_ROWS_MAX = 20_000;

type Read<T> = { data: T[] | null; error: { message: string } | null };

function rowsOf<T>(result: Read<T>, what: string): T[] {
  if (result.error) throw new Error(`קריאת ${what} נכשלה: ${result.error.message}`);
  const rows = result.data ?? [];
  if (rows.length >= ROW_LIMIT) throw new Error(`קריאת ${what} החזירה יותר מדי שורות; התוצאה עלולה להיות חלקית.`);
  return rows;
}

function toPeriodView(row: PeriodRow): PeriodView {
  return {
    id: row.id,
    month: row.month,
    daysInMonth: row.days_in_month,
    daysElapsed: row.days_elapsed,
    dataTo: row.data_to,
    status: row.status,
    closedAt: row.closed_at,
  };
}

function toTerms(row: PeriodRow): PeriodTerms {
  return {
    daysInMonth: row.days_in_month,
    daysElapsed: row.days_elapsed,
    ratioYellow: toNumber(row.ratio_yellow),
    ratioRed: toNumber(row.ratio_red),
  };
}

async function readPeriods(supabase: SupabaseClient): Promise<PeriodRow[]> {
  const result = await supabase
    .schema("app")
    .from("payroll_periods")
    .select(PERIOD_COLUMNS)
    .order("month", { ascending: false })
    .limit(36);
  return rowsOf(result as Read<PeriodRow>, "התקופות");
}

/** התקופה המבוקשת; בלי בקשה, הפעילה; בלי פעילה, האחרונה שאינה טיוטה. */
function pickPeriod(periods: PeriodRow[], periodId: number | null): PeriodRow | null {
  if (periodId !== null) return periods.find((p) => p.id === periodId) ?? null;
  return periods.find((p) => p.status === "active") ?? periods.find((p) => p.status === "closed") ?? periods[0] ?? null;
}

type PeriodData = {
  rates: Record<PayScope, ScopeRates | null>;
  rules: BonusRule[];
  ruleViews: RuleView[];
  categories: CategoryView[];
  metricDefs: MetricDefRow[];
  employees: EmployeeRow[];
  stores: StoreRow[];
  employeeMetrics: Map<number, Record<string, number>>;
  storeMetrics: Map<number, Record<string, number>>;
  /** מכירות הסלקום הפעילות של חודש התקופה, לסוכן ולסניף (כלל 14 של המנוע). ריק בתקופה סגורה. */
  cellcom: CellcomTotals;
  pay: Map<number, { hourlyRate: number | null; fixedBase: number | null }>;
  adjustments: Map<number, AdjustmentView[]>;
};

/** כל הקלט של תקופה אחת, בקריאות מקבילות. מה שה-RLS מסתיר פשוט לא חוזר. */
async function readPeriodData(supabase: SupabaseClient, period: Pick<PeriodRow, "id" | "month" | "status">): Promise<PeriodData> {
  const periodId = period.id;
  const app = supabase.schema("app");
  const mart = supabase.schema("mart");
  // מכירות סלקום: מסוכמות במסד (רק פעילות), שורה לכל סניף וסוכן בחודש. לא שורות מכירה בודדות.
  // ה-RLS של app.cellcom_sales חל גם כאן: סוכן מקבל רק את שלו, מנהל את הסניף שלו.
  // תקופה סגורה מוצגת מהשורות הקפואות ואינה מחושבת, ולכן אין מה לקרוא.
  const cellcomRead: PromiseLike<Read<CellcomMonthlyRow>> =
    period.status === "closed"
      ? Promise.resolve({ data: [], error: null })
      : (app
          .from("cellcom_monthly_by_agent")
          .select("store_id, employee_id, amount")
          .eq("month", period.month)
          .limit(ROW_LIMIT) as PromiseLike<Read<CellcomMonthlyRow>>);
  const [rates, rules, categories, defs, employees, stores, empMetrics, storeMetrics, pay, adjustments, cellcom] =
    await Promise.all([
      app.from("payroll_period_rates").select("period_id, pay_scope, hourly_rate, base_amount, cap_amount").eq("period_id", periodId),
      app
        .from("bonus_rules")
        .select("id, period_id, pay_scope, store_id, category_key, min_profit_pct, sort_order, bonus_rule_tiers(threshold, payout)")
        .eq("period_id", periodId)
        .order("sort_order"),
      app.from("bonus_categories").select("key, pay_scope, label, metric_key, payout, is_hidden, sort_order").order("sort_order"),
      app.from("payroll_metric_defs").select("key, label, unit, applies_to, sort_order").order("sort_order"),
      mart.from("employees").select("id, full_name, job_role, store_id, is_active, comax_agent_code").order("full_name"),
      mart.from("stores").select("id, comax_code, name, short_name, is_sales_point, is_active").order("display_order"),
      readAll<EmployeeMetricRow>(
        "מדדי העובדים",
        (from, to) =>
          app
            .from("employee_period_metrics")
            .select("employee_id, metric_key, value", { count: "exact" })
            .eq("period_id", periodId)
            .order("employee_id")
            .order("metric_key")
            .range(from, to),
        { maxRows: PERIOD_ROWS_MAX },
      ),
      readAll<StoreMetricRow>(
        "מדדי הסניפים",
        (from, to) =>
          app
            .from("store_period_metrics")
            .select("store_id, metric_key, value", { count: "exact" })
            .eq("period_id", periodId)
            .order("store_id")
            .order("metric_key")
            .range(from, to),
        { maxRows: PERIOD_ROWS_MAX },
      ),
      app.from("employee_pay").select("employee_id, hourly_rate, fixed_base"),
      app
        .from("payroll_adjustments")
        .select("id, period_id, employee_id, kind, amount, note, created_at")
        .eq("period_id", periodId)
        .order("created_at"),
      cellcomRead,
    ]);

  const metricDefs = rowsOf(defs as Read<MetricDefRow>, "מרשם המדדים");
  const unitOf = new Map(metricDefs.map((d) => [d.key, d.unit]));
  const metricLabelOf = new Map(metricDefs.map((d) => [d.key, d.label]));
  const categoryRows = rowsOf(categories as Read<BonusCategoryRow>, "קטגוריות הבונוס");
  const categoryOf = new Map(categoryRows.map((c) => [`${c.pay_scope}:${c.key}`, c]));

  const ruleViews: RuleView[] = rowsOf(rules as Read<BonusRuleRow>, "כללי הבונוס").map((row) => {
    const category = categoryOf.get(`${row.pay_scope}:${row.category_key}`);
    if (!category) throw new Error(`לכלל בונוס ${row.id} אין קטגוריה מוגדרת (${row.category_key}).`);
    return {
      id: row.id,
      payScope: row.pay_scope,
      storeId: row.store_id,
      categoryKey: row.category_key,
      label: category.label,
      unit: unitOf.get(category.metric_key) ?? "nis",
      payout: category.payout,
      minProfitPct: toNumber(row.min_profit_pct) ?? 0,
      tiers: (row.bonus_rule_tiers ?? [])
        .map((t) => ({ threshold: toNumber(t.threshold) ?? 0, payout: toNumber(t.payout) ?? 0 }))
        .sort((a, b) => a.threshold - b.threshold),
    };
  });
  const sortOf = new Map(rowsOf(rules as Read<BonusRuleRow>, "כללי הבונוס").map((r) => [r.id, r.sort_order]));
  const domainRules: BonusRule[] = ruleViews.map((view) => ({
    payScope: view.payScope,
    storeId: view.storeId,
    categoryKey: view.categoryKey,
    label: view.label,
    metricKey: categoryOf.get(`${view.payScope}:${view.categoryKey}`)?.metric_key ?? view.categoryKey,
    unit: view.unit,
    payout: view.payout,
    minProfitPct: view.minProfitPct,
    sortOrder: sortOf.get(view.id) ?? 100,
    tiers: view.tiers,
  }));

  const rateMap: Record<PayScope, ScopeRates | null> = { agent: null, manager: null };
  for (const row of rowsOf(rates as Read<PeriodRateRow>, "התעריפים")) {
    rateMap[row.pay_scope] = {
      hourlyRate: toNumber(row.hourly_rate),
      baseAmount: toNumber(row.base_amount),
      capAmount: toNumber(row.cap_amount),
    };
  }

  const employeeMetrics = new Map<number, Record<string, number>>();
  for (const row of empMetrics) {
    const value = toNumber(row.value);
    if (value === null) continue;
    const bucket = employeeMetrics.get(row.employee_id) ?? {};
    bucket[row.metric_key] = value;
    employeeMetrics.set(row.employee_id, bucket);
  }
  const storeMetricMap = new Map<number, Record<string, number>>();
  for (const row of storeMetrics) {
    const value = toNumber(row.value);
    if (value === null) continue;
    const bucket = storeMetricMap.get(row.store_id) ?? {};
    bucket[row.metric_key] = value;
    storeMetricMap.set(row.store_id, bucket);
  }

  const payMap = new Map<number, { hourlyRate: number | null; fixedBase: number | null }>();
  for (const row of rowsOf(pay as Read<EmployeePayRow>, "התעריפים האישיים")) {
    payMap.set(row.employee_id, { hourlyRate: toNumber(row.hourly_rate), fixedBase: toNumber(row.fixed_base) });
  }

  const adjustmentMap = new Map<number, AdjustmentView[]>();
  for (const row of rowsOf(adjustments as Read<AdjustmentRow>, "ההתאמות")) {
    const list = adjustmentMap.get(row.employee_id) ?? [];
    list.push({ id: row.id, kind: row.kind, amount: toNumber(row.amount) ?? 0, note: row.note, createdAt: row.created_at });
    adjustmentMap.set(row.employee_id, list);
  }

  return {
    rates: rateMap,
    rules: domainRules,
    ruleViews,
    categories: categoryRows.map((c) => ({
      key: c.key,
      payScope: c.pay_scope,
      label: c.label,
      metricKey: c.metric_key,
      metricLabel: metricLabelOf.get(c.metric_key) ?? c.metric_key,
      unit: unitOf.get(c.metric_key) ?? "nis",
      payout: c.payout,
    })),
    metricDefs,
    employees: rowsOf(employees as Read<EmployeeRow>, "העובדים"),
    stores: rowsOf(stores as Read<StoreRow>, "הסניפים"),
    employeeMetrics,
    storeMetrics: storeMetricMap,
    cellcom: cellcomTotals(rowsOf(cellcom, "מכירות הסלקום")),
    pay: payMap,
    adjustments: adjustmentMap,
  };
}

/** כלל 13 של המנוע: מנהל לפי תפקיד העבודה; בעלים אינו בשכר; כל השאר סוכן שעתי. */
function onPayroll(employee: EmployeeRow): boolean {
  return employee.is_active && employee.job_role !== "owner";
}
function scopeOf(employee: EmployeeRow): PayScope {
  return employee.job_role === "manager" ? "manager" : "agent";
}

function computeRow(employee: EmployeeRow, period: PeriodRow, data: PeriodData): PayrollRow {
  const payScope = scopeOf(employee);
  const store = employee.store_id === null ? null : (data.stores.find((s) => s.id === employee.store_id) ?? null);
  const uploaded =
    payScope === "manager"
      ? employee.store_id === null
        ? {}
        : (data.storeMetrics.get(employee.store_id) ?? {})
      : (data.employeeMetrics.get(employee.id) ?? {});
  // כלל 14: סלקום מצורף למחזור כאן, במקום היחיד שבו נבחרים המדדים של עובד.
  const { metrics, cellcom } = addCellcomToTurnover(
    payScope,
    uploaded,
    cellcomAmountFor(data.cellcom, payScope, employee.id, employee.store_id),
  );
  const adjustments: Adjustment[] = (data.adjustments.get(employee.id) ?? []).map((a) => ({
    kind: a.kind,
    amount: a.amount,
    note: a.note,
  }));
  return {
    employeeId: employee.id,
    code: employee.comax_agent_code,
    name: employee.full_name,
    storeId: employee.store_id,
    storeName: store?.name ?? null,
    payScope,
    outcome: computePayroll({
      payScope,
      storeId: employee.store_id,
      period: toTerms(period),
      rates: data.rates[payScope],
      rules: data.rules,
      metrics,
      personal: data.pay.get(employee.id) ?? { hourlyRate: null, fixedBase: null },
      adjustments,
      cellcom,
    }),
  };
}

/** תקופה שנסגרה: הגרסה האחרונה של כל עובד, כמו שנשמרה. בלי חישוב. */
async function readFrozenRows(supabase: SupabaseClient, period: PeriodRow, data: PeriodData): Promise<PayrollRow[]> {
  // כל פתיחה מחדש מוסיפה גרסה לכל עובד. הגרסה האחרונה קודם, ועד הסוף.
  const results = await readAll<ResultRow>(
    "התוצאות השמורות",
    (from, to) =>
      supabase
        .schema("app")
        .from("payroll_results")
        .select(
          "period_id, employee_id, version, pay_scope, base_amount, bonus_amount, direct_bonus, additions_amount, fines_amount, gross_amount, was_capped, breakdown, computed_at",
          { count: "exact" },
        )
        .eq("period_id", period.id)
        .order("version", { ascending: false })
        .order("employee_id")
        .range(from, to),
    { maxRows: PERIOD_ROWS_MAX },
  );
  const latest = new Map<number, ResultRow>();
  for (const row of results) {
    if (!latest.has(row.employee_id)) latest.set(row.employee_id, row);
  }
  const employeeOf = new Map(data.employees.map((e) => [e.id, e]));
  return [...latest.values()]
    .map((row): PayrollRow => {
      const employee = employeeOf.get(row.employee_id);
      const store = employee?.store_id == null ? null : (data.stores.find((s) => s.id === employee.store_id) ?? null);
      return {
        employeeId: row.employee_id,
        code: employee?.comax_agent_code ?? null,
        name: employee?.full_name ?? `עובד ${row.employee_id}`,
        storeId: employee?.store_id ?? null,
        storeName: store?.name ?? null,
        payScope: row.pay_scope,
        outcome: fromFrozen({ gross_amount: toNumber(row.gross_amount), breakdown: row.breakdown }),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "he"));
}

async function rowsForPeriod(supabase: SupabaseClient, period: PeriodRow, data: PeriodData): Promise<PayrollRow[]> {
  if (period.status === "closed") return readFrozenRows(supabase, period, data);
  return data.employees.filter(onPayroll).map((employee) => computeRow(employee, period, data));
}

/** מסך הבעלים: כל העובדים בתקופה, עם הסך לכל אחד. */
export async function getPayrollScreen(periodId: number | null): Promise<PayrollScreen> {
  await requireRole("owner");
  const supabase = await createServerSupabase();
  const periods = await readPeriods(supabase);
  const period = pickPeriod(periods, periodId);
  const views = periods.map(toPeriodView);
  if (!period) return { periods: views, period: null, rows: [], summary: summarize([]), problem: "no_period" };

  const data = await readPeriodData(supabase, period);
  if (period.status !== "closed" && data.rules.length === 0) {
    return { periods: views, period: toPeriodView(period), rows: [], summary: summarize([]), problem: "no_rules" };
  }
  const rows = await rowsForPeriod(supabase, period, data);
  return {
    periods: views,
    period: toPeriodView(period),
    rows,
    summary: summarize(rows.map((r) => r.outcome)),
    problem: null,
  };
}

/** פירוט של עובד אחד, לבעלים. */
export async function getEmployeePayroll(employeeId: number, periodId: number | null): Promise<EmployeeScreen> {
  await requireRole("owner");
  const supabase = await createServerSupabase();
  const period = pickPeriod(await readPeriods(supabase), periodId);
  if (!period) return null;
  const data = await readPeriodData(supabase, period);
  const rows = await rowsForPeriod(supabase, period, data);
  const row = rows.find((r) => r.employeeId === employeeId);
  if (!row) return null;
  return { period: toPeriodView(period), row, adjustments: data.adjustments.get(employeeId) ?? [] };
}

/** הנתונים לקובץ של רואה החשבון: אותן שורות בדיוק שמסך הבעלים מציג. */
export async function getExportRows(periodId: number | null): Promise<{ period: PeriodView; rows: PayrollRow[] } | null> {
  await requireRole("owner");
  const supabase = await createServerSupabase();
  const period = pickPeriod(await readPeriods(supabase), periodId);
  if (!period) return null;
  const data = await readPeriodData(supabase, period);
  if (period.status !== "closed" && data.rules.length === 0) return null;
  return { period: toPeriodView(period), rows: await rowsForPeriod(supabase, period, data) };
}

function salesStores(stores: StoreRow[]): StoreView[] {
  return stores.filter((s) => s.is_active && s.is_sales_point).map((s) => ({ id: s.id, name: s.name, code: s.comax_code }));
}

/** כללי הבונוס והתעריפים של תקופה, לעריכה. בעלים בלבד. */
export async function getRulesScreen(periodId: number | null): Promise<RulesScreen> {
  await requireRole("owner");
  const supabase = await createServerSupabase();
  const periods = await readPeriods(supabase);
  // למסך הכללים ברירת המחדל היא הטיוטה האחרונה אם יש, כי שם עורכים.
  const period =
    periodId !== null
      ? pickPeriod(periods, periodId)
      : (periods.find((p) => p.status === "draft") ?? pickPeriod(periods, null));
  const views = periods.map(toPeriodView);
  if (!period) {
    return { periods: views, period: null, rates: { agent: null, manager: null }, rules: [], categories: [], metrics: [], stores: [] };
  }
  const data = await readPeriodData(supabase, period);
  return {
    periods: views,
    period: toPeriodView(period),
    rates: data.rates,
    rules: data.ruleViews,
    categories: data.categories,
    metrics: data.metricDefs.map((d) => ({ key: d.key, label: d.label, unit: d.unit, appliesTo: d.applies_to })),
    stores: salesStores(data.stores),
  };
}

/** היום לפי שעון ישראל, בצורת YYYY-MM-DD. */
function todayInIsrael(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(new Date());
}

function shiftDate(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const TARGETS_PAGE_SIZE = 40;

/** יעדים יומיים: מהשבוע האחרון והלאה, מהחדש לישן, בדפים. בעלים ומנהל. */
export async function getTargetsScreen(page: number): Promise<TargetsScreen> {
  const user = await requireModule("payroll");
  const supabase = await createServerSupabase();
  const today = todayInIsrael();
  const from = page * TARGETS_PAGE_SIZE;
  const [targets, defs, employees, stores] = await Promise.all([
    supabase
      .schema("app")
      .from("daily_targets")
      .select("id, store_id, target_date, employee_id, metric_key, target_value, note")
      .gte("target_date", shiftDate(today, -7))
      .order("target_date", { ascending: false })
      .order("id", { ascending: false })
      .range(from, from + TARGETS_PAGE_SIZE),
    supabase.schema("app").from("payroll_metric_defs").select("key, label, unit, applies_to, sort_order").order("sort_order"),
    supabase.schema("mart").from("employees").select("id, full_name, job_role, store_id, is_active, comax_agent_code").order("full_name"),
    supabase.schema("mart").from("stores").select("id, comax_code, name, short_name, is_sales_point, is_active").order("display_order"),
  ]);
  if (targets.error) throw new Error(`קריאת היעדים היומיים נכשלה: ${targets.error.message}`);
  const defRows = rowsOf(defs as Read<MetricDefRow>, "מרשם המדדים");
  const employeeRows = rowsOf(employees as Read<EmployeeRow>, "העובדים").filter((e) => e.is_active);
  const storeViews = salesStores(rowsOf(stores as Read<StoreRow>, "הסניפים")).filter(
    (s) => user.role === "owner" || s.id === user.branchId,
  );
  const defOf = new Map(defRows.map((d) => [d.key, d]));
  const nameOf = new Map(employeeRows.map((e) => [e.id, e.full_name]));
  const targetRows = (targets.data ?? []) as DailyTargetRow[];
  return {
    today,
    stores: storeViews,
    employees: employeeRows
      .filter((e) => e.job_role !== "owner")
      .map((e) => ({ id: e.id, name: e.full_name, storeId: e.store_id })),
    metrics: defRows
      .filter((d) => d.unit === "nis" || d.unit === "units")
      .filter((d) => d.key !== "b_direct" && d.key !== "profit")
      .map((d) => ({ key: d.key, label: d.label, unit: d.unit })),
    targets: targetRows.slice(0, TARGETS_PAGE_SIZE).map((row) => ({
      id: row.id,
      storeId: row.store_id,
      date: row.target_date,
      employeeId: row.employee_id,
      employeeName: row.employee_id === null ? null : (nameOf.get(row.employee_id) ?? null),
      metricKey: row.metric_key,
      metricLabel: defOf.get(row.metric_key)?.label ?? row.metric_key,
      unit: defOf.get(row.metric_key)?.unit ?? "nis",
      value: toNumber(row.target_value) ?? 0,
      note: row.note,
    })),
    page,
    hasMore: targetRows.length > TARGETS_PAGE_SIZE,
    canEditAllStores: user.role === "owner",
  };
}

/**
 * מסך המנהל: היעדים והביצועים של הסניף שלו, והשכר של עצמו בלבד.
 * ה-RLS לא מחזיר לו מדדי שכר של אחרים, ולכן לא מחושב כאן שכר של אף אחד אחר.
 */
export async function getManagerScreen(): Promise<ManagerScreen> {
  const user = await requireRole("manager");
  const supabase = await createServerSupabase();
  const period = pickPeriod(await readPeriods(supabase), null);
  if (!period) return { period: null, storeName: null, own: null, team: [] };

  const [data, sales] = await Promise.all([
    readPeriodData(supabase, period),
    supabase
      .schema("mart")
      .from("agent_sales_monthly")
      .select("month, employee_id, store_id, revenue, docs")
      .eq("month", period.month)
      .eq("store_id", user.branchId ?? -1),
  ]);
  const salesRows = rowsOf(sales as Read<AgentSalesRow>, "מכירות הסוכנים");
  const saleOf = new Map(salesRows.map((s) => [s.employee_id, s]));
  const store = data.stores.find((s) => s.id === user.branchId) ?? null;
  const team: TeamSale[] = data.employees
    .filter((e) => e.is_active && e.store_id === user.branchId && e.job_role !== "manager" && e.job_role !== "owner")
    .map((e) => {
      const sale = saleOf.get(e.id);
      return { employeeId: e.id, name: e.full_name, revenue: sale ? toNumber(sale.revenue) : null, docs: sale?.docs ?? null };
    })
    .sort((a, b) => (b.revenue ?? -1) - (a.revenue ?? -1));

  return { period: toPeriodView(period), storeName: store?.name ?? null, own: await ownRow(supabase, user, period, data), team };
}

/** השורה של המשתמש עצמו: קפואה אם התקופה נסגרה, אחרת מחושבת. */
async function ownRow(
  supabase: SupabaseClient,
  user: CurrentUser,
  period: PeriodRow,
  data: PeriodData,
): Promise<PayrollRow | null> {
  if (user.employeeId === null) return null;
  if (period.status === "closed") {
    const frozen = await readFrozenRows(supabase, period, data);
    return frozen.find((r) => r.employeeId === user.employeeId) ?? null;
  }
  const employee = data.employees.find((e) => e.id === user.employeeId);
  return employee ? computeRow(employee, period, data) : null;
}

/** הפורטל: העובד רואה רק את עצמו. אותו חישוב, אותה פונקציה. */
export async function getPortalScreen(): Promise<PortalScreen> {
  const user = await requireModule("portal");
  const supabase = await createServerSupabase();
  const period = pickPeriod(await readPeriods(supabase), null);
  if (!period) return { period: null, own: null, todayTargets: [] };

  const [data, targets] = await Promise.all([
    readPeriodData(supabase, period),
    supabase
      .schema("app")
      .from("daily_targets")
      .select("id, store_id, target_date, employee_id, metric_key, target_value, note")
      .eq("target_date", todayInIsrael())
      .limit(20),
  ]);
  const defOf = new Map(data.metricDefs.map((d) => [d.key, d]));
  const todayTargets = rowsOf(targets as Read<DailyTargetRow>, "היעדים של היום").map(
    (row): DailyTargetView => ({
      id: row.id,
      storeId: row.store_id,
      date: row.target_date,
      employeeId: row.employee_id,
      employeeName: null,
      metricKey: row.metric_key,
      metricLabel: defOf.get(row.metric_key)?.label ?? row.metric_key,
      unit: defOf.get(row.metric_key)?.unit ?? "nis",
      value: toNumber(row.target_value) ?? 0,
      note: row.note,
    }),
  );
  return { period: toPeriodView(period), own: await ownRow(supabase, user, period, data), todayTargets };
}

/** מסך העלאת המדדים: התקופה הפעילה, והרשימות שמולן מתאימים את הקובץ. בעלים בלבד. */
export async function getUploadScreen(): Promise<UploadScreen> {
  await requireRole("owner");
  const supabase = await createServerSupabase();
  const periods = await readPeriods(supabase);
  const period = periods.find((p) => p.status === "active") ?? null;
  const [defs, employees, stores] = await Promise.all([
    supabase.schema("app").from("payroll_metric_defs").select("key, label, unit, applies_to, sort_order").order("sort_order"),
    supabase.schema("mart").from("employees").select("id, full_name, job_role, store_id, is_active, comax_agent_code").order("full_name"),
    supabase.schema("mart").from("stores").select("id, comax_code, name, short_name, is_sales_point, is_active").order("display_order"),
  ]);
  return {
    period: period ? toPeriodView(period) : null,
    metricDefs: rowsOf(defs as Read<MetricDefRow>, "מרשם המדדים").map((d) => ({ key: d.key, label: d.label, appliesTo: d.applies_to })),
    employees: rowsOf(employees as Read<EmployeeRow>, "העובדים")
      .filter((e) => e.is_active)
      .map((e) => ({ id: e.id, name: e.full_name, code: e.comax_agent_code })),
    stores: salesStores(rowsOf(stores as Read<StoreRow>, "הסניפים")),
  };
}
