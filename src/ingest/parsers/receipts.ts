/**
 * מפענחי הקבצים של תעודות הכניסה וההחזרות לספק:
 * Doc270_Lines, DailyBuy, HechzerSpk_Header, HechzerSpk_Lines.
 *
 * המבנה נקבע מול הקבצים האמיתיים שנחתו ב-raw (6 עד 9/12/2026: 33 תעודות כניסה ב-114
 * שורות, 5 תעודות החזרה, 133 שורות DailyBuy). ליד כל עמודה: איך היא נבדקה.
 *
 *   Doc270_Lines_{date}.txt   11 עמודות, שורה לכל שורת תעודת כניסה.
 *     1  מספר התעודה המוצג, מרופד ברווחים. ייחודי לתעודה.
 *     2  מספר השורה בתעודה. נבדק: בכל תעודה המספרים רצופים מ-1 וייחודיים.
 *     3  מזהה פנימי של הפריט. כל הערכים נמצאים ב-core.products.comax_item_id.
 *     4  כמות. חיובית בכל השורות שנצפו.
 *     5  מחיר יחידה כפי שהוקלד. לא נקרא: בשורה שיש בה מע"מ (עמודה 9) הוא כולל מע"מ.
 *     6  הנחה. אפס בכל השורות שנצפו. לא נקראת.
 *     7  סכום השורה נטו. נבדק: שווה לכמות × מחיר בכל השורות שבהן עמודה 9 אפס, ובשורה
 *        היחידה שיש בה מע"מ שווה לכמות × מחיר פחות המע"מ. שווה גם לשווי ב-DailyBuy.
 *        עלות היחידה שנכתבת היא עמודה 7 חלקי הכמות.
 *     8  קבוע.  9  סכום המע"מ של השורה (אפס כמעט תמיד).  10  ריקה.
 *     11 המזהה הפנימי של התעודה. ייחודי לתעודה, ומאותה סדרה כמו המזהה שבקובצי 470.
 *     אין בקובץ מחסן, ספק או תאריך, וקובץ כותרות (Doc270_Header) לא הגיע מעולם. המחסן
 *     והספק של תעודה נגזרים מ-DailyBuy של אותו יום (resolve.ts); התאריך הוא תאריך הקובץ.
 *
 *   DailyBuy_{date}.txt       8 עמודות, שורה לכל מחסן ופריט (הצירוף ייחודי ביום).
 *     1  מספר פנימי של המחסן. כל הערכים נמצאים ב-core.stores.comax_store_id.
 *     2  תאריך. זהה לתאריך הקובץ בכל השורות.
 *     3  מזהה פנימי של הפריט.
 *     4  כמות עם סימן, 5 שווי עם סימן. נבדק: לכל שורה שיש בה ספק, הכמות והשווי שווים
 *        בדיוק לסך שורות ה-270 של אותו פריט באותו יום ועוד שורות ההחזרה לספק (114 מתוך
 *        114 צירופים). כלומר הקובץ הוא סיכום יומי של הכניסות נטו, לא מקור נוסף.
 *     6  מזהה פנימי של הספק (עמודה 1 ב-Suppliers.txt, לא המספר המוצג). 0 = שורה בלי
 *        ספק ובלי שווי: כניסה שאינה תעודת 270 ואינה החזרה. מה הן, לא ידוע; לא נכתבות.
 *     7  קבוע.  8  ריקה.
 *
 *   HechzerSpk_Header_{date}.txt   11 עמודות, שורה לכל תעודת החזרה לספק.
 *     1  מספר התעודה, מרופד.  2  תאריך ושעה (היום של הקובץ בכל התעודות שנצפו).
 *     3  מזהה פנימי של הספק. נבדק מול Suppliers.txt ומול הספק שב-DailyBuy.
 *     4  מספר פנימי של המחסן. נבדק מול המחסן שב-DailyBuy לאותו פריט.
 *     5  ריק או 999999999 (בזוג תעודות שמבטלות זו את זו). משמעות לא ידועה; לא נקראת.
 *     6 עד 10  סכומים.  11  קבוע. לא נקראות.
 *
 *   HechzerSpk_Lines_{date}.txt    9 עמודות: כמו Doc270_Lines בלי שתי האחרונות.
 *     1 תעודה, 2 שורה, 3 פריט, 4 כמות (שלילית בהחזרה), 5 מחיר, 6 הנחה, 7 סכום (שלילי),
 *     8 קבוע, 9 מע"מ. נצפו 5 שורות בלבד; אחת מהן בכמות חיובית, בתעודה שמבטלת החזרה.
 */
import { parseComaxDate, parseDecimal, parseId } from "../text";
import type {
  DailyBuyRow,
  ParseResult,
  ReceiptLineRow,
  SupplierReturnHeaderRow,
  SupplierReturnLineRow,
} from "../types";
import { rejectDuplicates, scanLines, type Warn } from "./scan";

function widthCheck(expected: number): (fields: readonly string[], warn: Warn) => void {
  let checked = false;
  return (fields, warn) => {
    if (checked) return;
    checked = true;
    if (fields.length !== expected) {
      warn(`בקובץ ${fields.length} עמודות והמבנה המתועד הוא ${expected}. כדאי לבדוק שהעמודות לא זזו`);
    }
  };
}

const shown = (value: string) => value.trim().slice(0, 30);

export const RECEIPT_LINES_COLUMNS = 11;

