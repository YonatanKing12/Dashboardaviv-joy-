/**
 * תאריכים כמחרוזת YYYY-MM-DD, בלי אזורי זמן.
 *
 * כללים:
 *   · "היום" הוא היום בישראל (כמו app.today() במסד). הוא נקבע פעם אחת בשרת
 *     ומועבר לכל חישוב; אף פונקציה כאן לא קוראת לשעון בעצמה.
 *   · שבוע מתחיל ביום ראשון.
 *   · תאריך בקובץ של קומקס או של ספק הוא יום/חודש/שנה.
 */

export type IsoDate = string;

const DAY_MS = 86_400_000;

function toUtc(date: IsoDate): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y ?? 0, (m ?? 1) - 1, d ?? 1);
}

function fromUtc(ms: number): IsoDate {
  return new Date(ms).toISOString().slice(0, 10);
}

export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return fromUtc(toUtc(value)) === value;
}

/** היום לפי שעון ישראל. */
export function todayInIsrael(now: Date): IsoDate {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jerusalem" }).format(now);
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return fromUtc(toUtc(date) + days * DAY_MS);
}

export function daysBetween(from: IsoDate, to: IsoDate): number {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
}

/** יום ראשון של השבוע שהתאריך נמצא בו. */
export function weekStart(date: IsoDate): IsoDate {
  const ms = toUtc(date);
  return fromUtc(ms - new Date(ms).getUTCDay() * DAY_MS);
}

/** 0 = ראשון ... 6 = שבת. */
export function weekday(date: IsoDate): number {
  return new Date(toUtc(date)).getUTCDay();
}

export function monthKey(date: IsoDate): string {
  return date.slice(0, 7);
}

/**
 * תאריך מקובץ: 05/03/2027, 5.3.27, 05-03-2027 (יום קודם), או 2027-03-05.
 * מחזיר null לכל דבר אחר, כולל תאריך שלא קיים (31/02).
 */
export function parseFileDate(text: string | null | undefined): IsoDate | null {
  if (!text) return null;
  const s = String(text).replace(/[‎‏]/g, "").trim().split(/[\sT]/)[0] ?? "";
  let y: number, m: number, d: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  const local = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2}|\d{4})$/.exec(s);
  if (iso) {
    [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  } else if (local) {
    [d, m, y] = [Number(local[1]), Number(local[2]), Number(local[3])];
    if (y < 100) y += 2000;
  } else {
    return null;
  }
  if (y < 2000 || y > 2100) return null;
  const out = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isIsoDate(out) ? out : null;
}
