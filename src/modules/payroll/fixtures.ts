/**
 * נתוני דוגמה לתצוגה המקדימה (‎/dev/preview/payroll). הכול מומצא: אין כאן שם של
 * עובד, סניף או סכום מהמערכת האמיתית. הסכומים שבמסכים אינם כתובים כאן: הם
 * מחושבים מהקלט הזה באותה פונקציה שהמסכים האמיתיים קוראים לה (computePayroll).
 *
 * כולל בכוונה את המקרים הקשים: שם ארוך, עובד בלי נתונים, מנהל שלסניף שלו אין
 * כללים (לא מחושב), עובד שהגיע לתקרה, קנס שגדול מהשכר (סכום שלילי), ותקופה ריקה.
 */
import { toResultColumns, fromFrozen } from "./domain/frozen";
import type { MetricDef } from "./domain/metrics-upload";
import { computePayroll, summarize, type Adjustment, type BonusRule, type PayScope, type PeriodTerms, type ScopeRates } from "./domain/payroll";
import type { ManagerScreen, PayrollScreen, RulesScreen, TargetsScreen, UploadScreen } from "./types";
import type { AdjustmentView, CategoryView, DailyTargetView, MetricOption, PayrollRow, PeriodView, RuleView, StoreView } from "./types";

export const FIXTURE_PERIOD: PeriodView = {
  id: 12,
  month: "2026-12-01",
  daysInMonth: 31,
  daysElapsed: 12,
  dataTo: "2026-12-12",
  status: "active",
  closedAt: null,
};
const CLOSED_PERIOD: PeriodView = {
  id: 11,
  month: "2026-11-01",
  daysInMonth: 30,
  daysElapsed: 30,
  dataTo: "2026-11-30",
  status: "closed",
  closedAt: "2026-12-02T08:30:00Z",
};
const DRAFT_PERIOD: PeriodView = { id: 13, month: "2027-01-01", daysInMonth: 31, daysElapsed: 0, dataTo: null, status: "draft", closedAt: null };
export const FIXTURE_PERIODS = [DRAFT_PERIOD, FIXTURE_PERIOD, CLOSED_PERIOD];

export const FIXTURE_STORES: StoreView[] = [
  { id: 1, name: "סניף א", code: "10" },
  { id: 2, name: "סניף ב", code: "20" },
  { id: 3, name: "סניף ג", code: "30" },
];

export const FIXTURE_METRICS: MetricOption[] = [
  { key: "mazor", label: "מחזור", unit: "nis", appliesTo: "both" },
  { key: "mazor_brzl", label: "מחזור מכשירים", unit: "nis", appliesTo: "store" },
  { key: "aviz", label: "אביזרים", unit: "nis", appliesTo: "both" },
  { key: "a99", label: "אחריות 99", unit: "units", appliesTo: "employee" },
  { key: "achrayut", label: "אחריות", unit: "units", appliesTo: "both" },
  { key: "mgn_msck", label: "מגני מסך", unit: "units", appliesTo: "both" },
  { key: "ozen_bait", label: "אוזניות הבית", unit: "units", appliesTo: "both" },
];

const category = (key: string, payScope: PayScope, payout: CategoryView["payout"], label?: string): CategoryView => {
  const metric = FIXTURE_METRICS.find((m) => m.key === key);
  return { key, payScope, label: label ?? metric?.label ?? key, metricKey: key, metricLabel: metric?.label ?? key, unit: metric?.unit ?? "nis", payout };
};

export const FIXTURE_CATEGORIES: CategoryView[] = [
  category("mazor", "agent", "fixed"),
  category("aviz", "agent", "percent"),
  category("mgn_msck", "agent", "fixed"),
  category("achrayut", "agent", "fixed"),
  // עוד לא הוגדר לה כלל, ושם ארוך.
  category("ozen_bait", "agent", "fixed", "אוזניות הבית, כולל מבצעי סוף שנה"),
  category("mazor_brzl", "manager", "fixed"),
  category("aviz", "manager", "fixed"),
  category("mgn_msck", "manager", "fixed"),
];

