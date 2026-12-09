/**
 * מצב שורת קליטה והתראה. הקובץ היחיד שקובע אם שורה דורשת החלטה (ARCHITECTURE סעיף 7).
 *
 * הכללים, כפי שאושרו ב-9/12/2026 (ARCHITECTURE סעיף 8):
 *   1. כל תעודת כניסה נספרת בנפרד, והשעון מתחיל ביום הכניסה.
 *   2. חלון ההחזרה 14 יום לכל הספקים; אפשר לשנות תאריך בתעודה בודדת.
 *   3. מתריעים 3 ימים לפני סוף החלון.
 *   4. רק שורות שעלות היחידה בהן מעל 1,000 ₪.
 *   5. המכירה נמדדת ברמת הרשת ומשויכת לתעודה הישנה קודם.
 *
 * חלוקת העבודה מול המסד, כדי שלא יהיו שני מקורות לאותו כלל:
 *   - mart.receipt_line_status מחשב כמה נמכר וכמה נשאר (כלל 5). כאן לא מחשבים FIFO.
 *   - app.receipt_alerts מחשב מההגדרות את התאריך האחרון להחזרה, ממתי מתריעים, כמה ימים
 *     נשארו והאם העלות מעל הסף (כללים 1 עד 4). כאן לא מחשבים תאריכים מההגדרות.
 *   - הקובץ הזה מקבל את העובדות האלה ומחליט מה המצב, ובכלל זה איזה אחוז מכירה
 *     פוטר מהתראה. לכן הוא היחיד שמכיר את ההגדרה min_sold_pct.
 *     הוחלט ב-9/12/2026: 50, כלומר מתריעים רק כשנמכר פחות מחצי.
 *
 * פירושים שנבחרו כאן וממתינים לאישור בעל המערכת:
 *   - היום האחרון להחזרה נחשב בתוך החלון (0 ימים = "היום היום האחרון").
 *   - אחוז מכירה מינימלי: מתריעים כשנשארה יחידה ואחוז המכירה נמוך מהסף. שורה שנמכר ממנה
 *     בדיוק הסף (בדיוק חצי, בסף 50) אינה מתריעה. 100 = כל מה שנשאר.
 *   - החלטה שבוצעה, וגם "ראיתי, משאיר", סוגרת את השורה גם אם הסחורה עדיין במלאי.
 *   - שורה עם החלטה נשארת במעקב הביצוע גם אם נמכרה בינתיים, עד שמסמנים בוצע או מבטלים.
 *
 * על מה "נמכר" נשען (הגירות 0037, 0038). כדי לדעת כמה מהתעודה נמכר צריך לדעת כמה מלאי של
 * הפריט היה ברשת לפניה (מלאי הפתיחה). המסד כותב לכל שורה את הבסיס:
 *   - snapshot_before: תמונת מלאי מלפני התעודה הראשונה של הפריט. המצב הרגיל.
 *   - back_calculated: אין תמונה מלפני; מלאי הפתיחה חושב לאחור מתמונה מאוחרת יותר. המספר
 *     משמש כרגיל, והמסך מציין שהוא חישוב.
 *   - unknown: אין בסיס. המסד כותב "נמכר 0" ומשאיר את כל הכמות פתוחה. זו לא מדידה, ולכן
 *     מכירות לעולם לא פוטרות שורה כזו מהתראה: היא מתריעה לפני סוף החלון כמו שורה שלא
 *     נמכרה, והמסך כותב שאחוז המכירה אינו אמין במקום להציג מספר.
 */
import type { DecisionAction, DecisionExecution, OpeningStockBasis, ReceiptAlertRow } from "../types";

/** ברירת המחדל, לפי החלטת הבעלים מ-9/12/2026: מתריעים רק כשנמכר פחות מחצי מהכמות שנכנסה. */
export const DEFAULT_MIN_SOLD_PCT = 50;

