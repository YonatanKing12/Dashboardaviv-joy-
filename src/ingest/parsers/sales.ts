/**
 * מפענחי קובצי המכירות: DailySales, KupaDoc_Header, KupaDoc_Lines.
 *
 * מאיפה המבנה ידוע (כולם מאומתים מול קבצים אמיתיים במערכת הישנה):
 *   DailySales_{date}.txt      parser.ts + types.ts הישנים, COMAX_SFTP_PEEK סעיף 1,
 *                              DASHBOARD_AUTO_SFTP_PLAN_V2 סעיף 3.2. 10 עמודות:
 *                              1 מחסן (מספר פנימי מ-Store.txt), 2 תאריך, 3 פריט,
 *                              4 כמות, 5 סכום. 6 עד 8 מגיעות תמיד 0, 9 ו-10 לא בשימוש.
 *                              סכום הקובץ זהה לדוח "שאילתת מכר" של קומקס (נבדק על
 *                              26/10/2026), כולל החזרות ומכירות שלא עברו בקופה.
 *   KupaDoc_Header_{date}.txt  parser.ts הישן: 1 מסמך, 2 מחסן (אותו מספר פנימי),
 *                              3 תאריך, 6 סכום נטו, 13 סוכן (מזהה פנימי מ-Sochen.txt).
 *   KupaDoc_Lines_{date}.txt   parser.ts הישן: 1 שורה, 2 מסמך, 4 פריט, 5 כמות,
 *                              6 סכום נטו, 8 אחוז הנחה, 9 מחיר מחירון.
 *
 * אין בקבצים האלה עלות או רווח (PLAN_V2 סעיף 3.4). המפענחים לא ממציאים אותם.
 * בניגוד לישן, שורות שליליות (החזרות) נשמרות: הסימן הוא חלק מהנתון.
 */
import { parseComaxDate, parseDecimal, parseId } from "../text";
import type { DailySaleRow, KupaHeaderRow, KupaLineRow, ParseResult } from "../types";
import { rejectDuplicates, scanLines } from "./scan";

export const DAILY_SALES_COLUMNS = 10;

export function parseDailySales(text: string): ParseResult<DailySaleRow> {
  let widthChecked = false;
  const result = scanLines<DailySaleRow>(text, { minFields: 5 }, (line, reject, warn) => {
    const f = (i: number) => line.fields[i] ?? "";
    if (!widthChecked) {
      widthChecked = true;
      if (line.fields.length !== DAILY_SALES_COLUMNS) {
        warn(`בקובץ ${line.fields.length} עמודות והמבנה המתועד הוא ${DAILY_SALES_COLUMNS}. כדאי לבדוק שהעמודות לא זזו`);
      }
    }
    const comaxStoreId = parseId(f(0));
    if (comaxStoreId === null || comaxStoreId <= 0) return reject("מספר מחסן חסר או אפס");
    const saleDate = parseComaxDate(f(1));
    if (saleDate === null) return reject(`תאריך לא תקין: "${f(1).trim().slice(0, 30)}"`);
    const comaxItemId = parseId(f(2));
    if (comaxItemId === null || comaxItemId <= 0) return reject("מזהה פריט חסר או אינו מספר");
    const qty = parseDecimal(f(3));
    if (qty === null) return reject(`כמות אינה מספר: "${f(3).trim().slice(0, 30)}"`);
    const revenue = parseDecimal(f(4));
    if (revenue === null) return reject(`סכום אינו מספר: "${f(4).trim().slice(0, 30)}"`);
    return { lineNo: line.lineNo, comaxStoreId, saleDate, comaxItemId, qty, revenue };
  });
  return result;
}

export const KUPA_HEADER_MIN_COLUMNS = 13;

export function parseKupaHeaders(text: string): ParseResult<KupaHeaderRow> {
  const result = scanLines<KupaHeaderRow>(text, { minFields: KUPA_HEADER_MIN_COLUMNS }, (line, reject, warn) => {
    const f = (i: number) => line.fields[i] ?? "";
    const docId = parseId(f(0));
    if (docId === null || docId <= 0) return reject("מזהה מסמך חסר או אפס");
    const comaxStoreId = parseId(f(1));
    if (comaxStoreId === null || comaxStoreId <= 0) return reject("מספר מחסן חסר או אפס");
    const saleDate = parseComaxDate(f(2));
    if (saleDate === null) return reject(`תאריך לא תקין: "${f(2).trim().slice(0, 30)}"`);
    const agentRaw = f(12).trim();
    let comaxAgentId: number | null = null;
    if (agentRaw !== "" && agentRaw !== "0") {
      comaxAgentId = parseId(agentRaw);
      if (comaxAgentId === null) warn(`מזהה הסוכן אינו מספר ("${agentRaw.slice(0, 20)}"); המסמך נרשם בלי סוכן`);
    }
    return { lineNo: line.lineNo, docId, comaxStoreId, saleDate, netAmount: parseDecimal(f(5)), comaxAgentId };
  });
  return rejectDuplicates(result, (row) => row.docId, "מסמך");
}

export const KUPA_LINES_MIN_COLUMNS = 9;

export function parseKupaLines(text: string): ParseResult<KupaLineRow> {
  const result = scanLines<KupaLineRow>(text, { minFields: KUPA_LINES_MIN_COLUMNS }, (line, reject) => {
    const f = (i: number) => line.fields[i] ?? "";
    const lineId = parseId(f(0));
    if (lineId === null || lineId <= 0) return reject("מזהה שורה חסר או אפס");
    const docId = parseId(f(1));
    if (docId === null || docId <= 0) return reject("מזהה מסמך חסר או אינו מספר");
    const comaxItemId = parseId(f(3));
    if (comaxItemId === null || comaxItemId <= 0) return reject("מזהה פריט חסר או אינו מספר");
    const qty = parseDecimal(f(4));
    if (qty === null) return reject(`כמות אינה מספר: "${f(4).trim().slice(0, 30)}"`);
    const revenue = parseDecimal(f(5));
    if (revenue === null) return reject(`סכום אינו מספר: "${f(5).trim().slice(0, 30)}"`);
    return {
      lineNo: line.lineNo,
      lineId,
      docId,
      comaxItemId,
      qty,
      revenue,
      discountPct: parseDecimal(f(7)),
      listPrice: parseDecimal(f(8)),
    };
  });
  return rejectDuplicates(result, (row) => `${row.docId}/${row.lineId}`, "שורת מסמך");
}
