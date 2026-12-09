/**
 * מפענחי קובצי הספקים: Suppliers.txt ו-Prt_Spk.txt.
 *
 * המבנה נקבע מול הקבצים האמיתיים שנחתו ב-raw (9/12/2026), וכל עמודה שנקראת כאן נבדקה:
 *
 *   Suppliers.txt   13 עמודות.
 *     1  מזהה פנימי של הספק. ייחודי; כל ערך בעמודה 2 של Prt_Spk.txt נמצא כאן.
 *     2  מספר הספק כפי שמוצג בקומקס. ייחודי; נבדק מול ספק שמספרו ידוע מהמערכת הישנה.
 *     3  שם.
 *     4  קבוע (אותו ערך בכל השורות). 5, 10 עד 13 ריקות. 6 אפס או ריק. 7 תאריך
 *        שמשמעותו לא ידועה. 8 ריק כמעט תמיד. 9 אפס. אף אחת מהן לא נקראת.
 *     אין בקובץ אנשי קשר, טלפונים או כתובות דואר.
 *
 *   Prt_Spk.txt     3 עמודות.
 *     1  מזהה פנימי של הפריט (כל הערכים נמצאים ב-Prt.txt).
 *     2  מזהה פנימי של הספק (עמודה 1 ב-Suppliers.txt, לא המספר המוצג).
 *     3  "כן" או רווח. לכל פריט יש בדיוק שורה אחת עם "כן": הספק הראשי שלו.
 *     אין בקובץ מחיר קנייה ואין מק"ט ספק.
 */
import { parseId } from "../text";
import type { ParseResult, ProductSupplierRow, SupplierRow } from "../types";
import { rejectDuplicates, scanLines } from "./scan";

export const SUPPLIERS_COLUMNS = 13;

export function parseSuppliers(text: string): ParseResult<SupplierRow> {
  let widthChecked = false;
  const result = scanLines<SupplierRow>(text, { minFields: 3 }, (line, reject, warn) => {
    const f = (i: number) => line.fields[i] ?? "";
    if (!widthChecked) {
      widthChecked = true;
      if (line.fields.length !== SUPPLIERS_COLUMNS) {
        warn(`בקובץ ${line.fields.length} עמודות והמבנה המתועד הוא ${SUPPLIERS_COLUMNS}. כדאי לבדוק שהעמודות לא זזו`);
      }
    }
    const comaxSupplierId = parseId(f(0));
    if (comaxSupplierId === null || comaxSupplierId <= 0) return reject("מזהה ספק פנימי חסר או אפס");
    const comaxCode = parseId(f(1));
    if (comaxCode === null) return reject("מספר הספק חסר או אינו מספר");
    const name = f(2).trim();
    if (name === "") return reject("לספק אין שם");
    return { lineNo: line.lineNo, comaxSupplierId, comaxCode, name };
  });
  // מזהה או מספר שחוזרים פעמיים הם סימן שסדר העמודות אינו כפי שתועד.
  const byId = rejectDuplicates(result, (row) => row.comaxSupplierId, "מזהה ספק פנימי");
  return rejectDuplicates(byId, (row) => `מספר ${row.comaxCode}`, "ספק עם");
}

export const PRT_SPK_COLUMNS = 3;
const PRIMARY_MARK = "כן";

export function parseProductSuppliers(text: string): ParseResult<ProductSupplierRow> {
  return scanLines<ProductSupplierRow>(text, { minFields: 2 }, (line, reject) => {
    const f = (i: number) => line.fields[i] ?? "";
    const comaxItemId = parseId(f(0));
    if (comaxItemId === null || comaxItemId <= 0) return reject("מזהה פריט חסר או אפס");
    const comaxSupplierId = parseId(f(1));
    if (comaxSupplierId === null || comaxSupplierId <= 0) return reject("מזהה ספק חסר או אינו מספר");
    const mark = f(2).trim();
    if (mark !== "" && mark !== PRIMARY_MARK) return reject(`סימון ספק ראשי לא מוכר: "${mark.slice(0, 20)}"`);
    return { lineNo: line.lineNo, comaxItemId, comaxSupplierId, isPrimary: mark === PRIMARY_MARK };
  });
}
