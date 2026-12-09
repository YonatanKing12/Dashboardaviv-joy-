/**
 * תאריכים בצינור. "היום" הוא תמיד לפי ישראל, לא לפי השעון של השרת (UTC ב-Vercel).
 * כל התאריכים הם מחרוזות YYYY-MM-DD; אין כאן אובייקטי Date שנודדים בין אזורי זמן.
 */

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** התאריך בישראל ברגע נתון. */
export function israelDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jerusalem",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** כל התאריכים מ-from עד to, כולל שני הקצוות. */
export function eachDate(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/** YYYY-MM-DD → DD.MM.YY, התבנית שבשמות הקבצים של קומקס. */
export function toComaxFileDate(date: string): string {
  return `${date.slice(8, 10)}.${date.slice(5, 7)}.${date.slice(2, 4)}`;
}

/** DD.MM.YY או DD.MM.YYYY → YYYY-MM-DD. null כשזה לא תאריך. */
export function fromComaxFileDate(value: string): string | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{2}|\d{4})$/.exec(value);
  if (!m) return null;
  const year = (m[3] ?? "").length === 2 ? `20${m[3]}` : m[3];
  const iso = `${year}-${m[2]}-${m[1]}`;
  return isIsoDate(iso) ? iso : null;
}
