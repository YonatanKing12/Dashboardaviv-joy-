/**
 * מפענח קובץ השיקים של קומקס.
 *
 * כללים:
 *   · עמודות מזוהות לפי הכותרת, לא לפי המיקום. במערכת הישנה מייבא אחד קרא את הסכום
 *     מעמודה 4 תמיד, ובקובץ של שש עמודות זו עמודת מספר התשלום: כך נוצרו סכומים של
 *     מיליארדים (מיפוי 02, בעיה 4). קובץ בלי כותרות מזוהות נדחה כולו.
 *   · שני המבנים המוכרים (מיפוי 02 סעיף 3.5): חמש עמודות [מס' ספק, שם, פירעון, מס' שיק, סכום]
 *     ושש עמודות [שם, מס' ספק, פירעון, מס' שיק, פ. תשלום, סכום]. שניהם נקראים באותו קוד.
 *   · שורה תקינה: תאריך פירעון, מספר שיק, מוטב (שם או מספר ספק), וסכום גדול מאפס
 *     ועד 10,000,000 ₪ (אותה תקרה כמו במסד, app.checks.amount).
 *   · בדיקות על הקובץ כולו, נשמרו מהמערכת הישנה כי נולדו מתקלות אמיתיות:
 *     חציון סכומים מעל 1,000,000 ₪ = עמודה שגויה, לא שומרים;
 *     פחות מ-95% מהשורות תקינות = לא שומרים. הייבוא מחליף את כל השיקים המיובאים,
 *     ולכן קובץ שנקרא חלקית היה מוחק שיקים אמיתיים.
 *   · שם הבנק נקרא אם יש בקובץ עמודה כזאת ("בנק", "שם בנק"). בשני המבנים המוכרים אין.
 *   · שורה בלי תאריך ובלי מספר שיק (כותרת משנה, שורת סיכום) אינה שורת שיק ולא נספרת.
 */
import { parseFileDate, type IsoDate } from "./dates";
import { parseFileAmount } from "./money";
import { findHeader, textToTable, type HeaderSpec } from "./table-text";

export const MAX_CHECK_AMOUNT = 10_000_000;
export const MAX_PLAUSIBLE_MEDIAN = 1_000_000;
export const MIN_VALID_SHARE = 0.95;

export type ParsedCheckRow = {
  /** מספר השורה בקובץ, מ-1. */
  line: number;
  supplierCode: number | null;
  partyName: string | null;
  amount: number;
  dueDate: IsoDate;
  issueDate: IsoDate | null;
  checkNumber: string;
  paymentNumber: string | null;
  /** שם הבנק, כשיש בקובץ עמודה כזאת. */
  bankName: string | null;
};

export type RejectedRow = { line: number; reason: string; text: string };

export type ChecksFile = {
  rows: ParsedCheckRow[];
  rejected: RejectedRow[];
  /** כשיש חסם, שום דבר לא נשמר. ההודעה מסבירה למה. */
  blocker: string | null;
};

type Column = "dueDate" | "checkNumber" | "amount" | "supplierName" | "supplierCode" | "paymentNumber" | "issueDate" | "bankName";

const HEADERS: HeaderSpec<Column> = {
  dueDate: ["ת. פרעון", "תאריך פרעון", "ת פרעון", "פרעון", "מועד פרעון"],
  checkNumber: ["מספר שיק", "מס' שיק", "מס שיק", "שיק"],
  amount: ["סכום", "סכום שיק", "סכום השיק", "סכום בשח"],
  supplierName: ["שם ספק", "שם", "שם מוטב", "שם המוטב", "מוטב", "ספק"],
  supplierCode: ["מס' ספק", "מספר ספק", "קוד ספק", "מס ספק"],
  paymentNumber: ["פ. תשלום", "פקודת תשלום", "מס' תשלום", "מספר תשלום"],
  issueDate: ["תאריך", "ת. הוצאה", "תאריך הוצאה", "ת. רישום"],
  bankName: ["שם בנק", "שם הבנק", "בנק"],
};

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? (sorted[mid] ?? 0) : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

