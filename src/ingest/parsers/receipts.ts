/**
 * נקודת ההרחבה למפענח תעודות הכניסה. אין כאן מפענח: מבנה העמודות לא ידוע.
 *
 * אילו קבצים: לפי הזמנת העבודה מול קומקס (מאי 2026), תעודות הכניסה הן מסמכי 270,
 * בשני קבצים: Header_270Doc (כותרות) ו-Lines_270Doc (שורות). בשרת נצפה השם
 * Doc270_Lines_{date}.txt; שתי הצורות מזוהות (file-kinds.ts). זה לא אומת מול קובץ.
 * החזרות לספק מגיעות בנפרד: Header_HechzerSpk ו-Lines_HechzerSpk.
 * מסמכי 470 הם תעודות העברה, ואינם שייכים לכאן.
 *
 * מה ידוע על Lines_270Doc (COMAX_SFTP_PEEK סעיף 3, הצצה בקובץ אחד, 11 עמודות):
 * 1 מספר תעודה, 2 מחסן, 3 פריט, 4 כמות, 5 מחיר יחידה, 6 הנחה, 7 סכום, 11 מזהה
 * קשור. הספק ויום הכניסה אינם בקובץ השורות; הם כנראה בקובץ הכותרות, שלא נפתח מעולם.
 *
 * עד שיהיה מפענח, קובץ השורות נוחת ב-raw כפי שהוא ונשמר לתמיד, כך שביום שהמבנה
 * יפוענח אפשר יהיה לטעון את כל מה שנאסף מ-raw.file_lines בלי FTP. קובץ הכותרות
 * וקובצי ההחזרות עוד לא רשומים ב-raw.file_kinds, ולכן עוד לא נוחתים.
 *
 * מה צריך כדי לכתוב את המפענח, ואיך מחברים אותו: README.md בתיקיית src/ingest.
 */
import type { ParseResult } from "../types";

/** שורת תעודת כניסה אחרי פענוח, לפני מיפוי למזהים של core. */
export type ReceiptLineRow = {
  lineNo: number;
  comaxDocType: string; // "270"
  comaxDocId: number; // מה שמזהה תעודה באופן ייחודי בקומקס
  docNumber: string | null; // המספר שמוצג למשתמש, אם שונה מהמזהה
  kind: "receipt" | "supplier_return";
  comaxSupplierCode: number; // מספר הספק בקומקס
  comaxStoreId: number; // לברר: האם זה המספר הפנימי מ-Store.txt כמו במכירות
  receivedOn: string; // יום הכניסה בפועל, לא יום ההקלדה
  supplierRef: string | null;
  docLineNo: number; // מספר שורה יציב בתוך התעודה
  comaxItemId: number;
  qty: number; // חיובי. החזרה מסומנת ב-kind, לא בסימן
  unitCost: number; // עלות נטו ליחידה אחרי הנחות
};

export type ReceiptParser = (text: string) => ParseResult<ReceiptLineRow>;

/**
 * המפענח הרשום. null = אין מפענח, והקובץ נוחת ב-raw בלבד.
 * כשיהיה מפענח: להציב אותו כאן, להעביר את doc270_lines ואת doc270_header ל-handling "parse"
 * ב-file-kinds.ts, ולהוסיף לכותב upsert ל-core.receipts ול-core.receipt_lines.
 */
export const RECEIPT_PARSER: ReceiptParser | null = null;
