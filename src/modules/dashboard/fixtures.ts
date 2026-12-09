/**
 * נתוני דוגמה לתצוגה המקדימה של המצפן (/dev/preview/dashboard). מומצאים לגמרי:
 * שמות גנריים, סכומים שנוצרים מנוסחה קבועה. עוברים דרך אותו buildCompass כמו
 * הנתונים האמיתיים, כך שהתצוגה המקדימה בודקת גם את הכללים.
 *
 * המקרים הקשים שבפנים: יום בלי נתונים באמצע החודש, סניף שיורד חד, סניף בלי מכירות,
 * שם סניף ארוך, יום עם סכום שלילי (החזרות), רווח בכיסוי חלקי, רווח חסר לגמרי,
 * היום הראשון בחודש, חודש שהסתיים, חודש בלי נתונים, ומערכת בלי נתונים בכלל.
 */
import type { Role } from "@/lib/auth/roles";
import { buildCompass, monthNavigation, latestMonth, type SalesDay, type StoreSales } from "./domain/compass";
import { addMonths, dayKey, daysInMonth, isMonthKey, type DayKey, type MonthKey } from "./domain/dates";
import type { CompassResult } from "./types";

export const FIXTURE_CASES = {
  normal: "חודש רגיל",
  calm: "בלי חריגים",
  "no-profit": "בלי רווח",
  "first-day": "היום הראשון",
  empty: "בלי נתונים בכלל",
  "no-branch": "מנהל בלי סניף",
} as const;

export type FixtureCase = keyof typeof FIXTURE_CASES;

export function isFixtureCase(value: unknown): value is FixtureCase {
  return typeof value === "string" && value in FIXTURE_CASES;
}

const EARLIEST: MonthKey = "2026-09";

type Spec = { id: number; name: string; isSalesPoint: boolean; base: number; decemberFactor?: number; closedInDecember?: boolean };

const STORES: Spec[] = [
  { id: 1, name: "סניף א", isSalesPoint: true, base: 62_000 },
  { id: 2, name: "סניף ב", isSalesPoint: true, base: 41_000 },
  { id: 3, name: "סניף ג", isSalesPoint: true, base: 33_000, decemberFactor: 0.58 },
  { id: 4, name: "סניף ד, הדוכן בקומה השנייה של המרכז המסחרי", isSalesPoint: true, base: 18_500 },
  { id: 5, name: "סניף ה", isSalesPoint: true, base: 9_000, closedInDecember: true },
  { id: 9, name: "מחסן אונליין", isSalesPoint: false, base: 6_500 },
  { id: 10, name: "מעבדה", isSalesPoint: false, base: 900 },
];

/** מספר קבוע בין 0 ל-1 לכל צירוף, במקום אקראיות: אותה תצוגה בכל הרצה. */
function wobble(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

function monthIndex(month: MonthKey): number {
  return Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));
}

function storeDays(spec: Spec, month: MonthKey, through: number, variant: FixtureCase): SalesDay[] {
  const december = month === "2026-12";
  if (december && spec.closedInDecember && variant === "normal") return [];
  const days: SalesDay[] = [];
  for (let day = 1; day <= through; day += 1) {
    // יום בלי נתונים באמצע החודש, לכל הרשת
    if (december && day === 4 && variant === "normal") continue;
    const seed = spec.id * 1000 + monthIndex(month) * 40 + day;
    const weekend = (day + monthIndex(month)) % 7 === 5 ? 1.35 : 1;
    const factor = december && variant === "normal" ? (spec.decemberFactor ?? 1.04) : 1;
    let revenue = Math.round(spec.base * (0.75 + wobble(seed) * 0.5) * weekend * factor);
    // יום שההחזרות בו גדולות מהמכירות, במעבדה
    if (spec.id === 10 && day === 6) revenue = -1_240;
    // רווח: לדצמבר כיסוי חלקי (לחלק מהמכירות אין עלות), לחודשים קודמים מלא
    const coverage = december ? 0.82 : 1;
    const noProfit = variant === "no-profit" || (variant === "first-day" && december);
    days.push({
      date: dayKey(month, day),
      revenue,
      grossProfit: noProfit ? null : Math.round(revenue * coverage * (0.11 + wobble(seed + 7) * 0.04)),
      costedRevenue: noProfit ? 0 : Math.round(revenue * coverage),
    });
  }
  return days;
}

function sumByDate(lists: SalesDay[][]): SalesDay[] {
  const byDate = new Map<DayKey, SalesDay>();
  for (const day of lists.flat()) {
    const existing = byDate.get(day.date);
    if (!existing) {
      byDate.set(day.date, { ...day });
      continue;
    }
    existing.revenue += day.revenue;
    existing.costedRevenue += day.costedRevenue;
    existing.grossProfit =
      existing.grossProfit === null && day.grossProfit === null
        ? null
        : (existing.grossProfit ?? 0) + (day.grossProfit ?? 0);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export type FixtureRequest = {
  role: Role;
  variant: FixtureCase;
  month?: string;
  branch?: string;
};

/** מה ש-getCompass היה מחזיר, מנתוני הדוגמה. */
export function fixtureCompass({ role, variant, month: requestedMonth, branch: requestedBranch }: FixtureRequest): CompassResult {
  if (variant === "empty") return { status: "no_data_yet" };
  if (variant === "no-branch") return { status: "no_branch" };

  const dataThrough: DayKey = variant === "first-day" ? "2026-12-01" : "2026-12-08";
  const latest = latestMonth(dataThrough);
  const month = isMonthKey(requestedMonth) && requestedMonth <= latest ? requestedMonth : latest;
  const previousMonth = addMonths(month, -1);
  const through = (m: MonthKey) => (m < EARLIEST ? 0 : m === latest ? Number(dataThrough.slice(8)) : daysInMonth(m));

  const stores: StoreSales[] = STORES.map((spec) => ({
    storeId: spec.id,
    name: spec.name,
    isSalesPoint: spec.isSalesPoint,
    days: storeDays(spec, month, through(month), variant),
    previousDays: storeDays(spec, previousMonth, through(previousMonth), variant),
  }));

  const isOwner = role === "owner";
  // מנהל רואה את סניף ג בלבד, כמו שה-RLS היה מחזיר לו.
  const branchId = isOwner ? Number(requestedBranch) || null : 3;
  const branch = stores.find((s) => s.storeId === branchId);
  const nav = { ...monthNavigation(month, dataThrough, EARLIEST), latest };
  const viewer = { role, canSeeNetwork: isOwner };

  if (branch) {
    return {
      status: "ready",
      view: buildCompass({
        scope: { kind: "branch", storeId: branch.storeId, name: branch.name },
        month,
        dataThrough,
        days: branch.days,
        previousDays: branch.previousDays,
        stores: [],
        cellcom: branch.isSalesPoint && through(month) > 0 ? { units: 3 + branch.storeId, amount: (3 + branch.storeId) * 4_460 } : null,
      }),
      nav,
      viewer,
    };
  }

  return {
    status: "ready",
    view: buildCompass({
      scope: { kind: "network" },
      month,
      dataThrough,
      days: sumByDate(stores.map((s) => s.days)),
      previousDays: sumByDate(stores.map((s) => s.previousDays)),
      stores,
      cellcom: through(month) > 0 ? { units: 31, amount: 31 * 4_460 } : null,
    }),
    nav,
    viewer,
  };
}
