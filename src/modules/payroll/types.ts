/**
 * טיפוסי השורות של מודול השכר, כתובים ידנית מול
 * supabase/migrations/20261209000009_app_payroll.sql ו-0015_views.sql.
 * סכומים מגיעים מ-PostgREST כמספר או כמחרוזת; ההמרה במקום אחד: toNumber.
 */
import type { MetricDef } from "./domain/metrics-upload";
import type { AdjustmentKind, MetricUnit, PayoutKind, PayrollOutcome, PayScope, summarize } from "./domain/payroll";

export type PayrollSummary = ReturnType<typeof summarize>;

export type Numeric = number | string;

export function toNumber(value: Numeric | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export type PeriodStatus = "draft" | "active" | "closed";

/** app.payroll_periods */
export type PeriodRow = {
  id: number;
  month: string;
  days_in_month: number;
  days_elapsed: number;
  data_from: string | null;
  data_to: string | null;
  ratio_yellow: Numeric | null;
  ratio_red: Numeric | null;
  status: PeriodStatus;
  closed_at: string | null;
  notes: string | null;
};

/** app.payroll_period_rates */
export type PeriodRateRow = {
  period_id: number;
  pay_scope: PayScope;
  hourly_rate: Numeric | null;
  base_amount: Numeric | null;
  cap_amount: Numeric | null;
};

/** app.payroll_metric_defs */
export type MetricDefRow = {
  key: string;
  label: string;
  unit: MetricUnit;
  applies_to: "employee" | "store" | "both";
  sort_order: number;
};

/** app.bonus_categories */
export type BonusCategoryRow = {
  key: string;
  pay_scope: PayScope;
  label: string;
  metric_key: string;
  payout: PayoutKind;
  is_hidden: boolean;
  sort_order: number;
};

/** app.bonus_rules עם app.bonus_rule_tiers מוטמעות */
export type BonusRuleRow = {
  id: number;
  period_id: number;
  pay_scope: PayScope;
  store_id: number | null;
  category_key: string;
  min_profit_pct: Numeric;
  sort_order: number;
  bonus_rule_tiers: Array<{ threshold: Numeric; payout: Numeric }>;
};

/** app.employee_period_metrics / app.store_period_metrics */
export type EmployeeMetricRow = { employee_id: number; metric_key: string; value: Numeric };
export type StoreMetricRow = { store_id: number; metric_key: string; value: Numeric };

/** app.employee_pay */
export type EmployeePayRow = { employee_id: number; hourly_rate: Numeric | null; fixed_base: Numeric | null };

/** app.payroll_adjustments */
export type AdjustmentRow = {
  id: number;
  period_id: number;
  employee_id: number;
  kind: AdjustmentKind;
  amount: Numeric;
  note: string | null;
  created_at: string;
};

/** app.payroll_results */
export type ResultRow = {
  period_id: number;
  employee_id: number;
  version: number;
  pay_scope: PayScope;
  base_amount: Numeric;
  bonus_amount: Numeric;
  direct_bonus: Numeric;
  additions_amount: Numeric;
  fines_amount: Numeric;
  gross_amount: Numeric;
  was_capped: boolean;
  breakdown: unknown;
  computed_at: string;
};

/** app.daily_targets */
export type DailyTargetRow = {
  id: number;
  store_id: number;
  target_date: string;
  employee_id: number | null;
  metric_key: string;
  target_value: Numeric;
  note: string | null;
};

/** mart.employees (view) */
export type EmployeeRow = {
  id: number;
  full_name: string;
  job_role: string;
  store_id: number | null;
  is_active: boolean;
  comax_agent_code: string | null;
};

/** mart.stores (view) */
export type StoreRow = { id: number; comax_code: string | null; name: string; short_name: string | null; is_sales_point: boolean; is_active: boolean };

/** mart.agent_sales_monthly */
export type AgentSalesRow = { month: string; employee_id: number; store_id: number; revenue: Numeric; docs: number };

// ───────────── מה שהמסכים מקבלים ─────────────

export type PeriodView = {
  id: number;
  month: string;
  daysInMonth: number;
  daysElapsed: number;
  dataTo: string | null;
  status: PeriodStatus;
  closedAt: string | null;
};

/** שורה אחת במסך השכר: עובד והתוצאה שלו (מחושבת, או קפואה מתקופה שנסגרה). */
export type PayrollRow = {
  employeeId: number;
  code: string | null;
  name: string;
  storeId: number | null;
  storeName: string | null;
  payScope: PayScope;
  outcome: PayrollOutcome;
};

export type AdjustmentView = { id: number; kind: AdjustmentKind; amount: number; note: string | null; createdAt: string };

export type RuleView = {
  id: number;
  payScope: PayScope;
  storeId: number | null;
  categoryKey: string;
  label: string;
  unit: MetricUnit;
  payout: PayoutKind;
  minProfitPct: number;
  tiers: Array<{ threshold: number; payout: number }>;
};

export type CategoryView = {
  key: string;
  payScope: PayScope;
  label: string;
  /** המדד שמזין את הקטגוריה, והשם שלו ממרשם המדדים. */
  metricKey: string;
  metricLabel: string;
  unit: MetricUnit;
  payout: PayoutKind;
};

/** מדד שאפשר לבנות עליו קטגוריה, מתוך app.payroll_metric_defs. */
export type MetricOption = { key: string; label: string; unit: MetricUnit; appliesTo: "employee" | "store" | "both" };

export type RatesView = Record<PayScope, { hourlyRate: number | null; baseAmount: number | null; capAmount: number | null } | null>;

export type StoreView = { id: number; name: string; code: string | null };

export type DailyTargetView = {
  id: number;
  storeId: number;
  date: string;
  employeeId: number | null;
  employeeName: string | null;
  metricKey: string;
  metricLabel: string;
  unit: MetricUnit;
  value: number;
  note: string | null;
};

export type ActionResult = { ok: true } | { ok: false; message: string };

// ───────────── מה שכל מסך מקבל מ-queries.ts ─────────────

export type PeriodProblem = "no_period" | "no_rules";

export type PayrollScreen = {
  periods: PeriodView[];
  period: PeriodView | null;
  rows: PayrollRow[];
  summary: PayrollSummary;
  /** מה חוסם חישוב לכל התקופה, אם משהו. */
  problem: PeriodProblem | null;
};

export type EmployeeScreen = {
  period: PeriodView;
  row: PayrollRow;
  adjustments: AdjustmentView[];
} | null;

export type RulesScreen = {
  periods: PeriodView[];
  period: PeriodView | null;
  rates: RatesView;
  rules: RuleView[];
  categories: CategoryView[];
  /** מרשם המדדים, לבחירת המדד של קטגוריה חדשה. */
  metrics: MetricOption[];
  stores: StoreView[];
};

export type TargetsScreen = {
  today: string;
  /** הסניפים שהמשתמש רשאי לקבוע להם יעד. למנהל: הסניף שלו בלבד. */
  stores: StoreView[];
  employees: Array<{ id: number; name: string; storeId: number | null }>;
  metrics: Array<{ key: string; label: string; unit: MetricUnit }>;
  targets: DailyTargetView[];
  page: number;
  hasMore: boolean;
  canEditAllStores: boolean;
};

export type TeamSale = { employeeId: number; name: string; revenue: number | null; docs: number | null };

export type ManagerScreen = {
  period: PeriodView | null;
  storeName: string | null;
  /** החישוב של המנהל עצמו. null כשהמשתמש לא מקושר לרשומת עובד. */
  own: PayrollRow | null;
  /** מכירות הסוכנים בסניף החודש. מחזור בלבד: בלי שעות, בונוסים או שכר. */
  team: TeamSale[];
};

export type PortalScreen = {
  period: PeriodView | null;
  own: PayrollRow | null;
  /** היעדים היומיים של היום: של הסניף ושל העובד עצמו. */
  todayTargets: DailyTargetView[];
};

export type UploadScreen = {
  period: PeriodView | null;
  metricDefs: MetricDef[];
  employees: Array<{ id: number; name: string; code: string | null }>;
  stores: Array<{ id: number; name: string; code: string | null }>;
};