export function parseReceiptLines(text: string): ParseResult<ReceiptLineRow> {
  const check = widthCheck(RECEIPT_LINES_COLUMNS);
  const result = scanLines<ReceiptLineRow>(text, { minFields: RECEIPT_LINES_COLUMNS }, (line, reject, warn) => {
    const f = (i: number) => line.fields[i] ?? "";
    check(line.fields, warn);
    const docNumber = parseId(f(0));
    if (docNumber === null || docNumber <= 0) return reject("מספר תעודה חסר או אפס");
    const docLineNo = parseId(f(1));
    if (docLineNo === null || docLineNo <= 0) return reject("מספר שורה בתעודה חסר או אפס");
    const comaxItemId = parseId(f(2));
    if (comaxItemId === null || comaxItemId <= 0) return reject("מזהה פריט חסר או אינו מספר");
    const qty = parseDecimal(f(3));
    if (qty === null) return reject(`כמות אינה מספר: "${shown(f(3))}"`);
    const lineTotal = parseDecimal(f(6));
    if (lineTotal === null) return reject(`סכום השורה אינו מספר: "${shown(f(6))}"`);
    const comaxDocId = parseId(f(10));
    if (comaxDocId === null || comaxDocId <= 0) return reject("המזהה הפנימי של התעודה חסר או אפס");
    return { lineNo: line.lineNo, docNumber, docLineNo, comaxItemId, qty, lineTotal, comaxDocId };
  });
  return rejectDuplicates(result, (row) => `${row.docNumber}/${row.docLineNo}`, "שורת תעודה");
}

export const DAILY_BUY_COLUMNS = 8;

export function parseDailyBuy(text: string): ParseResult<DailyBuyRow> {
  const check = widthCheck(DAILY_BUY_COLUMNS);
  const result = scanLines<DailyBuyRow>(text, { minFields: 6 }, (line, reject, warn) => {
    const f = (i: number) => line.fields[i] ?? "";
    check(line.fields, warn);
    const comaxStoreId = parseId(f(0));
    if (comaxStoreId === null || comaxStoreId <= 0) return reject("מספר מחסן חסר או אפס");
    const buyDate = parseComaxDate(f(1));
    if (buyDate === null) return reject(`תאריך לא תקין: "${shown(f(1))}"`);
    const comaxItemId = parseId(f(2));
    if (comaxItemId === null || comaxItemId <= 0) return reject("מזהה פריט חסר או אינו מספר");
    const qty = parseDecimal(f(3));
    if (qty === null) return reject(`כמות אינה מספר: "${shown(f(3))}"`);
    const value = parseDecimal(f(4));
    if (value === null) return reject(`שווי אינו מספר: "${shown(f(4))}"`);
    const comaxSupplierId = parseId(f(5));
    if (comaxSupplierId === null) return reject(`מזהה הספק אינו מספר: "${shown(f(5))}"`);
    return { lineNo: line.lineNo, comaxStoreId, buyDate, comaxItemId, qty, value, comaxSupplierId };
  });
  return rejectDuplicates(result, (row) => `${row.comaxItemId} במחסן ${row.comaxStoreId}`, "קנייה של פריט");
}

export const SUPPLIER_RETURN_HEADER_COLUMNS = 11;

export function parseSupplierReturnHeaders(text: string): ParseResult<SupplierReturnHeaderRow> {
  const check = widthCheck(SUPPLIER_RETURN_HEADER_COLUMNS);
  const result = scanLines<SupplierReturnHeaderRow>(text, { minFields: 4 }, (line, reject, warn) => {
    const f = (i: number) => line.fields[i] ?? "";
    check(line.fields, warn);
    const docNumber = parseId(f(0));
    if (docNumber === null || docNumber <= 0) return reject("מספר תעודה חסר או אפס");
    const docDate = parseComaxDate(f(1));
    if (docDate === null) return reject(`תאריך לא תקין: "${shown(f(1))}"`);
    const comaxSupplierId = parseId(f(2));
    if (comaxSupplierId === null || comaxSupplierId <= 0) return reject("מזהה הספק חסר או אפס");
    const comaxStoreId = parseId(f(3));
    if (comaxStoreId === null || comaxStoreId <= 0) return reject("מספר מחסן חסר או אפס");
    return { lineNo: line.lineNo, docNumber, docDate, comaxSupplierId, comaxStoreId };
  });
  return rejectDuplicates(result, (row) => row.docNumber, "תעודה");
}

export const SUPPLIER_RETURN_LINES_COLUMNS = 9;

export function parseSupplierReturnLines(text: string): ParseResult<SupplierReturnLineRow> {
  const check = widthCheck(SUPPLIER_RETURN_LINES_COLUMNS);
  const result = scanLines<SupplierReturnLineRow>(text, { minFields: 7 }, (line, reject, warn) => {
    const f = (i: number) => line.fields[i] ?? "";
    check(line.fields, warn);
    const docNumber = parseId(f(0));
    if (docNumber === null || docNumber <= 0) return reject("מספר תעודה חסר או אפס");
    const docLineNo = parseId(f(1));
    if (docLineNo === null || docLineNo <= 0) return reject("מספר שורה בתעודה חסר או אפס");
    const comaxItemId = parseId(f(2));
    if (comaxItemId === null || comaxItemId <= 0) return reject("מזהה פריט חסר או אינו מספר");
    const qty = parseDecimal(f(3));
    if (qty === null) return reject(`כמות אינה מספר: "${shown(f(3))}"`);
    const lineTotal = parseDecimal(f(6));
    if (lineTotal === null) return reject(`סכום השורה אינו מספר: "${shown(f(6))}"`);
    return { lineNo: line.lineNo, docNumber, docLineNo, comaxItemId, qty, lineTotal };
  });
  return rejectDuplicates(result, (row) => `${row.docNumber}/${row.docLineNo}`, "שורת תעודה");
}