export type LineStatus =
  /** חסרה הגדרה במסד, ולכן אי אפשר לקבוע תאריך או סף. לא מנחשים. */
  | "missing_settings"
  /** עלות היחידה לא מעל הסף. */
  | "exempt_cost"
  /** נמכרה כולה, או נמכרה מספיק לפי ההגדרה. */
  | "exempt_sold"
  /** בתוך החלון, עוד לא הגיע זמן ההתראה. */
  | "watching"
  /** בתוך ימי ההתראה ועוד אין החלטה. */
  | "needs_decision"
  /** החלון נסגר, אין החלטה, והסחורה עדיין כאן. */
  | "window_closed"
  /** יש החלטה שעוד לא בוצעה. */
  | "decided_pending"
  /** יש החלטה שבוצעה (או "ראיתי, משאיר"). */
  | "closed";

/** שורת קליטה כפי שהמסכים מקבלים אותה. */
export type ReceiptLine = {
  lineId: number;
  receiptId: number;
  docNumber: string | null;
  supplierName: string;
  storeId: number;
  storeName: string;
  productId: number;
  productName: string;
  itemCode: string | null;
  receivedOn: string;
  unitCost: number;
  qtyReceived: number;
  qtySold: number;
  qtyRemaining: number;
  remainingValue: number;
  /** על מה נשען qtySold. ב-unknown הוא 0 ואינו מדידה. */
  openingStockBasis: OpeningStockBasis;
  asOfDate: string;
  deadlineOverridden: boolean;
  returnDeadline: string | null;
  alertFrom: string | null;
  daysLeft: number | null;
  aboveCostThreshold: boolean | null;
  decision: {
    id: number;
    action: DecisionAction;
    execution: DecisionExecution;
    by: string | null;
    at: string | null;
    targetStoreId: number | null;
    note: string | null;
    /** כמה יחידות ההחלטה מכסה. null: כל מה שנשאר בשורה. */
    qty: number | null;
    /** אחוז ההנחה. null כשהפעולה אינה הנחה. */
    discountPct: number | null;
  } | null;
  status: LineStatus;
};

/** העובדות שהמצב נקבע לפיהן. */
export type LineFacts = Pick<
  ReceiptLine,
  | "qtyReceived"
  | "qtySold"
  | "qtyRemaining"
  | "openingStockBasis"
  | "returnDeadline"
  | "alertFrom"
  | "daysLeft"
  | "aboveCostThreshold"
> & { decision: { execution: DecisionExecution } | null };

const DAY_MS = 86_400_000;