export function parseChecksFile(text: string): ChecksFile {
  const table = textToTable(text);
  if (!table.ok) return { rows: [], rejected: [], blocker: table.message };

  const header = findHeader(table.rows, HEADERS, (f) =>
    f.dueDate !== undefined &&
    f.checkNumber !== undefined &&
    f.amount !== undefined &&
    (f.supplierName !== undefined || f.supplierCode !== undefined),
  );
  if (!header) {
    return {
      rows: [],
      rejected: [],
      blocker:
        "לא נמצאה שורת כותרות של קובץ שיקים. צריך לפחות את העמודות: תאריך פירעון, מספר שיק, סכום, ושם ספק או מספר ספק.",
    };
  }

  const col = header.columns;
  const rows: ParsedCheckRow[] = [];
  const rejected: RejectedRow[] = [];
  const seen = new Set<string>();

  for (let i = header.rowIndex + 1; i < table.rows.length; i++) {
    const cells = table.rows[i] ?? [];
    const cell = (key: Column) => (col[key] === undefined ? "" : (cells[col[key]] ?? ""));
    const dueText = cell("dueDate");
    const numberText = cell("checkNumber");
    if (dueText === "" && numberText === "") continue;

    const line = i + 1;
    const reject = (reason: string) => rejected.push({ line, reason, text: cells.filter(Boolean).join(" · ").slice(0, 120) });

    const dueDate = parseFileDate(dueText);
    if (!dueDate) {
      reject(dueText === "" ? "חסר תאריך פירעון" : `תאריך פירעון לא מובן: ${dueText}`);
      continue;
    }
    const checkNumber = numberText.replace(/\s+/g, "");
    if (checkNumber === "") {
      reject("חסר מספר שיק");
      continue;
    }
    const amountText = cell("amount");
    const amount = parseFileAmount(amountText);
    if (amount === null) {
      reject(amountText === "" ? "חסר סכום" : `הסכום אינו מספר: ${amountText}`);
      continue;
    }
    if (amount <= 0) {
      reject("סכום אפס או שלילי");
      continue;
    }
    if (amount > MAX_CHECK_AMOUNT) {
      reject("סכום לא סביר: מעל 10 מיליון ₪");
      continue;
    }
    const partyName = cell("supplierName") || null;
    const codeText = cell("supplierCode").replace(/\s+/g, "");
    const supplierCode = /^\d{1,9}$/.test(codeText) ? Number(codeText) : null;
    if (!partyName && supplierCode === null) {
      reject("חסר שם ספק");
      continue;
    }
    const key = `${checkNumber}|${amount}|${dueDate}|${supplierCode ?? partyName}`;
    if (seen.has(key)) {
      reject("השורה מופיעה פעמיים בקובץ");
      continue;
    }
    seen.add(key);
    rows.push({
      line,
      supplierCode,
      partyName,
      amount,
      dueDate,
      issueDate: parseFileDate(cell("issueDate")),
      checkNumber,
      paymentNumber: cell("paymentNumber") || null,
      bankName: cell("bankName").trim().slice(0, 200) || null,
    });
  }

  let blocker: string | null = null;
  const total = rows.length + rejected.length;
  if (rows.length === 0) {
    blocker = total === 0 ? "לא נמצאו שורות של שיקים מתחת לכותרות." : "אף שורה בקובץ לא נקראה כשיק תקין.";
  } else if (median(rows.map((r) => r.amount)) > MAX_PLAUSIBLE_MEDIAN) {
    blocker = "הסכומים בקובץ גבוהים מדי: חצי מהשיקים מעל מיליון ₪. נראה שעמודת הסכום בקובץ אינה העמודה הנכונה.";
  } else if (rows.length / total < MIN_VALID_SHARE) {
    blocker = `רק ${rows.length} מתוך ${total} שורות נקראו. ייבוא מחליף את כל השיקים המיובאים, ולכן קובץ שנקרא חלקית לא נשמר. בדוק את השורות שנדחו ותקן את הקובץ.`;
  }
  return { rows, rejected, blocker };
}
