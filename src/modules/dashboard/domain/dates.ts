/**
 * תאריכים של המצפן: חודשים וימי לוח כמחרוזות ("2026-12", "2026-12-08").
 *
 * עובדים על מחרוזות ולא על Date עם אזור זמן, כי יום מכירה הוא יום לוח בישראל
 * כפי שנשמר במסד (עמודת date), ואסור שהשעון של השרת יזיז אותו.
 * טהור: בלי "היום". מי שצריך את היום מקבל אותו כפרמטר.
 */

/** חודש: "YYYY-MM". */
export type MonthKey = string;
/** יום לוח: "YYYY-MM-DD". */
export type DayKey = string;

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DAY_RE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

const HEBREW_MONTHS = [
  "ינואר",
  "פברואר",
  "מרץ",
  "אפריל",
  "מאי",
  "יוני",
  "יולי",
  "אוגוסט",
  "ספטמבר",
  "אוקטובר",
  "נובמבר",
  "דצמבר",
] as const;

const HEBREW_WEEKDAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"] as const;

export function isMonthKey(value: unknown): value is MonthKey {
  return typeof value === "string" && MONTH_RE.test(value);
}

export function isDayKey(value: unknown): value is DayKey {
  if (typeof value !== "string" || !DAY_RE.test(value)) return false;
  return dayOfMonth(value) <= daysInMonth(monthOf(value));
}

function parts(month: MonthKey): { year: number; month: number } {
  const match = MONTH_RE.exec(month);
  if (!match) throw new Error(`חודש לא תקין: ${month}`);
  return { year: Number(match[1]), month: Number(match[2]) };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** החודש של יום: "2026-12-08" ← "2026-12". */
export function monthOf(day: DayKey): MonthKey {
  return day.slice(0, 7);
}

/** היום בחודש: "2026-12-08" ← 8. */
export function dayOfMonth(day: DayKey): number {
  return Number(day.slice(8, 10));
}

export function daysInMonth(month: MonthKey): number {
  const { year, month: m } = parts(month);
  return new Date(Date.UTC(year, m, 0)).getUTCDate();
}

export function dayKey(month: MonthKey, day: number): DayKey {
  return `${month}-${pad(day)}`;
}

export function monthStart(month: MonthKey): DayKey {
  return dayKey(month, 1);
}

export function monthEnd(month: MonthKey): DayKey {
  return dayKey(month, daysInMonth(month));
}

export function addMonths(month: MonthKey, delta: number): MonthKey {
  const { year, month: m } = parts(month);
  const index = year * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

/** "דצמבר 2026". */
export function monthLabel(month: MonthKey): string {
  const { year, month: m } = parts(month);
  return `${HEBREW_MONTHS[m - 1]} ${year}`;
}

/** "דצמבר", בלי שנה. למשפטים כמו "מול נובמבר". */
export function monthName(month: MonthKey): string {
  return HEBREW_MONTHS[parts(month).month - 1] ?? "";
}

/** "יום שלישי". */
export function weekdayLabel(day: DayKey): string {
  const { year, month: m } = parts(monthOf(day));
  const index = new Date(Date.UTC(year, m - 1, dayOfMonth(day))).getUTCDay();
  return `יום ${HEBREW_WEEKDAYS[index]}`;
}
