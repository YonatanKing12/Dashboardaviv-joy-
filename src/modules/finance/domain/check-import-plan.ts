/**
 * מה ייבוא שיקים יעשה, לפני שהוא נעשה. מזה נבנית התצוגה המקדימה.
 *
 * הכתיבה עצמה נעשית במסד, בטרנזקציה אחת (app.replace_imported_checks). הכללים שלה,
 * וכאן הם משוחזרים כדי להראות למשתמש מראש מה יקרה:
 *   · נמחקים ומוחלפים: שיקים יוצאים שמקורם ייבוא, בסטטוס ממתין או נפרע, שאף משתמש לא שינה.
 *   · נשארים: שיקים ידניים, סרוקים, נכנסים, מבוטלים, וכל שיק מיובא שמשתמש שינה.
 *   · שורה בקובץ שזהה לשיק שנשאר (מספר, סכום, תאריך וספק) מדולגת.
 *
 *   · שורה בקובץ שמספר השיק והספק שלה שייכים לשיק שמשתמש הקליד או שינה לא נכתבת,
 *     גם אם הסכום או התאריך שונים. בלי זה, שיק שנדחה ידנית היה חוזר מהקובץ בתאריך
 *     המקורי ונספר פעמיים. (מיפוי 02, בעיה 3 ושאלה פתוחה 5.)
 *     לאישור בעל המערכת: השינוי הידני גובר על הקובץ.
 *
 * מאז הגירה 0022 המסד אוכף גם את הכלל האחרון בעצמו (ורושם כמה שורות הוא הגן עליהן
 * ב-check_import_batches.rows_protected). הקוד כאן אינו ההגנה: הוא קיים כדי שהמשתמש
 * יראה לפני האישור אילו שורות ידולגו. שורות מוגנות לא נשלחות, ולכן בריצה רגילה
 * המסד מדווח 0; מספר גדול מאפס אומר ששיק שונה בין התצוגה המקדימה לאישור.
 */
import type { CheckStatus } from "./check-flow";
import type { ParsedCheckRow } from "./checks-file";
import type { IsoDate } from "./dates";
import { sumAmounts } from "./money";
import { normalizeSupplierName } from "./supplier-match";

export type LinkedCheckRow = ParsedCheckRow & { supplierId: number | null };

export type ExistingCheck = {
  id: string;
  source: "import" | "manual" | "scan";
  status: CheckStatus;
  direction: "outgoing" | "incoming";
  editedManually: boolean;
  supplierId: number | null;
  partyName: string | null;
  amount: number;
  dueDate: IsoDate;
  checkNumber: string | null;
};

export type CheckImportPlan = {
  /** השורות שנשלחות למסד. */
  toSend: LinkedCheckRow[];
  /** שיקים שאין היום במערכת. */
  added: LinkedCheckRow[];
  /** זהים לשיק שכבר קיים. לא משתנה כלום. */
  identical: LinkedCheckRow[];
  /** שייכים לשיק שהוקלד או שונה ידנית. הקובץ לא נוגע בו. */
  protectedRows: LinkedCheckRow[];
  /** שיקים מיובאים שקיימים היום ואינם בקובץ. יימחקו. */
  removed: ExistingCheck[];
  addedTotal: number;
  removedTotal: number;
  /** שורות בקובץ בלי ספק מקושר. */
  unlinked: number;
};

function isReplaceable(c: ExistingCheck): boolean {
  return c.source === "import" && c.direction === "outgoing" && (c.status === "pending" || c.status === "cleared") && !c.editedManually;
}

function isUserTouched(c: ExistingCheck): boolean {
  return c.source !== "import" || c.editedManually;
}

function identityKey(c: { checkNumber: string | null; amount: number; dueDate: IsoDate; supplierId: number | null }): string {
  return `${c.checkNumber ?? ""}|${Math.round(c.amount * 100)}|${c.dueDate}|${c.supplierId ?? "-"}`;
}

function partyKey(c: { checkNumber: string | null; supplierId: number | null; partyName: string | null }): string | null {
  if (!c.checkNumber) return null;
  const party = c.supplierId !== null ? `s${c.supplierId}` : `n${normalizeSupplierName(c.partyName)}`;
  return `${c.checkNumber}|${party}`;
}

/** הסיכום שהמשתמש רואה אחרי הייבוא. null: המסד לא החזיר את הנתון. */
export function importSummary(counts: {
  sent: number;
  inserted: number | null;
  protectedInPreview: number;
  protectedByDatabase: number | null;
}): string {
  const saved = counts.inserted ?? counts.sent;
  const kept = counts.protectedInPreview + (counts.protectedByDatabase ?? 0);
  const parts = [saved === 1 ? "נשמר שיק אחד מהקובץ." : `נשמרו ${saved} שיקים מהקובץ.`];
  if (kept > 0) {
    parts.push(
      kept === 1
        ? "שיק אחד ששינית ידנית נשאר כמו שהוא."
        : `${kept} שיקים ששינית ידנית נשארו כמו שהם.`,
    );
  }
  return parts.join(" ");
}

export function planCheckImport(rows: readonly LinkedCheckRow[], existing: readonly ExistingCheck[]): CheckImportPlan {
  const outgoing = existing.filter((c) => c.direction === "outgoing");
  const kept = outgoing.filter((c) => !isReplaceable(c));
  const replaceable = outgoing.filter(isReplaceable);

  const keptIdentity = new Set(kept.map(identityKey));
  const replaceableIdentity = new Set(replaceable.map(identityKey));
  const touchedParty = new Set(kept.filter(isUserTouched).map(partyKey).filter((k): k is string => k !== null));

  const plan: CheckImportPlan = {
    toSend: [],
    added: [],
    identical: [],
    protectedRows: [],
    removed: [],
    addedTotal: 0,
    removedTotal: 0,
    unlinked: rows.filter((r) => r.supplierId === null).length,
  };

  const fileIdentity = new Set<string>();
  for (const row of rows) {
    const identity = identityKey(row);
    const party = partyKey(row);
    if (keptIdentity.has(identity)) {
      plan.identical.push(row);
    } else if (party !== null && touchedParty.has(party)) {
      plan.protectedRows.push(row);
    } else {
      plan.toSend.push(row);
      fileIdentity.add(identity);
      if (replaceableIdentity.has(identity)) plan.identical.push(row);
      else plan.added.push(row);
    }
  }

  plan.removed = replaceable.filter((c) => !fileIdentity.has(identityKey(c)));
  plan.addedTotal = sumAmounts(plan.added.map((r) => r.amount));
  plan.removedTotal = sumAmounts(plan.removed.map((c) => c.amount));
  return plan;
}
