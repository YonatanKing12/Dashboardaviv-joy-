/**
 * מפענחי תעודות ההעברה בין מחסנים: Doc470_Header ו-Doc470_Lines.
 *
 * המבנה נקבע מול הקבצים האמיתיים שנחתו ב-raw (5 עד 9/12/2026: 255 תעודות, 3,639 שורות).
 *
 *   Doc470_Header_{date}.txt   8 עמודות, שורה לכל תעודה.
 *     1  מספר התעודה המוצג, מרופד ברווחים.
 *     2  תאריך ושעה. היום זהה לתאריך הקובץ בכל התעודות.
 *     3  ריקה.
 *     4  המחסן שממנו יצאה הסחורה, 5 המחסן שקיבל אותה (מספר פנימי; כל הערכים נמצאים
 *        ב-core.stores.comax_store_id). הכיוון נבדק מול DailyInventory: לכל יום, מחסן,
 *        מחסן שמנגד ופריט, סך התעודות נותן בדיוק את הכמות שם: פלוס במחסן שבעמודה 5,
 *        מינוס במחסן שבעמודה 4 (3,290 מתוך 3,290 צירופים, בחמישה ימים).
 *     6  סכום התעודה.  7  קבוע.  לא נקראות.
 *     8  המזהה הפנימי של התעודה. ייחודי, וזהה לעמודה 10 בשורות שלה.
 *
 *   Doc470_Lines_{date}.txt    10 עמודות, שורה לכל שורת תעודה.
 *     1  מספר התעודה.  2  מספר השורה (ייחודי בתעודה).  3  מזהה פנימי של הפריט.
 *     4  כמות עם סימן. שלילית רק בתעודות מול מחסן איזון הספירות (תיקון ספירה כלפי מטה).
 *     5  מחיר, 7 סכום, 9 מע"מ: מלאים רק בחלק מהשורות (בעיקר העברות מהמרלו"ג). מה
 *        המחיר הזה מייצג לא נבדק, ולכן לא נקרא ולא נכתב כעלות.
 *     6  הנחה (אפס).  8  קבוע.  10  המזהה הפנימי של התעודה.
 *
 * DailyInventory הוא אותן תעודות בדיוק, מסוכמות לפי מחסן ופריט ורשומות פעמיים (פעם
 * לכל צד). אין בו תנועה שאינה בקובצי 470, ואין בקובצי 470 תנועה שאינה בו.
 * תיקוני ספירת מלאי הם תעודות 470 מול מחסן טכני ("איזון ספירות מלאי"); הם אינם העברות,
 * ו-resolve.ts משאיר אותם מחוץ ל-core.transfers.
 */
import { parseComaxDate, parseDecimal, parseId } from "../text";
import type { ParseResult, TransferHeaderRow, TransferLineRow } from "../types";
import { rejectDuplicates, scanLines } from "./scan";

const shown = (value: string) => value.trim().slice(0, 30);

export const TRANSFER_HEADER_COLUMNS = 8;

export function parseTransferHeaders(text: string): ParseResult<TransferHeaderRow> {
  let widthChecked = false;
  const result = scanLines<TransferHeaderRow>(text, { minFields: TRANSFER_HEADER_COLUMNS }, (line, reject, warn) => {
    const f = (i: number) => line.fields[i] ?? "";
    if (!widthChecked) {
      widthChecked = true;
      if (line.fields.length !== TRANSFER_HEADER_COLUMNS) {
        warn(`בקובץ ${line.fields.length} עמודות והמבנה המתועד הוא ${TRANSFER_HEADER_COLUMNS}. כדאי לבדוק שהעמודות לא זזו`);
      }
    }
    const docNumber = parseId(f(0));
    if (docNumber === null || docNumber <= 0) return reject("מספר תעודה חסר או אפס");
    const docDate = parseComaxDate(f(1));
    if (docDate === null) return reject(`תאריך לא תקין: "${shown(f(1))}"`);
    const fromComaxStoreId = parseId(f(3));
    if (fromComaxStoreId === null || fromComaxStoreId <= 0) return reject("מחסן המקור חסר או אפס");
    const toComaxStoreId = parseId(f(4));
    if (toComaxStoreId === null || toComaxStoreId <= 0) return reject("מחסן היעד חסר או אפס");
    const comaxDocId = parseId(f(7));
    if (comaxDocId === null || comaxDocId <= 0) return reject("המזהה הפנימי של התעודה חסר או אפס");
    return { lineNo: line.lineNo, docNumber, docDate, fromComaxStoreId, toComaxStoreId, comaxDocId };
  });
  return rejectDuplicates(result, (row) => row.comaxDocId, "תעודה עם מזהה פנימי");
}

export const TRANSFER_LINES_COLUMNS = 10;

export function parseTransferLines(text: string): ParseResult<TransferLineRow> {
  let widthChecked = false;
  const result = scanLines<TransferLineRow>(text, { minFields: TRANSFER_LINES_COLUMNS }, (line, reject, warn) => {
    const f = (i: number) => line.fields[i] ?? "";
    if (!widthChecked) {
      widthChecked = true;
      if (line.fields.length !== TRANSFER_LINES_COLUMNS) {
        warn(`בקובץ ${line.fields.length} עמודות והמבנה המתועד הוא ${TRANSFER_LINES_COLUMNS}. כדאי לבדוק שהעמודות לא זזו`);
      }
    }
    const docNumber = parseId(f(0));
    if (docNumber === null || docNumber <= 0) return reject("מספר תעודה חסר או אפס");
    const docLineNo = parseId(f(1));
    if (docLineNo === null || docLineNo <= 0) return reject("מספר שורה בתעודה חסר או אפס");
    const comaxItemId = parseId(f(2));
    if (comaxItemId === null || comaxItemId <= 0) return reject("מזהה פריט חסר או אינו מספר");
    const qty = parseDecimal(f(3));
    if (qty === null) return reject(`כמות אינה מספר: "${shown(f(3))}"`);
    const comaxDocId = parseId(f(9));
    if (comaxDocId === null || comaxDocId <= 0) return reject("המזהה הפנימי של התעודה חסר או אפס");
    return { lineNo: line.lineNo, docNumber, docLineNo, comaxItemId, qty, comaxDocId };
  });
  return rejectDuplicates(result, (row) => `${row.comaxDocId}/${row.docLineNo}`, "שורת תעודה");
}