type RuleSeed = Omit<RuleView, "id" | "label" | "unit" | "payout">;
const RULE_SEEDS: RuleSeed[] = [
  { payScope: "agent", storeId: null, categoryKey: "mazor", minProfitPct: 0, tiers: [{ threshold: 100_000, payout: 600 }, { threshold: 180_000, payout: 1400 }, { threshold: 260_000, payout: 2500 }] },
  { payScope: "agent", storeId: null, categoryKey: "aviz", minProfitPct: 0, tiers: [{ threshold: 8000, payout: 0.03 }, { threshold: 16_000, payout: 0.05 }] },
  { payScope: "agent", storeId: null, categoryKey: "mgn_msck", minProfitPct: 0, tiers: [{ threshold: 25, payout: 250 }, { threshold: 50, payout: 600 }] },
  { payScope: "agent", storeId: null, categoryKey: "achrayut", minProfitPct: 0, tiers: [{ threshold: 5, payout: 200 }, { threshold: 12, payout: 550 }] },
  { payScope: "agent", storeId: 3, categoryKey: "mazor", minProfitPct: 0, tiers: [{ threshold: 60_000, payout: 500 }, { threshold: 110_000, payout: 1200 }] },
  { payScope: "manager", storeId: 1, categoryKey: "mazor_brzl", minProfitPct: 0, tiers: [{ threshold: 400_000, payout: 2000 }, { threshold: 550_000, payout: 3500 }, { threshold: 700_000, payout: 5000 }] },
  { payScope: "manager", storeId: 1, categoryKey: "aviz", minProfitPct: 0.1, tiers: [{ threshold: 60_000, payout: 1000 }, { threshold: 90_000, payout: 2000 }] },
  { payScope: "manager", storeId: 1, categoryKey: "mgn_msck", minProfitPct: 0, tiers: [{ threshold: 150, payout: 800 }, { threshold: 250, payout: 1500 }] },
  { payScope: "manager", storeId: 2, categoryKey: "mazor_brzl", minProfitPct: 0, tiers: [{ threshold: 300_000, payout: 2000 }, { threshold: 450_000, payout: 4000 }] },
];

export const FIXTURE_RULES: RuleView[] = RULE_SEEDS.map((seed, index) => {
  const category = FIXTURE_CATEGORIES.find((c) => c.key === seed.categoryKey && c.payScope === seed.payScope);
  if (!category) throw new Error(`fixture: אין קטגוריה ${seed.categoryKey}`);
  return { ...seed, id: index + 1, label: category.label, unit: category.unit, payout: category.payout };
});

const DOMAIN_RULES: BonusRule[] = FIXTURE_RULES.map((rule, index) => ({
  payScope: rule.payScope,
  storeId: rule.storeId,
  categoryKey: rule.categoryKey,
  label: rule.label,
  metricKey: rule.categoryKey,
  unit: rule.unit,
  payout: rule.payout,
  minProfitPct: rule.minProfitPct,
  sortOrder: (index + 1) * 10,
  tiers: rule.tiers,
}));

export const FIXTURE_RATES: Record<PayScope, ScopeRates> = {
  agent: { hourlyRate: 38, baseAmount: null, capAmount: 12_000 },
  manager: { hourlyRate: null, baseAmount: 6500, capAmount: 15_000 },
};

type Person = {
  id: number;
  code: string | null;
  name: string;
  storeId: number | null;
  payScope: PayScope;
  metrics: Record<string, number>;
  fixedBase?: number;
  adjustments?: AdjustmentView[];
};

const STORE_METRICS: Record<number, Record<string, number>> = {
  1: { mazor_brzl: 236_000, aviz: 41_500, mgn_msck: 96, mazor: 310_000, profit: 36_000, b_direct: 420 },
  2: { mazor_brzl: 118_000, mazor: 150_000, profit: 15_000 },
};

const PEOPLE: Person[] = [
  { id: 101, code: "101", name: "עובד 1", storeId: 1, payScope: "agent", metrics: { h100: 74, h125: 6, mazor: 71_400, aviz: 9200, mgn_msck: 14, achrayut: 6, b_direct: 180, profit: 9800 } },
  {
    id: 102, code: "102", name: "עובד 2", storeId: 1, payScope: "agent",
    metrics: { h100: 68, mazor: 112_300, aviz: 6100, mgn_msck: 27, achrayut: 3, profit: 14_100 },
    adjustments: [{ id: 1, kind: "travel", amount: 225.5, note: "חופשי חודשי", createdAt: "2026-12-03T09:00:00Z" }],
  },
  { id: 103, code: "103", name: "עובד 3", storeId: 2, payScope: "agent", fixedBase: 9000, metrics: { mazor: 268_000, aviz: 17_500, mgn_msck: 52, achrayut: 13, profit: 31_000 } },
  { id: 104, code: "104", name: "עובדת עם שם ארוך במיוחד לבדיקת שבירת שורות בן-דוד לוי", storeId: 3, payScope: "agent", metrics: { h100: 51.5, mazor: 64_000, aviz: 3900, mgn_msck: 9 } },
  { id: 105, code: "105", name: "עובד 5 (חדש, עוד בלי נתונים)", storeId: 3, payScope: "agent", metrics: {} },
  {
    id: 106, code: null, name: "עובד 6", storeId: 2, payScope: "agent",
    metrics: { h100: 4 },
    adjustments: [{ id: 2, kind: "fine", amount: 300, note: "אובדן ציוד", createdAt: "2026-12-05T12:00:00Z" }],
  },
  { id: 201, code: "201", name: "מנהל 1", storeId: 1, payScope: "manager", metrics: STORE_METRICS[1] ?? {} },
  { id: 202, code: "202", name: "מנהל 2", storeId: 2, payScope: "manager", metrics: STORE_METRICS[2] ?? {} },
  { id: 203, code: "203", name: "מנהל 3", storeId: 3, payScope: "manager", metrics: {} },
];

