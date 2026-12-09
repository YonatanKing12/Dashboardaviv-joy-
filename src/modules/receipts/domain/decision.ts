/**
 * החלטה על שורת קליטה: אילו פעולות אפשריות, אימות, ולאיזה סניף כדאי להעביר.
 *
 * הכללים (ARCHITECTURE סעיף 8, אושרו ב-9/12/2026):
 *   - הפעולות: החזרה לספק, הנחה, העברה לסניף שמוכר יותר, או "ראיתי, משאיר".
 *   - המערכת רושמת את ההחלטה ומי קיבל אותה, ועוקבת אם בוצעה. היא לא מפיקה מסמכים.
 *   - אחרי שהחלון נסגר אי אפשר להחזיר לספק; הנחה והעברה עדיין אפשריות.
 *
 * פירושים שנבחרו כאן:
 *   - "סניף שמוכר יותר" מדורג לפי מכירות המוצר ב-90 הימים האחרונים (mart.product_store_stats),
 *     ואחריהן 30 הימים האחרונים. רק סניפים פעילים, ולא המחסן שהסחורה כבר נמצאת בו.
 *   - ההחלטה חלה על כל מה שנשאר בשורה (qty נשאר NULL במסד).
 *   - אחוז ההנחה נשמר בעמודה discount_pct (הגירה 0019), וההערה היא רק מה שהמשתמש כתב.
 *   - שורה שכבר יש עליה החלטה שממתינה לביצוע: מבטלים אותה לפני שמחליטים מחדש.
 */
import type { DecisionAction } from "../types";
import type { LineStatus } from "./receipt-status";

export const ACTION_LABELS: Record<DecisionAction, string> = {
  return_to_supplier: "החזרה לספק",
  discount: "הנחה",
  transfer: "העברה לסניף",
  keep: "ראיתי, משאיר",
};

export const NOTE_MAX_LENGTH = 300;
export const DISCOUNT_MIN_PCT = 1;
export const DISCOUNT_MAX_PCT = 99;

const ALL_ACTIONS: DecisionAction[] = ["return_to_supplier", "discount", "transfer", "keep"];
const AFTER_WINDOW: DecisionAction[] = ["discount", "transfer", "keep"];

/** הפעולות שאפשר לבחור לשורה במצב הזה. רשימה ריקה: אי אפשר להחליט עליה עכשיו. */
export function allowedActions(status: LineStatus): DecisionAction[] {
  if (status === "needs_decision" || status === "watching") return ALL_ACTIONS;
  if (status === "window_closed") return AFTER_WINDOW;
  return [];
}

const BLOCKED_MESSAGES: Partial<Record<LineStatus, string>> = {
  decided_pending: "כבר יש על השורה הזאת החלטה שממתינה לביצוע. כדי לשנות, מבטלים אותה ומחליטים מחדש.",
  closed: "השורה הזאת כבר טופלה.",
  exempt_sold: "הסחורה בשורה הזאת כבר נמכרה, אין על מה להחליט.",
  exempt_cost: "השורה הזאת מתחת לסף העלות ולא נמצאת במעקב.",
  missing_settings: "חסרה הגדרה של מודול הקליטות, ולכן אי אפשר לקבוע את מצב השורה.",
};

export type DecisionInput = {
  action: DecisionAction;
  targetStoreId?: number | null;
  discountPct?: number | null;
  note?: string | null;
};

export type DecisionContext = {
  status: LineStatus;
  /** המחסן שהסחורה נמצאת בו. */
  lineStoreId: number;
  /** הסניפים שאפשר להעביר אליהם. */
  transferStoreIds: number[];
};

export type ValidDecision = {
  action: DecisionAction;
  targetStoreId: number | null;
  /** אחוז ההנחה. null בכל פעולה שאינה הנחה (המסד דוחה אחוז בפעולה אחרת). */
  discountPct: number | null;
  note: string | null;
};

