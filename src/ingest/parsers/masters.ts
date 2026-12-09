/**
 * מפענחי קובצי האב: Prt, Store, Sochen, Departments, PrtGroups.
 *
 * מאיפה המבנה ידוע, ועד כמה:
 *   Prt.txt          מאומת. parser.ts הישן + COMAX_SFTP_PEEK_2026_08_12.md סעיף 4:
 *                    47 או 48 עמודות; 1 מזהה פנימי, 2 קוד/ברקוד, 3 שם, 5 מחלקה, 6 קבוצה.
 *   Sochen.txt       מאומת. parser.ts הישן: 1 מזהה פנימי, 2 מספר מוצג, 3 שם.
 *   Store.txt        חלקי. DASHBOARD_AUTO_SFTP_PLAN_V2 סעיף 3.1 מראה את התוכן (מספר
 *                    פנימי, קוד קומקס, שם) אבל לא את סדר העמודות, והישן מעולם לא כתב
 *                    לו מפענח. ההנחה כאן: 1 מספר פנימי, 2 קוד קומקס, והשם הוא שדה
 *                    הטקסט הראשון אחריהם (כמו ב-Sochen ו-Snif). חובה לאמת מול קובץ אמיתי.
 *   Departments.txt  חלקי. classifier.ts הישן: עמודה 1 היא מזהה המחלקה. עמודת השם לא
 *                    תועדה; נלקח שדה הטקסט הראשון אחרי המזהה.
 *   PrtGroups.txt    חלקי. classifier.ts הישן: עמודה 1 מזהה השורה (זה מה ש-Prt מחזיק),
 *                    עמודה 2 הקוד המוצג. השם: שדה הטקסט הראשון מעמודה 3.
 *
 * Suppliers.txt ו-Prt_Spk.txt מפוענחים ב-parsers/suppliers.ts.
 * Snif.txt נוחת ב-raw בלבד: המבנה ידוע, אבל אין לו יעד (המספר שבקובצי המכירות
 * והמלאי אינו מ-Snif).
 */
import { parseId } from "../text";
import type { AgentRow, DepartmentRow, ParseResult, ProductGroupRow, ProductRow, StoreRow } from "../types";
import { firstTextField, rejectDuplicates, scanLines } from "./scan";

/** מזהה אופציונלי: ריק או 0 הם "אין". ערך שאינו מספר מדווח כאזהרה והשדה נשאר ריק. */
function optionalRef(value: string | undefined, label: string, warn: (reason: string) => void): number | null {
  const v = (value ?? "").trim();
  if (v === "" || v === "0") return null;
  const id = parseId(v);
  if (id === null) {
    warn(`${label} אינו מספר ("${v.slice(0, 20)}"); נשאר ריק`);
    return null;
  }
  return id;
}

export function parseProducts(text: string): ParseResult<ProductRow> {
  const result = scanLines<ProductRow>(text, { minFields: 6 }, (line, reject, warn) => {
    const f = (i: number) => line.fields[i] ?? "";
    const comaxItemId = parseId(f(0));
    if (comaxItemId === null || comaxItemId <= 0) return reject("מזהה פריט חסר או אפס");
    const itemCode = f(1).trim() === "" ? null : f(1).trim();
    let name = f(2).trim();
    if (name === "") {
      name = `פריט ${comaxItemId}`;
      warn("לפריט אין שם בקובץ; נרשם שם זמני");
    }
    return {
      lineNo: line.lineNo,
      comaxItemId,
      itemCode,
      name,
      departmentId: optionalRef(f(4), "מזהה המחלקה", warn),
      groupId: optionalRef(f(5), "מזהה הקבוצה", warn),
    };
  });
  return rejectDuplicates(result, (row) => row.comaxItemId, "מזהה פריט");
}

export function parseAgents(text: string): ParseResult<AgentRow> {
  const result = scanLines<AgentRow>(text, { minFields: 3 }, (line, reject) => {
    const f = (i: number) => line.fields[i] ?? "";
    const comaxAgentId = parseId(f(0));
    if (comaxAgentId === null || comaxAgentId <= 0) return reject("מזהה סוכן חסר או אפס");
    const fullName = f(2).trim();
    if (fullName === "") return reject("לסוכן אין שם");
    const code = f(1).trim();
    return { lineNo: line.lineNo, comaxAgentId, comaxAgentCode: code === "" ? null : code, fullName };
  });
  return rejectDuplicates(result, (row) => row.comaxAgentId, "מזהה סוכן");
}

export function parseStores(text: string): ParseResult<StoreRow> {
  const result = scanLines<StoreRow>(text, { minFields: 3 }, (line, reject) => {
    const f = (i: number) => line.fields[i] ?? "";
    const comaxStoreId = parseId(f(0));
    if (comaxStoreId === null || comaxStoreId <= 0) return reject("מספר מחסן פנימי חסר או אפס");
    const comaxCode = parseId(f(1));
    if (comaxCode === null || comaxCode <= 0) return reject("קוד קומקס של המחסן חסר או אינו מספר");
    const name = firstTextField(line.fields, 2);
    if (name === null) return reject("לא נמצא שם מחסן בשורה");
    return { lineNo: line.lineNo, comaxStoreId, comaxCode, name };
  });
  // מספר פנימי או קוד שחוזרים פעמיים הם סימן שסדר העמודות אינו כפי שהונח.
  const byId = rejectDuplicates(result, (row) => row.comaxStoreId, "מספר מחסן פנימי");
  return rejectDuplicates(byId, (row) => `קוד ${row.comaxCode}`, "מחסן עם");
}

export function parseDepartments(text: string): ParseResult<DepartmentRow> {
  const result = scanLines<DepartmentRow>(text, { minFields: 2 }, (line, reject) => {
    const comaxId = parseId(line.fields[0]);
    if (comaxId === null || comaxId <= 0) return reject("מזהה מחלקה חסר או אפס");
    const name = firstTextField(line.fields, 1);
    if (name === null) return reject("לא נמצא שם מחלקה בשורה");
    return { lineNo: line.lineNo, comaxId, name };
  });
  return rejectDuplicates(result, (row) => row.comaxId, "מזהה מחלקה");
}

export function parseProductGroups(text: string): ParseResult<ProductGroupRow> {
  const result = scanLines<ProductGroupRow>(text, { minFields: 3 }, (line, reject) => {
    const f = (i: number) => line.fields[i] ?? "";
    const comaxId = parseId(f(0));
    if (comaxId === null || comaxId <= 0) return reject("מזהה קבוצה חסר או אפס");
    const name = firstTextField(line.fields, 2);
    if (name === null) return reject("לא נמצא שם קבוצה בשורה");
    const code = f(1).trim();
    return { lineNo: line.lineNo, comaxId, displayCode: code === "" ? null : code, name };
  });
  return rejectDuplicates(result, (row) => row.comaxId, "מזהה קבוצה");
}
