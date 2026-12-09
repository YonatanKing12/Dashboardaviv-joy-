/**
 * מפענח קובץ היתרות: Prt_ItrotStore_{date}.txt. וגם מה שנמצא על DailyInventory.
 *
 * המבנה נקבע מול הקבצים האמיתיים שנחתו ב-raw (9/12/2026). איך כל עמודה נבדקה כתוב לידה.
 *
 *   Prt_ItrotStore_{01.MM.YY}.txt   9 עמודות, שורה לכל פריט ומחסן (הצירוף ייחודי).
 *     1  מזהה פנימי של הפריט. כל הערכים נמצאים ב-Prt.txt.
 *     2  מספר פנימי של המחסן, כמו ב-Store.txt ובקובצי המכירות. כל הערכים נמצאים שם.
 *     3  שנה.  4  חודש. זהים בכל השורות, וזהים לחודש שבשם הקובץ.
 *     5  יתרת הכמות, עם סימן. נבדק: בין קובץ נובמבר לקובץ דצמבר היתרה ירדה בדיוק
 *        בכמות שנמכרה (core.sales_daily) בפריטים שלא עברו בין מחסנים, ובפריטים שעברו
 *        ההפרש שווה למכירות ועוד השינוי בעמודה 7.
 *     6  יתרה כספית מצטברת. אינה שווי המלאי: יש בה ערכים שליליים ליתרה חיובית, וערכים
 *        גדולים ליתרה אפס. לא נקראת.
 *     7  תנועות מצטברות בין מחסנים, נטו (העברות ותיקוני ספירה). הסכום על כל הרשת הוא
 *        אפס, והשינוי בין שני הקבצים תואם את DailyInventory. לא נקראת.
 *     8, 9  קבועים. לא נקראות.
 *
 *     מה הקובץ מייצג: היתרה כפי שהייתה כשקומקס כתב אותו, ולא היתרה בראש החודש.
 *     נבדק: קובץ דצמבר שנמשך ב-9/12 בערב כולל את כל המכירות עד 8/12 ואף אחת מ-9/12.
 *     היום שהיתרה שייכת לו נקבע לכן לפי מועד השינוי של הקובץ בשרת (resolve.ts).
 *     יתרה אפס אינה נכתבת ל-core: core.stock_daily מחזיק רק שורות שהכמות בהן אינה אפס.
 *
 *   DailyInventory_{date}.txt       7 עמודות. אין לו מפענח, כי הוא אינו תמונת מלאי:
 *     1 המחסן שהתנועה נרשמה עליו, 2 המחסן שמנגד, 3 פריט, 4 כמות עם סימן, 5 שווי עם
 *     סימן (אפס כשאין עלות), 6 קבוע, 7 תאריך ושעה. כל תנועה מופיעה פעמיים, פעם לכל
 *     מחסן ובסימן הפוך, ולכן סכום הקובץ אפס. אלה העברות בין מחסנים ותיקוני ספירה
 *     (מול מחסן טכני). הקובץ נוחת ב-raw בלבד.
 */
import { parseDecimal, parseId } from "../text";
import type { ParseResult, StockBalanceRow } from "../types";
import { rejectDuplicates, scanLines } from "./scan";

export const STOCK_BALANCE_COLUMNS = 9;

export function parseStockBalances(text: string): ParseResult<StockBalanceRow> {
  let widthChecked = false;
  const result = scanLines<StockBalanceRow>(text, { minFields: 5 }, (line, reject, warn) => {
    const f = (i: number) => line.fields[i] ?? "";
    if (!widthChecked) {
      widthChecked = true;
      if (line.fields.length !== STOCK_BALANCE_COLUMNS) {
        warn(`בקובץ ${line.fields.length} עמודות והמבנה המתועד הוא ${STOCK_BALANCE_COLUMNS}. כדאי לבדוק שהעמודות לא זזו`);
      }
    }
    const comaxItemId = parseId(f(0));
    if (comaxItemId === null || comaxItemId <= 0) return reject("מזהה פריט חסר או אפס");
    const comaxStoreId = parseId(f(1));
    if (comaxStoreId === null || comaxStoreId <= 0) return reject("מספר מחסן חסר או אינו מספר");
    const year = parseId(f(2));
    const month = parseId(f(3));
    if (year === null || month === null || year < 2015 || month < 1 || month > 12) {
      return reject(`שנה וחודש לא תקינים: "${f(2).trim().slice(0, 10)}" / "${f(3).trim().slice(0, 10)}"`);
    }
    const qty = parseDecimal(f(4));
    if (qty === null) return reject(`יתרה אינה מספר: "${f(4).trim().slice(0, 30)}"`);
    return { lineNo: line.lineNo, comaxItemId, comaxStoreId, year, month, qty };
  });
  return rejectDuplicates(result, (row) => `${row.comaxItemId} במחסן ${row.comaxStoreId}`, "יתרה לפריט");
}
