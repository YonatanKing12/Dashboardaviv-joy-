/**
 * דוגמאות קטנות לבדיקות, בנויות לפי המבנה המתועד של כל קובץ.
 * כל הערכים מומצאים: אין כאן שם, מזהה או סכום אמיתי.
 */

/** בונה קובץ כמו של קומקס: שדות מופרדים בטאב, שורות ב-CRLF. */
export function file(...rows: (string | number)[][]): string {
  return rows.map((r) => r.join("\t")).join("\r\n") + "\r\n";
}

/** שורת Prt.txt ב-47 עמודות. רק 1, 2, 3, 5, 6 מפוענחות. */
export function prtRow(id: number | string, code: string, name: string, dept: number | string, group: number | string) {
  const row: (string | number)[] = new Array<string | number>(47).fill("0");
  row[0] = id;
  row[1] = code;
  row[2] = name;
  row[3] = "";
  row[4] = dept;
  row[5] = group;
  row[14] = "2026-01-15";
  return row;
}

/** שורת DailySales ב-10 עמודות. */
export function salesRow(store: number | string, date: string, item: number | string, qty: string, amount: string) {
  return [store, date, item, qty, amount, ".00", ".00", ".00", "2", "900001"];
}

/** שורת KupaDoc_Header ב-14 עמודות. */
export function headerRow(doc: number | string, store: number | string, date: string, net: string, agent: number | string) {
  const row: (string | number)[] = new Array<string | number>(14).fill("");
  row[0] = doc;
  row[1] = store;
  row[2] = date;
  row[5] = net;
  row[12] = agent;
  return row;
}

/** שורת KupaDoc_Lines ב-10 עמודות. */
export function lineRow(
  line: number | string,
  doc: number | string,
  item: number | string,
  qty: string,
  net: string,
  discount = ".00",
  list = "",
) {
  return [line, doc, "1", item, qty, net, "", discount, list === "" ? net : list, ""];
}

export const DEPARTMENTS = file([2, "מחלקה א"], [3, "מחלקה ב"]);
export const PRT_GROUPS = file([147, 201, "קבוצה א"], [161, 215, "קבוצה ב"]);
export const PRT = file(
  prtRow(1001, "7290000000011", "מוצר לדוגמה 1", 2, 147),
  prtRow(1002, "7290000000028", "מוצר לדוגמה 2", 3, 161),
  prtRow(1003, "777777777", "פריט חשבונאי לדוגמה", 0, 0),
);
/** מספר פנימי, קוד קומקס, שם. המספר הפנימי שונה בכוונה מהקוד. */
export const STORE = file([3, 1, "סניף א"], [12, 5, "סניף ב"], [16, 100, "מחסן אונליין לדוגמה"]);
export const SOCHEN = file([501, "45", "עובד 1"], [502, "26", "עובד 2"]);
/** Snif.txt: מספור אחר לגמרי. המספר 3 כאן הוא סניף אחר מהמחסן 3 שב-Store.txt. */
export const SNIF = file([3, "", "סניף ב"], [4, "", "סניף ג"]);
