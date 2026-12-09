/**
 * קיבוץ שורות קליטה לתעודות, לרשימת "כל הקליטות".
 *
 * המסד מחזיר שורות ולא תעודות (אין view ברמת התעודה), ולכן הדפדוף הוא על שורות:
 * קוראים כמה שורות, מקבצים לתעודות, ומוותרים על התעודה האחרונה אם ייתכן שנחתכה באמצע.
 * כך תעודה לא מוצגת אף פעם חלקית.
 *
 * מצב תעודה נגזר ממצב השורות שלה (domain/receipt-status.ts), לפי מה שהכי דחוף בה.
 */
import type { LineStatus, ReceiptLine } from "./receipt-status";

export type ReceiptGroup = {
  receiptId: number;
  docNumber: string | null;
  supplierName: string;
  storeName: string;
  receivedOn: string;
  returnDeadline: string | null;
  deadlineOverridden: boolean;
  daysLeft: number | null;
  lines: ReceiptLine[];
  /** המצב הדחוף ביותר בין שורות התעודה. */
  status: LineStatus;
  /** כמה שורות במצב הזה. */
  statusCount: number;
  /** שווי מה שנשאר בשורות שעוד פתוחות (דורשות החלטה, במעקב, או שהחלון שלהן נסגר). */
  openValue: number;
};

/** מהדחוף לשקט. */
const STATUS_PRIORITY: LineStatus[] = [
  "needs_decision",
  "missing_settings",
  "decided_pending",
  "window_closed",
  "watching",
  "closed",
  "exempt_sold",
  "exempt_cost",
];

const OPEN: ReadonlySet<LineStatus> = new Set(["needs_decision", "watching", "window_closed"]);

/** מקבץ שורות לתעודות, בסדר שבו התעודות הופיעו. */
export function groupByReceipt(lines: ReceiptLine[]): ReceiptGroup[] {
  const groups = new Map<number, ReceiptLine[]>();
  for (const line of lines) {
    const existing = groups.get(line.receiptId);
    if (existing) existing.push(line);
    else groups.set(line.receiptId, [line]);
  }
  return [...groups.values()].map((group) => {
    const first = group[0] as ReceiptLine;
    const status = STATUS_PRIORITY.find((s) => group.some((line) => line.status === s)) ?? "exempt_cost";
    return {
      receiptId: first.receiptId,
      docNumber: first.docNumber,
      supplierName: first.supplierName,
      storeName: first.storeName,
      receivedOn: first.receivedOn,
      returnDeadline: first.returnDeadline,
      deadlineOverridden: first.deadlineOverridden,
      daysLeft: first.daysLeft,
      lines: group,
      status,
      statusCount: group.filter((line) => line.status === status).length,
      openValue: group.reduce((sum, line) => (OPEN.has(line.status) ? sum + line.remainingValue : sum), 0),
    };
  });
}

export type ReceiptPage = {
  groups: ReceiptGroup[];
  /** מאיזו שורה מתחיל העמוד הבא. null כשאין עוד. */
  nextOffset: number | null;
};

/**
 * עמוד של תעודות שלמות מתוך עמוד של שורות.
 * `lines` הן עד `limit` שורות שנקראו החל מ-`offset`, ממוינות כך ששורות של אותה תעודה צמודות.
 * אם חזרו `limit` שורות, ייתכן שהתעודה האחרונה נחתכה: היא עוברת לעמוד הבא.
 */
export function takeWholeReceipts(lines: ReceiptLine[], offset: number, limit: number): ReceiptPage {
  const groups = groupByReceipt(lines);
  if (lines.length < limit) return { groups, nextOffset: null };
  // תעודה אחת שממלאת את כל העמוד: מציגים אותה כמו שהיא וממשיכים אחריה.
  if (groups.length <= 1) return { groups, nextOffset: offset + lines.length };
  const last = groups[groups.length - 1] as ReceiptGroup;
  return { groups: groups.slice(0, -1), nextOffset: offset + lines.length - last.lines.length };
}

/** תיאור מצב התעודה בכמה מילים. */
export function receiptStatusText(group: Pick<ReceiptGroup, "status" | "statusCount">): string {
  const n = group.statusCount;
  const one = n === 1;
  switch (group.status) {
    case "needs_decision":
      return one ? "שורה אחת דורשת החלטה" : `${n} שורות דורשות החלטה`;
    case "decided_pending":
      return one ? "החלטה אחת ממתינה לביצוע" : `${n} החלטות ממתינות לביצוע`;
    case "window_closed":
      return one ? "החלון נסגר, שורה אחת עוד תקועה" : `החלון נסגר, ${n} שורות עוד תקועות`;
    case "watching":
      return one ? "שורה אחת במעקב" : `${n} שורות במעקב`;
    case "missing_settings":
      return "חסרה הגדרה";
    case "closed":
      return "טופלה";
    case "exempt_sold":
      return "נמכרה";
    case "exempt_cost":
      return "מתחת לסף העלות";
  }
}