function terms(period: PeriodView): PeriodTerms {
  return { daysInMonth: period.daysInMonth, daysElapsed: period.daysElapsed, ratioYellow: 0.16, ratioRed: 0.18 };
}

function rowFor(person: Person, period: PeriodView, rules: BonusRule[]): PayrollRow {
  const adjustments: Adjustment[] = (person.adjustments ?? []).map((a) => ({ kind: a.kind, amount: a.amount, note: a.note }));
  return {
    employeeId: person.id,
    code: person.code,
    name: person.name,
    storeId: person.storeId,
    storeName: FIXTURE_STORES.find((s) => s.id === person.storeId)?.name ?? null,
    payScope: person.payScope,
    outcome: computePayroll({
      payScope: person.payScope,
      storeId: person.storeId,
      period: terms(period),
      rates: FIXTURE_RATES[person.payScope],
      rules,
      metrics: person.metrics,
      personal: { hourlyRate: null, fixedBase: person.fixedBase ?? null },
      adjustments,
    }),
  };
}

const ACTIVE_ROWS = PEOPLE.map((p) => rowFor(p, FIXTURE_PERIOD, DOMAIN_RULES));

export const ownerScreen: PayrollScreen = {
  periods: FIXTURE_PERIODS,
  period: FIXTURE_PERIOD,
  rows: ACTIVE_ROWS,
  summary: summarize(ACTIVE_ROWS.map((r) => r.outcome)),
  problem: null,
};

/** תקופה בלי כללים: לא מחושב שום סכום. */
export const noRulesScreen: PayrollScreen = {
  periods: FIXTURE_PERIODS,
  period: DRAFT_PERIOD,
  rows: [],
  summary: summarize([]),
  problem: "no_rules",
};

/** תקופה שנסגרה: השורות עוברות שמירה וקריאה חזרה, כמו במסד, ולא מחושבות מחדש. */
const CLOSED_ROWS: PayrollRow[] = PEOPLE.filter((p) => p.id !== 203 && p.id !== 105).map((person) => {
  const full = { ...person, metrics: Object.fromEntries(Object.entries(person.metrics).map(([k, v]) => [k, Math.round(v * 2.4)])) };
  const row = rowFor(full, CLOSED_PERIOD, DOMAIN_RULES);
  if (!row.outcome.ok) return row;
  const stored = JSON.parse(JSON.stringify(toResultColumns(row.outcome))) as { gross_amount: number; breakdown: unknown };
  return { ...row, outcome: fromFrozen(stored) };
});

export const closedScreen: PayrollScreen = {
  periods: FIXTURE_PERIODS,
  period: CLOSED_PERIOD,
  rows: CLOSED_ROWS,
  summary: summarize(CLOSED_ROWS.map((r) => r.outcome)),
  problem: null,
};

export function fixtureEmployee(employeeId: number): { row: PayrollRow; adjustments: AdjustmentView[] } | null {
  const row = ACTIVE_ROWS.find((r) => r.employeeId === employeeId);
  const person = PEOPLE.find((p) => p.id === employeeId);
  return row && person ? { row, adjustments: person.adjustments ?? [] } : null;
}

export const rulesScreen: RulesScreen = {
  periods: FIXTURE_PERIODS,
  period: FIXTURE_PERIOD,
  rates: FIXTURE_RATES,
  rules: FIXTURE_RULES,
  categories: FIXTURE_CATEGORIES,
  metrics: FIXTURE_METRICS,
  stores: FIXTURE_STORES,
};