/** בודק החלטה מול מצב השורה ומחזיר מה לכתוב, או הודעה למשתמש. */
export function validateDecision(
  input: DecisionInput,
  context: DecisionContext,
): { ok: true; decision: ValidDecision } | { ok: false; message: string } {
  const allowed = allowedActions(context.status);
  if (allowed.length === 0) {
    return { ok: false, message: BLOCKED_MESSAGES[context.status] ?? "אי אפשר להחליט על השורה הזאת עכשיו." };
  }
  if (!allowed.includes(input.action)) {
    return { ok: false, message: "חלון ההחזרה כבר נסגר. אפשר לבחור הנחה, העברה לסניף אחר, או להשאיר." };
  }
  if ((input.note ?? "").trim().length > NOTE_MAX_LENGTH) {
    return { ok: false, message: `ההערה ארוכה מדי. עד ${NOTE_MAX_LENGTH} תווים.` };
  }

  let targetStoreId: number | null = null;
  if (input.action === "transfer") {
    if (input.targetStoreId == null) return { ok: false, message: "בוחרים לאיזה סניף להעביר." };
    if (input.targetStoreId === context.lineStoreId) {
      return { ok: false, message: "הסחורה כבר נמצאת בסניף הזה. בוחרים סניף אחר." };
    }
    if (!context.transferStoreIds.includes(input.targetStoreId)) {
      return { ok: false, message: "אי אפשר להעביר לסניף הזה." };
    }
    targetStoreId = input.targetStoreId;
  }

  let discountPct: number | null = null;
  if (input.action === "discount") {
    const pct = input.discountPct;
    if (pct == null || !Number.isInteger(pct) || pct < DISCOUNT_MIN_PCT || pct > DISCOUNT_MAX_PCT) {
      return { ok: false, message: `כותבים אחוז הנחה, מספר שלם בין ${DISCOUNT_MIN_PCT} ל-${DISCOUNT_MAX_PCT}.` };
    }
    discountPct = pct;
  }

  return {
    ok: true,
    decision: { action: input.action, targetStoreId, discountPct, note: (input.note ?? "").trim() || null },
  };
}

export type StoreInfo = { id: number; name: string; kind: string; isActive: boolean; displayOrder: number };
export type StoreSales = { productId: number; storeId: number; sold30d: number; sold90d: number; stockQty: number };

export type TransferTarget = {
  storeId: number;
  storeName: string;
  sold90d: number;
  sold30d: number;
  stockQty: number;
};

/**
 * הסניפים שאפשר להעביר אליהם את המוצר, מהמוכר ביותר.
 * סניף שאין לו שורת נתונים למוצר לא מכר אותו ב-150 הימים האחרונים ואין לו מלאי ממנו,
 * ולכן הוא מופיע עם אפסים בסוף הרשימה.
 */
export function rankTransferTargets(
  productId: number,
  lineStoreId: number,
  stores: StoreInfo[],
  sales: StoreSales[],
): TransferTarget[] {
  const byStore = new Map<number, StoreSales>();
  for (const row of sales) if (row.productId === productId) byStore.set(row.storeId, row);

  return stores
    .filter((store) => store.kind === "branch" && store.isActive && store.id !== lineStoreId)
    .map((store) => {
      const row = byStore.get(store.id);
      const target: TransferTarget = {
        storeId: store.id,
        storeName: store.name,
        sold90d: row?.sold90d ?? 0,
        sold30d: row?.sold30d ?? 0,
        stockQty: row?.stockQty ?? 0,
      };
      return { target, order: store.displayOrder };
    })
    .sort(
      (a, b) =>
        b.target.sold90d - a.target.sold90d ||
        b.target.sold30d - a.target.sold30d ||
        a.order - b.order ||
        a.target.storeId - b.target.storeId,
    )
    .map((entry) => entry.target);
}

/** תיאור ההחלטה בשורה אחת, לרשימת המעקב. */
export function decisionText(action: DecisionAction, targetStoreName: string | null, discountPct: number | null = null): string {
  if (action === "transfer") return targetStoreName ? `העברה ל${targetStoreName}` : ACTION_LABELS.transfer;
  if (action === "discount" && discountPct !== null) return `הנחה של ${discountPct}%`;
  return ACTION_LABELS[action];
}

/**
 * שתי החלטות פתוחות על אותה שורה נדחות במסד (אינדקס ייחודי, שגיאה 23505).
 * הבדיקה בקוד תופסת את המקרה הרגיל; זה נשאר לשתי לחיצות באותו רגע.
 */
export const DUPLICATE_DECISION_MESSAGE =
  "מישהו כבר החליט על השורה הזאת לפני רגע. רעננו את המסך כדי לראות את ההחלטה.";

export function isDuplicateOpenDecision(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === "23505";
}
