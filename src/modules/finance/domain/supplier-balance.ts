/**
 * יתרת ספק. ההגדרה היחידה במערכת (ARCHITECTURE סעיף 7).
 *
 * ההגדרה:
 *
 *     יתרה = שיקים פתוחים + תנועות ידניות בחובה − תנועות ידניות בזכות
 *
 *   · שיק פתוח = שיק יוצא לספק, בסטטוס "ממתין", שתאריך הפירעון שלו היום או בעתיד.
 *   · שיק שעבר תאריכו נחשב ששולם, גם אם לא סומן (ARCHITECTURE 6.4; מיפוי 02 סעיף 3.2 כלל 1).
 *   · שיק מבוטל לא נספר בשום מקום (מיפוי 02 סעיף 3.2 כלל 2).
 *   · תנועה ידנית (העברה בנקאית, מזומן, כרטיס אשראי, יתרת פתיחה, זיכוי) משנה את היתרה תמיד.
 *     במערכת הישנה היא לא שינתה, בגלל באג סיווג (מיפוי 02, בעיה 1). יש על זה בדיקה ייעודית.
 *   · חשבוניות, תעודות משלוח ורכש מקומקס מוצגים בכרטסת אבל אינם חלק מהיתרה:
 *     לפי המודל של בעל המערכת (ההערה מ-30/8 בקוד הישן) כל קנייה מכוסה בשיק.
 *   · יתרה חיובית = אנחנו חייבים לספק. שלילית = הספק חייב לנו.
 *   · היתרה נספרת על כל השנים יחד. אין איפוס בתחילת שנה.
 *
 * המסד לא מחשב יתרה. הוא נותן את המרכיבים (app.supplier_balance_components, שורה לספק
 * ולשנה) ואת הכלל "שיק שעבר תאריכו שולם" (העמודה is_settled). כאן רק מחברים ומסבירים.
 *
 * לאישור בעל המערכת: (1) ההגדרה עצמה; (2) ספירה על כל השנים, ולא רק השנה הנוכחית
 * כמו במערכת הישנה.
 */
import { sumAmounts } from "./money";

/** שורה מ-app.supplier_balance_components אחרי המרת סכומים. */
export type BalanceComponents = {
  year: number;
  invoicesDebit: number;
  invoicesCredit: number;
  deliveryNotesNet: number;
  checksPaid: number;
  checksOpen: number;
  manualDebit: number;
  manualCredit: number;
  comaxPurchasesNet: number;
};

export type SupplierBalance = {
  /** המספר האחד. חיובי = אנחנו חייבים. */
  balance: number;
  openChecks: number;
  manualDebit: number;
  manualCredit: number;
  /** מוצג להקשר בלבד. לא חלק מהיתרה. */
  notCounted: { checksPaid: number; invoicesNet: number; purchasesNet: number };
};

export function computeSupplierBalance(components: readonly BalanceComponents[]): SupplierBalance {
  const openChecks = sumAmounts(components.map((c) => c.checksOpen));
  const manualDebit = sumAmounts(components.map((c) => c.manualDebit));
  const manualCredit = sumAmounts(components.map((c) => c.manualCredit));
  return {
    balance: sumAmounts([openChecks, manualDebit, -manualCredit]),
    openChecks,
    manualDebit,
    manualCredit,
    notCounted: {
      checksPaid: sumAmounts(components.map((c) => c.checksPaid)),
      invoicesNet: sumAmounts(components.flatMap((c) => [c.invoicesDebit, -c.invoicesCredit, c.deliveryNotesNet])),
      purchasesNet: sumAmounts(components.map((c) => c.comaxPurchasesNet)),
    },
  };
}

export type BalanceLine = {
  key: "openChecks" | "manualDebit" | "manualCredit";
  label: string;
  /** עם סימן: כמה השורה מוסיפה ליתרה או מורידה ממנה. */
  amount: number;
};

/** ממה היתרה מורכבת, בשפה פשוטה. סכום השורות שווה תמיד ליתרה. שורה של אפס לא מוצגת. */
export function explainBalance(balance: SupplierBalance): BalanceLine[] {
  const lines: BalanceLine[] = [
    { key: "openChecks", label: "שיקים שעוד לא נפרעו", amount: balance.openChecks },
    { key: "manualDebit", label: "חוב שהוספת ידנית", amount: balance.manualDebit },
    { key: "manualCredit", label: "תשלומים וזיכויים שהוספת ידנית", amount: -balance.manualCredit },
  ];
  return lines.filter((line) => line.amount !== 0);
}

/** שורה מ-app.supplier_ledger, במידה שנדרשת כדי לדעת אם היא משנה את היתרה. */
export type LedgerRowForBalance = {
  source: "invoice" | "check" | "manual" | "comax_purchases";
  debit: number;
  credit: number;
  isSettled: boolean | null;
};

/**
 * כמה תנועה אחת בכרטסת משנה את היתרה. 0 = מוצגת, אבל לא נספרת.
 * סכום הפונקציה הזאת על כל תנועות הספק שווה ל-computeSupplierBalance על המרכיבים שלו.
 */
export function ledgerRowEffect(row: LedgerRowForBalance): number {
  if (row.source === "manual") return sumAmounts([row.debit, -row.credit]);
  if (row.source === "check") return row.isSettled === false ? row.credit : 0;
  return 0;
}

/** למה תנועה לא נספרת ביתרה. null כשהיא כן נספרת. */
export function whyNotCounted(row: LedgerRowForBalance): string | null {
  if (row.source === "manual") return null;
  if (row.source === "check") return row.isSettled === false ? null : "שיק שנפרע";
  if (row.source === "invoice") return "חשבונית: מכוסה בשיקים";
  return "רכש מקומקס: מכוסה בשיקים";
}

/** מיון רשימת הספקים: החוב הגדול ראשון, ואחריו לפי שם. */
export function sortByBalance<T extends { balance: number; name: string }>(suppliers: readonly T[]): T[] {
  return [...suppliers].sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name, "he"));
}
