/**
 * עמלה וסיכום של מכירות סלקום.
 *
 * הכללים:
 * 1. הרווח של העסק ממכירת סלקום הוא העמלה ליחידה, לא סכום המכירה (ARCHITECTURE §6.3, מיפוי 04 §3.10).
 * 2. העמלה מגיעה מטבלת התעריפים במסד (app.cellcom_commission_rates), לפי תאריך תחילה:
 *    התעריף של מכירה הוא האחרון שתאריך התחילה שלו אינו מאוחר מיום המכירה.
 *    אין ערך ברירת מחדל בקוד. בישן היו שני קבועים סותרים (326 ו-328 ₪), ובמסמכים מופיע גם 382.
 * 3. מכירה שאין תעריף שחל עליה אינה נספרת כעמלה 0: היא נספרת בנפרד כ"בלי תעריף",
 *    והמסך אומר שהעמלה חסרה או חלקית.
 * 4. רק מכירות פעילות נספרות. מכירה שבוטלה אינה בסיכום.
 * 5. טבלת התעריפים נראית לבעלים בלבד. למי שאינו בעלים העמלה אינה מחושבת ואינה מוצגת.
 *
 * איפה כל כלל מחושב: הצמדת התעריף למכירה והסכימה (כללים 2 עד 4) נעשות במסד, ב-views
 * app.cellcom_yearly ו-app.cellcom_monthly_by_agent (0023_cellcom.sql), שמחזירים שורה לסניף
 * או לסוכן ולא שורה למכירה, ולכן אינם נחתכים בתקרת השורות. כאן נשאר רק מה שהמסך צריך
 * לעשות בעצמו: לחבר את השורות המסוכמות, לספור ימי מכירה מאיחוד הימים, ולהחליט מה מצב
 * העמלה (מוסתרת, חסרה, חלקית, מלאה). rateForDate נשאר למסך ההגדרות בלבד ("התעריף היום").
 */

export type CommissionRate = {
  /** YYYY-MM-DD */
  valid_from: string;
  amount_per_unit: number;
};

/** התעריף שחל בתאריך, או null כשאין תעריף שהתחיל עד אז. למסך ההגדרות; הסיכומים מחושבים במסד. */
export function rateForDate(rates: readonly CommissionRate[], date: string): number | null {
  let best: CommissionRate | null = null;
  for (const rate of rates) {
    if (rate.valid_from <= date && (!best || rate.valid_from > best.valid_from)) best = rate;
  }
  return best ? best.amount_per_unit : null;
}

/**
 * שורה מסוכמת מהמסד: app.cellcom_yearly (לסניף) או app.cellcom_monthly_by_agent (לסוכן).
 * commission: סך העמלה של המכירות שיש להן תעריף; null כשלאף אחת אין, או כשהקורא אינו בעלים.
 * units_without_rate: null כשהקורא אינו בעלים.
 */
export type SummedSales = {
  store_id: number;
  units: number;
  amount: number;
  commission: number | null;
  units_without_rate: number | null;
};

/** שורה של app.cellcom_monthly_by_agent. */
export type MonthlyAgentSales = SummedSales & {
  employee_id: number;
  /** הימים שבהם הסוכן רשם מכירה בחודש, YYYY-MM-DD. */
  sale_days: readonly string[];
};

/**
 * מה הקורא רשאי לדעת על העמלה:
 * hidden: אינו בעלים. no_rates: בעלים, ולא הוגדר אף תעריף. rates: בעלים, ויש תעריפים.
 */
export type CommissionAccess = "hidden" | "no_rates" | "rates";

export type CommissionState =
  /** הקורא אינו בעלים: העמלה לא מחושבת. */
  | "hidden"
  /** לא הוגדר אף תעריף, או שאף תעריף לא חל על מכירות התקופה. */
  | "no_rate"
  /** לחלק מהמכירות אין תעריף (נמכרו לפני התעריף הראשון). */
  | "partial"
  | "full";

export type GroupTotal = { id: number; units: number; amount: number; commission: number | null };

export type SalesTotals = {
  units: number;
  amount: number;
  /** null כשהעמלה מוסתרת או שאין תעריף. במצב partial: העמלה של המכירות שיש להן תעריף. */
  commission: number | null;
  commissionState: CommissionState;
  /** כמה יחידות נמכרו בימים שאין להם תעריף. */
  unitsWithoutRate: number;
};

