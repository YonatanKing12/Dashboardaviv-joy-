/**
 * עודפים ומלאי שלא זז: הגדרה אחת, מההגדרות במסד.
 *
 * מאיפה: במערכת הישנה "מלאי מת" הוגדר בתשע דרכים בתשעה מסכים (legacy-mapping/03 סעיף 3.4),
 * עם ספים של 7 עד 365 יום. כאן יש שתי קבוצות בלבד, ברשימה אחת:
 *
 * - "לא זז": יש מלאי, ולא הייתה מכירה כבר יותר מ-deadDays ימים (או שאין אף מכירה רשומה).
 *   הכסף שתקוע: שווי כל המלאי של הפריט.
 * - "עודף": הפריט נמכר, אבל המלאי מספיק ליותר מ-overstockDays ימים בקצב הנוכחי.
 *   הכסף שתקוע: רק שווי היחידות שמעבר ל-overstockDays ימי מכירה.
 *
 * כללים נוספים:
 * - פריט שנקלט לראשונה לפני פחות מ-newProductGraceDays ימים לא נכנס לרשימה (כלל מהמערכת הישנה).
 *   כשתאריך הקליטה הראשונה לא ידוע, אין חסד.
 * - פריט בלי מלאי (או במלאי שלילי) לא נכנס.
 * - פריט שהיתרה הרשומה שלו אינה סבירה (IMPLAUSIBLE_STOCK_QTY ומעלה) לא נכנס: בקומקס יש
 *   פריטי שירות עם יתרות של מיליוני יחידות, והן אינן סחורה.
 * - שווי: לפי מחיר הקנייה האחרון. קודם שווי המלאי מהמסד (mart.product_stats.stock_value, הגירה
 *   0038: היתרה × העלות שבתוקף ביום תמונת המלאי; בקובצי קומקס עצמם אין שווי מלאי); אחרת
 *   כמות × העלות שבתעודת הכניסה האחרונה; אחרת "אין נתון" (null), לא 0.
 * - הקצב הוא אותו קצב של חישוב ההזמנה (אותו חלון תצפית), כדי שפריט לא יופיע גם ב"להזמין" וגם ב"עודף".
 * - רק מחסנים שנספרים במלאי; הסיווג מהמסד.
 */

export type StuckKind = "not_moving" | "overstock";

/**
 * יתרה שממנה ומעלה המלאי הרשום אינו סחורה אמיתית. אותו סף כמו במסד (הגירה 0038), ונקבע
 * מול הקבצים האמיתיים: שתי היתרות החריגות היו מעל 100,000, והגדולה הבאה אחריהן 8,640.
 */
export const IMPLAUSIBLE_STOCK_QTY = 100_000;

export type StuckInput = {
  stockQty: number;
  /** שווי המלאי לפי מחיר הקנייה האחרון, מהמסד. null כשאין עלות לפריט. */
  stockValue: number | null;
  /** מחיר הקנייה האחרון ליחידה. null כשאין. */
  lastUnitCost: number | null;
  /** קצב המכירה ליום, מחישוב ההזמנה. */
  ratePerDay: number;
  /** ימים מאז המכירה האחרונה. null כשאין אף מכירה רשומה. */
  daysSinceLastSale: number | null;
  /** ימים מאז הקליטה הראשונה. null כשלא ידוע. */
  daysSinceFirstReceipt: number | null;
  overstockDays: number;
  deadDays: number;
  newProductGraceDays: number;
};

export type StuckResult = {
  kind: StuckKind;
  /** כמה יחידות תקועות: כל המלאי ב"לא זז", היחידות העודפות ב"עודף". */
  stuckQty: number;
  /** הכסף שתקוע. null כשאין מחיר לפריט. */
  stuckValue: number | null;
  /** לכמה ימים מספיק המלאי. null כשאין מכירות בחלון. */
  coverDays: number | null;
};

export function unitCostOf(input: Pick<StuckInput, "stockQty" | "stockValue" | "lastUnitCost">): number | null {
  if (input.stockValue !== null && Number.isFinite(input.stockValue) && input.stockValue > 0 && input.stockQty > 0) {
    return input.stockValue / input.stockQty;
  }
  if (input.lastUnitCost !== null && Number.isFinite(input.lastUnitCost) && input.lastUnitCost > 0) {
    return input.lastUnitCost;
  }
  return null;
}

export function classifyStuck(input: StuckInput): StuckResult | null {
  if (!(input.stockQty > 0)) return null;
  if (input.stockQty >= IMPLAUSIBLE_STOCK_QTY) return null;
  const age = input.daysSinceFirstReceipt;
  if (age !== null && age >= 0 && age < input.newProductGraceDays) return null;

  const unitCost = unitCostOf(input);
  const coverDays = input.ratePerDay > 0 ? input.stockQty / input.ratePerDay : null;

  if (input.daysSinceLastSale === null || input.daysSinceLastSale > input.deadDays) {
    return {
      kind: "not_moving",
      stuckQty: input.stockQty,
      stuckValue: unitCost === null ? null : round2(input.stockQty * unitCost),
      coverDays,
    };
  }

  if (coverDays !== null && coverDays > input.overstockDays) {
    const excess = Math.floor(input.stockQty - input.ratePerDay * input.overstockDays);
    if (excess < 1) return null;
    return {
      kind: "overstock",
      stuckQty: excess,
      stuckValue: unitCost === null ? null : round2(excess * unitCost),
      coverDays,
    };
  }
  return null;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** מיון לפי הכסף שתקוע, מהגדול לקטן. פריטים בלי מחיר בסוף. */
export function byStuckValueDesc(a: { stuckValue: number | null }, b: { stuckValue: number | null }): number {
  if (a.stuckValue === null && b.stuckValue === null) return 0;
  if (a.stuckValue === null) return 1;
  if (b.stuckValue === null) return -1;
  return b.stuckValue - a.stuckValue;
}
