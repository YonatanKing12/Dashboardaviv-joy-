/**
 * מפענח כרטסת שספק שלח, מקובץ מובנה בלבד (CSV, טאבים או טבלת HTML).
 *
 * כללים:
 *   · עמודות לפי כותרת. במערכת הישנה הסכום היה "המספר הגדול ביותר בשורה", ובקובץ עם
 *     עמודת יתרה מצטברת זה היה היתרה ולא התנועה (מיפוי 02, בעיה 12).
 *   · בלי PDF, בלי תמונות ובלי מודל שפה. במערכת הישנה חזרו כ-180 שורות מתוך 1,000
 *     (מיפוי 02, בעיה 8). פענוח PDF נדחה לגרסה אחרת.
 *   · סימן: חיובי = מגדיל את החוב שלנו לספק (חשבונית). שלילי = מקטין (תשלום, זיכוי).
 *     בכרטסת של ספק העמודה "חובה" היא החוב שלנו אליו, ו"זכות" היא מה ששילמנו.
 *   · כשיש רק עמודת סכום אחת: הסימן שבקובץ קובע. סכום חיובי בשורה שהתיאור שלה הוא
 *     זיכוי, קבלה או תשלום נחשב כמקטין. זה ניחוש, והוא מסומן כך בדיווח.
 *   · שורת "יתרת פתיחה" אינה תנועה: היא נשמרת בנפרד ולא משתתפת בהתאמה.
 *   · יתרת הסגירה של הספק: הערך האחרון בעמודת היתרה, אם יש עמודה כזאת.
 *     אחרת: יתרת הפתיחה ועוד סכום התנועות.
 */
import { parseFileDate, type IsoDate } from "./dates";
import { parseFileAmount, sumAmounts } from "./money";
import { findHeader, textToTable, type HeaderSpec } from "./table-text";

export type StatementRow = {
  id: string;
  line: number;
  date: IsoDate;
  ref: string | null;
  /** עם סימן. חיובי = מגדיל את החוב שלנו. */
  amount: number;
  description: string | null;
};

export type StatementFile = {
  rows: StatementRow[];
  rejected: Array<{ line: number; reason: string; text: string }>;
  openingBalance: number | null;
  closingBalance: number | null;
  /** מאיפה יתרת הסגירה: מעמודת היתרה בקובץ, או מחיבור התנועות. */
  closingFrom: "column" | "sum" | null;
  blocker: string | null;
};

type Column = "date" | "ref" | "debit" | "credit" | "amount" | "balance" | "description";

const HEADERS: HeaderSpec<Column> = {
  date: ["תאריך", "תאריך מסמך", "ת. מסמך", "תאריך אסמכתא", "ת. אסמכתא", "תאריך ערך", "date"],
  ref: ["אסמכתא", "מספר חשבונית", "מס' חשבונית", "חשבונית", "מס' מסמך", "מספר מסמך", "מסמך", "אסמכתא 1", "מספר", "invoice"],
  debit: ["חובה", "debit"],
  credit: ["זכות", "credit"],
  amount: ["סכום", "סכום תנועה", "סכום מסמך", "amount"],
  balance: ["יתרה", "יתרה מצטברת", "balance"],
  description: ["פרטים", "תיאור", "סוג מסמך", "סוג תנועה", "סוג", "description"],
};

const OPENING = /יתרת פתיחה|יתרה קודמת|יתרה מועברת|יתרת פתיחת/;
const TOTALS = /סה"כ|סה״כ|סך הכל|יתרת סגירה|יתרה לסוף/;
const REDUCING = /זיכוי|קבלה|תשלום|העברה|שיק|המחאה/;

export function parseStatementFile(text: string): StatementFile {
  const empty: StatementFile = { rows: [], rejected: [], openingBalance: null, closingBalance: null, closingFrom: null, blocker: null };
  const table = textToTable(text);
  if (!table.ok) return { ...empty, blocker: table.message };

  const header = findHeader(
    table.rows,
    HEADERS,
    (f) => f.date !== undefined && (f.amount !== undefined || f.debit !== undefined || f.credit !== undefined),
  );
  if (!header) {
    return {
      ...empty,
      blocker: "לא נמצאה שורת כותרות של כרטסת. צריך עמודת תאריך, ועמודת סכום או עמודות חובה וזכות.",
    };
  }

  const col = header.columns;
  const split = col.debit !== undefined || col.credit !== undefined;
  const out: StatementFile = { ...empty, rows: [], rejected: [] };
  let lastBalance: number | null = null;

  for (let i = header.rowIndex + 1; i < table.rows.length; i++) {
    const cells = table.rows[i] ?? [];
    const cell = (key: Column) => (col[key] === undefined ? "" : (cells[col[key]] ?? ""));
    const line = i + 1;
    const rowText = cells.filter(Boolean).join(" · ");
    const balance = parseFileAmount(cell("balance"));

    let amount: number | null;
    if (split) {
      const debit = parseFileAmount(cell("debit"));
      const credit = parseFileAmount(cell("credit"));
      amount = debit === null && credit === null ? null : sumAmounts([debit ?? 0, -(credit ?? 0)]);
    } else {
      amount = parseFileAmount(cell("amount"));
      if (amount !== null && amount > 0 && REDUCING.test(cell("description"))) amount = -amount;
    }

    if (OPENING.test(rowText)) {
      out.openingBalance = balance ?? amount ?? out.openingBalance;
      if (balance !== null) lastBalance = balance;
      continue;
    }
    if (TOTALS.test(rowText)) continue;

    const date = parseFileDate(cell("date"));
    if (!date) {
      if (amount !== null && amount !== 0) {
        out.rejected.push({ line, reason: cell("date") === "" ? "חסר תאריך" : `תאריך לא מובן: ${cell("date")}`, text: rowText.slice(0, 120) });
      }
      continue;
    }
    if (amount === null) {
      out.rejected.push({ line, reason: "חסר סכום", text: rowText.slice(0, 120) });
      continue;
    }
    if (balance !== null) lastBalance = balance;
    if (amount === 0) continue;
    out.rows.push({
      id: `t${line}`,
      line,
      date,
      ref: cell("ref") || null,
      amount,
      description: cell("description") || null,
    });
  }

  if (out.rows.length === 0) {
    out.blocker = "לא נמצאו תנועות בקובץ.";
    return out;
  }
  if (col.balance !== undefined && lastBalance !== null) {
    out.closingBalance = lastBalance;
    out.closingFrom = "column";
  } else {
    out.closingBalance = sumAmounts([out.openingBalance ?? 0, ...out.rows.map((r) => r.amount)]);
    out.closingFrom = "sum";
  }
  return out;
}