export type MonthSummary = SalesTotals & {
  byStore: GroupTotal[];
  byEmployee: GroupTotal[];
  /** מספר הימים שבהם נרשמה לפחות מכירה אחת. */
  activeDays: number;
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

type Bucket = { units: number; amount: number; commission: number; missing: number };

function add(bucket: Bucket, row: SummedSales, access: CommissionAccess): void {
  bucket.units += row.units;
  bucket.amount += row.amount;
  if (access === "hidden") return;
  // בלי תעריפים בכלל, כל היחידות בלי תעריף. אחרת המסד ספר אותן; שורה בלי עמלה ובלי ספירה נחשבת כולה חסרה.
  const missing = access === "no_rates" ? row.units : (row.units_without_rate ?? (row.commission === null ? row.units : 0));
  bucket.missing += missing;
  if (access === "rates" && row.commission !== null) bucket.commission += row.commission;
}

function stateOf(total: Bucket, access: CommissionAccess): CommissionState {
  if (access === "hidden") return "hidden";
  if (access === "no_rates" || (total.units > 0 && total.missing >= total.units)) return "no_rate";
  return total.missing > 0 ? "partial" : "full";
}

/** סך הכול של שורות מסוכמות (שנה, או חודש), עם מצב העמלה. */
export function summarizeTotals(rows: readonly SummedSales[], access: CommissionAccess): SalesTotals {
  const total: Bucket = { units: 0, amount: 0, commission: 0, missing: 0 };
  for (const row of rows) if (row.units > 0) add(total, row, access);
  const commissionState = stateOf(total, access);
  const show = commissionState === "full" || commissionState === "partial";
  return {
    units: total.units,
    amount: round2(total.amount),
    commission: show ? round2(total.commission) : null,
    commissionState,
    unitsWithoutRate: access === "hidden" ? 0 : total.missing,
  };
}

/**
 * סיכום חודש משורות app.cellcom_monthly_by_agent (שורה לסניף ולסוכן).
 * ימי המכירה של החודש הם מספר הימים השונים באיחוד sale_days: שני סוכנים שמכרו באותו
 * יום הם יום אחד, ולכן אי אפשר לחבר את active_days של השורות.
 */
export function summarizeMonthly(rows: readonly MonthlyAgentSales[], access: CommissionAccess): MonthSummary {
  const days = new Set<string>();
  const stores = new Map<number, Bucket>();
  const employees = new Map<number, Bucket>();
  const bump = (map: Map<number, Bucket>, id: number, row: MonthlyAgentSales) => {
    const bucket = map.get(id) ?? { units: 0, amount: 0, commission: 0, missing: 0 };
    add(bucket, row, access);
    map.set(id, bucket);
  };

  const counted = rows.filter((row) => row.units > 0);
  for (const row of counted) {
    for (const day of row.sale_days) days.add(day);
    bump(stores, row.store_id, row);
    bump(employees, row.employee_id, row);
  }

  const totals = summarizeTotals(counted, access);
  const show = totals.commissionState === "full" || totals.commissionState === "partial";
  const toTotals = (map: Map<number, Bucket>): GroupTotal[] =>
    [...map.entries()]
      .map(([id, e]) => ({
        id,
        units: e.units,
        amount: round2(e.amount),
        // קבוצה שלאף מכירה שלה אין תעריף: אין עמלה להציג, לא אפס.
        commission: show && e.missing < e.units ? round2(e.commission) : null,
      }))
      .sort((a, b) => b.units - a.units || b.amount - a.amount || a.id - b.id);

  return { ...totals, byStore: toTotals(stores), byEmployee: toTotals(employees), activeDays: days.size };
}

// ───────────────────────── חודשים ─────────────────────────

const MONTH_NAMES = ["ינואר", "פברואר", "מרץ", "אפריל", "מאי", "יוני", "יולי", "אוגוסט", "ספטמבר", "אוקטובר", "נובמבר", "דצמבר"];

export function isMonthKey(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** "2026-12" מתוך תאריך. */
export function monthOf(isoDate: string): string {
  return isoDate.slice(0, 7);
}

/** היום הראשון של החודש והיום הראשון של החודש הבא (לא כולל). */
export function monthRange(month: string): { from: string; toExclusive: string } {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const next = m === 12 ? `${year + 1}-01` : `${year}-${String(m + 1).padStart(2, "0")}`;
  return { from: `${month}-01`, toExclusive: `${next}-01` };
}

/** "דצמבר 2026". */
export function monthLabel(month: string): string {
  const name = MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? month;
  return `${name} ${month.slice(0, 4)}`;
}

/** החודש הנוכחי ועוד `count - 1` חודשים אחורה, מהחדש לישן. לבורר החודש. */
export function recentMonths(currentMonth: string, count: number): string[] {
  const out: string[] = [];
  let year = Number(currentMonth.slice(0, 4));
  let m = Number(currentMonth.slice(5, 7));
  for (let i = 0; i < count; i++) {
    out.push(`${year}-${String(m).padStart(2, "0")}`);
    m -= 1;
    if (m === 0) {
      m = 12;
      year -= 1;
    }
  }
  return out;
}