/** תקופה ראשונה, לפני שהוגדרה קטגוריה אחת: אי אפשר עדיין להוסיף כללים. */
export const rulesScreenNoCategories: RulesScreen = { ...rulesScreen, rules: [], categories: [] };

const TODAY = "2026-12-13";
const DAILY: DailyTargetView[] = [
  { id: 1, storeId: 1, date: TODAY, employeeId: null, employeeName: null, metricKey: "mazor", metricLabel: "מחזור", unit: "nis", value: 28_000, note: "יום שישי קצר" },
  { id: 2, storeId: 1, date: TODAY, employeeId: 101, employeeName: "עובד 1", metricKey: "mgn_msck", metricLabel: "מגני מסך", unit: "units", value: 4, note: null },
  { id: 3, storeId: 1, date: "2026-12-12", employeeId: null, employeeName: null, metricKey: "mazor", metricLabel: "מחזור", unit: "nis", value: 35_000, note: null },
  { id: 4, storeId: 1, date: "2026-12-12", employeeId: 102, employeeName: "עובד 2", metricKey: "achrayut", metricLabel: "אחריות", unit: "units", value: 2, note: null },
];

const TARGET_METRICS: TargetsScreen["metrics"] = [
  { key: "mazor", label: "מחזור", unit: "nis" },
  { key: "aviz", label: "אביזרים", unit: "nis" },
  { key: "mgn_msck", label: "מגני מסך", unit: "units" },
  { key: "achrayut", label: "אחריות", unit: "units" },
];

export function targetsScreen(role: "owner" | "manager", empty = false): TargetsScreen {
  return {
    today: TODAY,
    stores: role === "owner" ? FIXTURE_STORES : FIXTURE_STORES.filter((s) => s.id === 1),
    employees: PEOPLE.filter((p) => role === "owner" || p.storeId === 1).map((p) => ({ id: p.id, name: p.name, storeId: p.storeId })),
    metrics: TARGET_METRICS,
    targets: empty ? [] : DAILY,
    page: 0,
    hasMore: false,
    canEditAllStores: role === "owner",
  };
}

/** מה שמנהל של סניף א מקבל: השורה של עצמו, ומחזור הצוות. בלי שכר של אחרים. */
export const managerScreen: ManagerScreen = {
  period: FIXTURE_PERIOD,
  storeName: "סניף א",
  own: ACTIVE_ROWS.find((r) => r.employeeId === 201) ?? null,
  team: [
    { employeeId: 102, name: "עובד 2", revenue: 112_300, docs: 148 },
    { employeeId: 101, name: "עובד 1", revenue: 71_400, docs: 97 },
    { employeeId: 107, name: "עובד 7 (התחיל השבוע)", revenue: null, docs: null },
  ],
};

/** מה שסוכן רואה בפורטל: רק את עצמו. */
export const portalScreen = {
  period: FIXTURE_PERIOD,
  own: ACTIVE_ROWS.find((r) => r.employeeId === 101) ?? null,
  todayTargets: DAILY.filter((t) => t.date === TODAY),
};
export const portalClosedScreen = { period: CLOSED_PERIOD, own: CLOSED_ROWS.find((r) => r.employeeId === 103) ?? null, todayTargets: [] };
export const portalNewEmployeeScreen = { period: FIXTURE_PERIOD, own: ACTIVE_ROWS.find((r) => r.employeeId === 105) ?? null, todayTargets: [] };

const METRIC_DEFS: MetricDef[] = [
  { key: "mazor", label: "מחזור", appliesTo: "both" },
  { key: "aviz", label: "אביזרים", appliesTo: "both" },
  { key: "mgn_msck", label: "מגני מסך", appliesTo: "both" },
  { key: "achrayut", label: "אחריות", appliesTo: "both" },
  { key: "h100", label: "שעות 100%", appliesTo: "employee" },
  { key: "mazor_brzl", label: "מחזור מכשירים", appliesTo: "store" },
];

export const uploadScreen: UploadScreen & { period: PeriodView } = {
  period: FIXTURE_PERIOD,
  metricDefs: METRIC_DEFS,
  employees: PEOPLE.map((p) => ({ id: p.id, name: p.name, code: p.code })),
  stores: FIXTURE_STORES,
};

/** טבלה לדוגמה למסך ההעלאה, עם מזהה אחד שאינו קיים, כדי לראות את החסימה. */
export const UPLOAD_SAMPLE = ["מספר סוכן\tמחזור\tאביזרים\tשעות 100%", "101\t74,900\t9,650\t80", "102\t118,200\t\t72.5", "999\t5,000\t100\t8"].join("\n");
