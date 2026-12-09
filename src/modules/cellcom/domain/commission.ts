/**
 * עמלה וסיכום חודשי של מכירות סלקום.
 *
 * הכללים:
 * 1. הרווח של העסק ממכירת סלקום הוא העמלה ליחידה, לא סכום המכירה (ARCHITECTURE §6.3, מיפוי 04 §3.10).
 * 2. העמלה מגיעה מטבלת התעריפים במסד (app.cellcom_commission_rates), לפי תאריך תחילה:
 *    התעריף של מכירה הוא האחרון שתאריך התחילה שלו אינו מאוחר מיום המכירה.
 *    אין ערך ברירת מחדל בקוד. בישן היו שני קבועים סותרים (326 ו-328 ₪), ובמסמכים מופיע גם 382.
 * 3. מכירה שאין תעריף שחל עליה אינה נספרת כעמלה 0: היא נספרת בנפרד כ"בלי תעריף",
 *    והמסך אומר שהעמלה חסרה או חלקית.
 * 4. רק מכירות פעילות נספרות. מכירה שבוטלה אינה בסיכום (הסינון נעשה במסד, ב-view היומי).
 * 5. טבלת התעריפים נראית לבעלים בלבד. למי שאינו בעלים העמלה אינה מחושבת ואינה מוצגת.
 *
 * אותו כלל (2) ממומש גם ב-view‏ app.cellcom_monthly במסד; המסך החודשי משתמש בפונקציה שכאן.
 */

export type CommissionRate = {
  /** YYYY-MM-DD */
  valid_from: string;
  amount_per_unit: number;
};

/** התעריף שחל בתאריך, או null כשאין תעריף שהתחיל עד אז. */
export function rateForDate(rates: readonly CommissionRate[], date: string): number | null {
  let best: CommissionRate | null = null;
  for (const rate of rates) {
    if (rate.valid_from <= date && (!best || rate.valid_from > best.valid_from)) best = rate;
  }
  return best ? best.amount_per_unit : null;
}

/** שורת סיכום יומית, כפי שמגיעה מ-app.cellcom_sales_daily (מכירות פעילות בלבד). */
export type DailySales = {
  sale_date: string;
  store_id: number;
  employee_id: number;
  units: number;
  amount: number;
};

export type CommissionState =
  /** הקורא אינו בעלים: העמלה לא מחושבת. */
  | "hidden"
  /** לא הוגדר אף תעריף, או שאף תעריף לא חל על מכירות התקופה. */
  | "no_rate"
  /** לחלק מהמכירות אין תעריף (נמכרו לפני התעריף הראשון). */
  | "partial"
  | "full";

export type GroupTotal = { id: number; units: number; amount: number; commission: number | null };

export type MonthSummary = {
  units: number;
  amount: number;
  /** null כשהעמלה מוסתרת או שאין תעריף. במצב partial: העמלה של המכירות שיש להן תעריף. */
  commission: number | null;
  commissionState: CommissionState;
  /** כמה יחידות נמכרו בימים שאין להם תעריף. */
  unitsWithoutRate: number;
  byStore: GroupTotal[];
  byEmployee: GroupTotal[];
  /** מספר הימים שבהם נרשמה לפחות מכירה אחת. */
  activeDays: number;
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * סיכום תקופה משורות יומיות.
 * `rates`: רשימת התעריפים, או null כשהקורא אינו רשאי לראות עמלה.
 */
export function summarizeSales(rows: readonly DailySales[], rates: readonly CommissionRate[] | null): MonthSummary {
  let units = 0;
  let amount = 0;
  let commission = 0;
  let unitsWithRate = 0;
  let unitsWithoutRate = 0;
  const days = new Set<string>();
  const stores = new Map<number, { units: number; amount: number; commission: number; missing: number }>();
  const employees = new Map<number, { units: number; amount: number; commission: number; missing: number }>();

  const bump = (map: typeof stores, id: number, row: DailySales, rate: number | null) => {
    const entry = map.get(id) ?? { units: 0, amount: 0, commission: 0, missing: 0 };
    entry.units += row.units;
    entry.amount += row.amount;
    if (rate === null) entry.missing += row.units;
    else entry.commission += rate * row.units;
    map.set(id, entry);
  };

  for (const row of rows) {
    if (row.units <= 0) continue;
    units += row.units;
    amount += row.amount;
    days.add(row.sale_date);
    const rate = rates ? rateForDate(rates, row.sale_date) : null;
    if (rate === null) unitsWithoutRate += row.units;
    else {
      unitsWithRate += row.units;
      commission += rate * row.units;
    }
    bump(stores, row.store_id, row, rate);
    bump(employees, row.employee_id, row, rate);
  }

  let commissionState: CommissionState;
  if (rates === null) commissionState = "hidden";
  else if (rates.length === 0 || (units > 0 && unitsWithRate === 0)) commissionState = "no_rate";
  else if (unitsWithoutRate > 0) commissionState = "partial";
  else commissionState = "full";

  const showCommission = commissionState === "full" || commissionState === "partial";
  const toTotals = (map: typeof stores): GroupTotal[] =>
    [...map.entries()]
      .map(([id, e]) => ({
        id,
        units: e.units,
        amount: round2(e.amount),
        commission: showCommission && e.missing < e.units ? round2(e.commission) : showCommission && e.units === 0 ? 0 : null,
      }))
      .sort((a, b) => b.units - a.units || b.amount - a.amount || a.id - b.id);

  return {
    units,
    amount: round2(amount),
    commission: showCommission ? round2(commission) : null,
    commissionState,
    unitsWithoutRate: rates === null ? 0 : unitsWithoutRate,
    byStore: toTotals(stores),
    byEmployee: toTotals(employees),
    activeDays: days.size,
  };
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
