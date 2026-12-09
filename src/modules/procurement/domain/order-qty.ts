/**
 * כמות ההזמנה לפריט. הפונקציה היחידה במערכת שמחשבת אותה (ARCHITECTURE סעיף 7):
 * המסך הראשי, הצעת ההזמנה לספק, ההזמנה השמורה ותצוגת ההדפסה קוראים כולם לכאן.
 *
 * מאיפה הכלל: במערכת הישנה הכמות חושבה בארבעה מקומות עם פרמטרים שונים
 * (legacy-mapping/03, באג B4):
 *   1. המסך הראשי:  round(קצב × מכפיל חג × אופק − מלאי), מינימום 1 לפריט "דחוף", 0 לפריט בסוף חייו.
 *   2. מסך ההזמנה:  round(קצב × אופק − מלאי). בלי מכפיל חג ובלי מינימום. אופק 7 עד 60.
 *   3. ההדפסה:      כמו מסך ההזמנה, אבל אופק עד 120.
 *   4. השמירה:      אותה נוסחה עם קצב אחר (ממוצע מתחילת השנה, שמור בטבלה), בלי סינון מוחרגים.
 * וגם הקצב עצמו היה max(מתחילת השנה, 30 יום, 90 יום).
 *
 * הגרסה שנבחרה: זו של מסך ההזמנה (2), כי ממנה יצאה בפועל ההזמנה לספק. עם ארבע התאמות:
 *   א. הקצב נמדד בחלון תצפית נע אחד, מההגדרות (30, 60 או 90 יום), ולא כמקסימום של שלושה חלונות.
 *   ב. פריט שנקלט לראשונה באמצע החלון: מחלקים במספר הימים שהוא קיים, לא בכל החלון,
 *      כדי שפריט חדש שנמכר טוב לא ייראה איטי. לא פחות מ-7 ימים, כדי שיומיים טובים לא ינפחו הזמנה.
 *   ג. פריט שאזל לגמרי (כולל מה שבדרך) ונמכר בחלון מקבל לפחות אריזה אחת, גם אם העיגול יצא 0.
 *      זה מה שנשאר מ"מינימום 1 לדחוף" של המסך הראשי.
 *   ד. מה שכבר בדרך (הזמנות שלנו שסומנו "נשלחה") נחשב כמלאי, כדי לא להזמין פעמיים.
 *
 * כללים נוספים:
 * - מלאי שלילי הוא טעות רישום בקומקס, לא חוב של יחידות: נחשב 0.
 * - המלאי הוא מלאי הרשת במחסנים שנספרים בלבד. מעבדה, אונליין ומחסני סלקום לא נכללים;
 *   הסיווג נעשה במסד (core.stores.counts_in_inventory), לא כאן.
 * - מכירות שליליות בחלון (יותר החזרות ממכירות) נחשבות 0.
 * - מעגלים למעלה לכפולת אריזה. אין היום נתון אריזה במסד, ולכן הכפולה היא 1 עד שיהיה.
 * - עונתיות וחגים: לוח החגים הישן היה קבוע בקוד ונגמר באפריל 2027, ולא הועתק. המכפיל הוא
 *   קלט (seasonalFactor, רגיל 1), ואף אחד לא מעביר אותו כרגע.
 * - מזמינים רק כשהמלאי מספיק לפחות מ"ימי ההזמנה" שבהגדרות. דחוף: מספיק לפחות מ"ימי הדחיפות".
 */

export type OrderQtyInput = {
  /** יחידות שנמכרו בחלון התצפית, ברמת הרשת. */
  soldInWindow: number;
  /** אורך חלון התצפית בימים. */
  windowDays: number;
  /** ימים מאז הקליטה הראשונה של הפריט. null כשלא ידוע. */
  daysSinceFirstReceipt: number | null;
  /** המלאי הנוכחי ברשת, במחסנים שנספרים. */
  stockQty: number;
  /** יחידות שכבר הוזמנו ועוד לא הגיעו. null כשאין נתון. */
  onOrderQty: number | null;
  /** לכמה ימים קדימה ההזמנה אמורה להספיק. */
  horizonDays: number;
  /** מזמינים כשהמלאי מספיק לפחות מזה. */
  reorderDays: number;
  /** מתחת לזה ההזמנה דחופה. */
  urgentDays: number;
  /** כפולת אריזה. חסר או לא תקין: 1. */
  packSize?: number | null;
  /** מכפיל ביקוש לתקופה (חג, מבצע). חסר: 1. */
  seasonalFactor?: number | null;
};

export type OrderUrgency = "urgent" | "soon" | "none";

export type OrderQtyResult = {
  /** הכמות המוצעת. 0 כשלא צריך להזמין. */
  qty: number;
  urgency: OrderUrgency;
  /** קצב המכירה, יחידות ליום. */
  ratePerDay: number;
  /** לכמה ימים מספיק המלאי (כולל מה שבדרך). null כשאין מכירות בחלון. */
  coverDays: number | null;
  /** המלאי שנלקח בחשבון: לא שלילי, ובלי מה שבדרך. */
  stockUsed: number;
  onOrderUsed: number;
  /** על כמה ימים חולקו המכירות. קטן מהחלון כשהפריט חדש. */
  daysMeasured: number;
  /** הפריט חדש מהחלון, והקצב חושב על תקופה קצרה יותר. */
  shortHistory: boolean;
};

/** מינימום ימים לחישוב קצב של פריט חדש. */
export const MIN_HISTORY_DAYS = 7;

function positive(value: number | null | undefined): number {
  return value !== null && value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;
}

export function computeOrderQty(input: OrderQtyInput): OrderQtyResult {
  const windowDays = Math.max(1, input.windowDays);
  const sold = positive(input.soldInWindow);
  const stockUsed = positive(input.stockQty);
  const onOrderUsed = positive(input.onOrderQty);
  const available = stockUsed + onOrderUsed;

  const age = input.daysSinceFirstReceipt;
  const shortHistory = age !== null && Number.isFinite(age) && age >= 0 && age < windowDays;
  const daysMeasured = shortHistory ? Math.min(windowDays, Math.max(MIN_HISTORY_DAYS, age)) : windowDays;

  const ratePerDay = sold / daysMeasured;
  const coverDays = ratePerDay > 0 ? available / ratePerDay : null;

  const none: OrderQtyResult = {
    qty: 0,
    urgency: "none",
    ratePerDay,
    coverDays,
    stockUsed,
    onOrderUsed,
    daysMeasured,
    shortHistory,
  };
  if (coverDays === null || coverDays >= input.reorderDays) return none;

  const factor = positive(input.seasonalFactor) || 1;
  const pack = Math.max(1, Math.floor(positive(input.packSize) || 1));
  let units = Math.max(0, Math.round(ratePerDay * factor * input.horizonDays - available));
  if (units === 0 && available === 0) units = 1;
  if (units === 0) return none;

  return {
    ...none,
    qty: Math.ceil(units / pack) * pack,
    urgency: coverDays < input.urgentDays ? "urgent" : "soon",
  };
}
