/**
 * הנתונים המוכנים שהמסכים מקבלים. queries.ts בונה אותם מהמסד, fixtures.ts בונה אותם
 * מנתוני דוגמה, והרכיבים מכירים רק את הטיפוסים האלה.
 */
import type { TransferTarget } from "./domain/decision";
import type { ReceiptGroup } from "./domain/receipt-groups";
import type { ReceiptLine } from "./domain/receipt-status";
import type { ReceiptSettings } from "./domain/settings";
import type { DecisionAction } from "./types";

export type FollowUp = {
  decisionId: number;
  line: ReceiptLine;
  action: DecisionAction;
  targetStoreName: string | null;
  /** אחוז ההנחה שהוחלט עליו. null כשההחלטה אינה הנחה. */
  discountPct: number | null;
  note: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
};

export type TodayData = {
  settings: ReceiptSettings;
  /** דורשות החלטה עכשיו, מהדחופה ביותר. */
  needsDecision: ReceiptLine[];
  /** בתוך החלון, עוד לא בימי ההתראה. */
  watchingCount: number;
  /** השורה שבמעקב שתגיע ראשונה להחלטה. */
  nextWatching: ReceiptLine | null;
  /** האם יש בתוך החלון יותר שורות ממה שנקרא. */
  inWindowTruncated: boolean;
  /** החלון נסגר, אין החלטה, והסחורה עוד כאן. הגדולות קודם. */
  stuck: ReceiptLine[];
  stuckCount: number;
  followUps: FollowUp[];
  /** לכל שורה שאפשר להחליט עליה: הסניפים להעברה, מהמוכר ביותר. המפתח הוא מזהה השורה. */
  transferTargets: Record<number, TransferTarget[]>;
  /** עד איזה יום המכירות נספרו. null כשאין שורות. */
  salesThrough: string | null;
  /** האם יש בכלל שורות קליטה במסד. */
  hasAnyReceipts: boolean;
};

export type ReceiptsPageData = {
  settings: ReceiptSettings;
  groups: ReceiptGroup[];
  offset: number;
  nextOffset: number | null;
};