/** מספר הימים בין שני תאריכים בצורת YYYY-MM-DD. null אם אחד מהם אינו תאריך. */
export function daysBetween(from: string, to: string): number | null {
  const a = Date.parse(`${from.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${to.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / DAY_MS);
}

/** איזה חלק מהכמות שנכנסה כבר נמכר, בין 0 ל-1. null כשלא נכנס כלום. */
export function soldFraction(line: Pick<LineFacts, "qtyReceived" | "qtySold">): number | null {
  if (!(line.qtyReceived > 0)) return null;
  return Math.min(1, Math.max(0, line.qtySold / line.qtyReceived));
}

/** האם אפשר להציג ולהשתמש במספר "נמכר" של השורה. לא, כשאין בסיס למלאי הפתיחה. */
export function isSoldReliable(line: Pick<LineFacts, "openingStockBasis">): boolean {
  return line.openingStockBasis !== "unknown";
}

/** ערך לא מוכר מהמסד נחשב unknown: עדיף התראה מיותרת על התראה שהתפספסה. */
export function toOpeningStockBasis(value: unknown): OpeningStockBasis {
  return value === "snapshot_before" || value === "back_calculated" ? value : "unknown";
}

/**
 * ההערה שמופיעה ליד הכמויות, בעברית פשוטה. null כשאין מה להעיר (תמונת מלאי מלפני הקליטה).
 */
export function soldBasisNote(basis: OpeningStockBasis): string | null {
  if (basis === "back_calculated") return "הערכה: המלאי שהיה לפני הקליטה חושב לאחור";
  if (basis === "unknown") return "אחוז המכירה לא אמין: אין תמונת מלאי אמינה מלפני הקליטה";
  return null;
}

/**
 * האם המכירות פוטרות את השורה מהתראה.
 * פטורה כשלא נשאר כלום, או כשאחוז המכירה הגיע לסף. בסף 100 רק "לא נשאר כלום" פוטר.
 * שורה שאין בסיס למספר "נמכר" שלה אינה פטורה לעולם.
 */
export function isExemptBySales(
  line: Pick<LineFacts, "qtyReceived" | "qtySold" | "qtyRemaining" | "openingStockBasis">,
  minSoldPct: number,
): boolean {
  if (!isSoldReliable(line)) return false;
  if (!(line.qtyRemaining > 0)) return true;
  const fraction = soldFraction(line);
  if (fraction === null) return true;
  return fraction * 100 >= minSoldPct;
}

/** המצב של שורת קליטה. הפונקציה היחידה שקובעת אותו. */
export function lineStatus(line: LineFacts, settings: { minSoldPct: number }): LineStatus {
  // החלטה קיימת קודמת לכול: מי שהחליט צריך לראות אותה עד שהיא נסגרת.
  if (line.decision?.execution === "pending") return "decided_pending";
  if (line.decision?.execution === "done") return "closed";

  if (line.aboveCostThreshold === null) return "missing_settings";
  if (!line.aboveCostThreshold) return "exempt_cost";
  if (isExemptBySales(line, settings.minSoldPct)) return "exempt_sold";

  if (line.daysLeft === null || line.returnDeadline === null || line.alertFrom === null) return "missing_settings";
  if (line.daysLeft < 0) return "window_closed";

  const alertDays = daysBetween(line.alertFrom, line.returnDeadline);
  if (alertDays === null) return "missing_settings";
  return line.daysLeft <= alertDays ? "needs_decision" : "watching";
}

/** ממפה שורה מ-app.receipt_alerts לשורה של המסכים, כולל המצב. */
export function toReceiptLine(row: ReceiptAlertRow, settings: { minSoldPct: number }): ReceiptLine {
  const decision =
    row.decision_id !== null && row.decision_action !== null && row.decision_execution !== null
      ? {
          id: row.decision_id,
          action: row.decision_action,
          execution: row.decision_execution,
          by: row.decision_by,
          at: row.decision_at,
          targetStoreId: row.decision_target_store_id ?? null,
          note: row.decision_note ?? null,
          qty: row.decision_qty == null ? null : Number(row.decision_qty),
          discountPct: row.decision_discount_pct == null ? null : Number(row.decision_discount_pct),
        }
      : null;
  const base = {
    lineId: row.receipt_line_id,
    receiptId: row.receipt_id,
    docNumber: row.doc_number,
    supplierName: row.supplier_name,
    storeId: row.store_id,
    storeName: row.store_name,
    productId: row.product_id,
    productName: row.product_name,
    itemCode: row.item_code,
    receivedOn: row.received_on,
    unitCost: Number(row.unit_cost),
    qtyReceived: Number(row.qty_received),
    qtySold: Number(row.qty_sold),
    qtyRemaining: Number(row.qty_remaining),
    remainingValue: Number(row.remaining_value),
    openingStockBasis: toOpeningStockBasis(row.opening_stock_basis),
    asOfDate: row.as_of_date,
    deadlineOverridden: row.deadline_overridden,
    returnDeadline: row.return_deadline,
    alertFrom: row.alert_from,
    daysLeft: row.days_left,
    aboveCostThreshold: row.above_cost_threshold,
    decision,
  };
  return { ...base, status: lineStatus(base, settings) };
}

/**
 * סדר דחיפות: מה שנסגר קודם ראשון; בין שורות שנסגרות באותו יום, הכסף הגדול קודם.
 * שורה בלי תאריך יורדת לסוף.
 */
export function compareUrgency(
  a: Pick<ReceiptLine, "daysLeft" | "remainingValue" | "lineId">,
  b: Pick<ReceiptLine, "daysLeft" | "remainingValue" | "lineId">,
): number {
  const da = a.daysLeft ?? Number.POSITIVE_INFINITY;
  const db = b.daysLeft ?? Number.POSITIVE_INFINITY;
  if (da !== db) return da - db;
  if (a.remainingValue !== b.remainingValue) return b.remainingValue - a.remainingValue;
  return a.lineId - b.lineId;
}

export function sortByUrgency<T extends Pick<ReceiptLine, "daysLeft" | "remainingValue" | "lineId">>(lines: T[]): T[] {
  return [...lines].sort(compareUrgency);
}

/** מה שכבר אי אפשר להחזיר: הכסף הגדול קודם, ואחריו מה שתקוע הכי הרבה זמן. */
export function sortStuck<T extends Pick<ReceiptLine, "daysLeft" | "remainingValue" | "lineId">>(lines: T[]): T[] {
  return [...lines].sort(
    (a, b) => b.remainingValue - a.remainingValue || (a.daysLeft ?? 0) - (b.daysLeft ?? 0) || a.lineId - b.lineId,
  );
}

export type Tone = "danger" | "warning" | "neutral";

/** היום ומחר באדום, שאר ימי ההתראה בכתום. */
export function urgencyTone(daysLeft: number | null): Tone {
  if (daysLeft === null) return "neutral";
  if (daysLeft <= 1) return "danger";
  return "warning";
}

/** כמה זמן נשאר, במילים. */
export function daysLeftText(daysLeft: number | null): string {
  if (daysLeft === null) return "אין תאריך";
  if (daysLeft === 0) return "היום היום האחרון להחזרה";
  if (daysLeft === 1) return "מחר היום האחרון להחזרה";
  if (daysLeft === 2) return "נשארו יומיים להחזרה";
  if (daysLeft > 2) return `נשארו ${daysLeft} ימים להחזרה`;
  if (daysLeft === -1) return "החלון נסגר אתמול";
  if (daysLeft === -2) return "החלון נסגר לפני יומיים";
  return `החלון נסגר לפני ${-daysLeft} ימים`;
}

export const STATUS_LABELS: Record<LineStatus, string> = {
  missing_settings: "חסרה הגדרה",
  exempt_cost: "מתחת לסף העלות",
  exempt_sold: "נמכרה",
  watching: "במעקב",
  needs_decision: "דורשת החלטה",
  window_closed: "החלון נסגר",
  decided_pending: "ממתינה לביצוע",
  closed: "טופלה",
};

export const STATUS_TONES: Record<LineStatus, "neutral" | "positive" | "warning" | "danger"> = {
  missing_settings: "warning",
  exempt_cost: "neutral",
  exempt_sold: "positive",
  watching: "neutral",
  needs_decision: "danger",
  window_closed: "warning",
  decided_pending: "warning",
  closed: "positive",
};

export type TodaySummary = {
  count: number;
  /** סך השווי שנשאר בשורות שדורשות החלטה. */
  stuckValue: number;
  /** הימים שנשארו לשורה הדחופה ביותר. null כשאין שורות. */
  nearestDaysLeft: number | null;
};

/** התשובה שבראש המסך: כמה שורות דורשות החלטה, כמה כסף, ומתי הראשונה נסגרת. */
export function summarizeToday(needsDecision: Array<Pick<ReceiptLine, "remainingValue" | "daysLeft">>): TodaySummary {
  let stuckValue = 0;
  let nearest: number | null = null;
  for (const line of needsDecision) {
    stuckValue += line.remainingValue;
    if (line.daysLeft !== null && (nearest === null || line.daysLeft < nearest)) nearest = line.daysLeft;
  }
  return { count: needsDecision.length, stuckValue, nearestDaysLeft: nearest };
}

/** "שורה אחת", "3 שורות". */
export function linesCountText(count: number): string {
  return count === 1 ? "שורה אחת" : `${count} שורות`;
}
