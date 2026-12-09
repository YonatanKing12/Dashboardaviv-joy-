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

/** שורת Suppliers.txt ב-13 עמודות: מזהה פנימי, מספר ספק מוצג, שם. השאר כמו בקובץ: קבוע, ריק, אפס, תאריך. */
export function supplierRow(internalId: number | string, code: number | string, name: string) {
  return [internalId, code, name, "2", "", ".0000", "2025-01-07", "", "0", "", "", "", ""];
}

/** שורת Prt_Spk.txt ב-3 עמודות. ספק ראשי מסומן "כן"; אחרת רווח בודד, כמו בקובץ. */
export function prtSpkRow(item: number | string, supplierInternalId: number | string, primary: boolean) {
  return [item, supplierInternalId, primary ? "כן" : " "];
}

/** שורת Prt_ItrotStore ב-9 עמודות: פריט, מחסן, שנה, חודש, יתרה, יתרה כספית, תנועות נטו, ושני קבועים. */
export function stockRow(
  item: number | string,
  store: number | string,
  yearMonth: string,
  qty: string,
  money = ".0000",
  moved = "0.0",
) {
  return [item, store, yearMonth.slice(0, 4), String(Number(yearMonth.slice(5, 7))), qty, money, moved, "0", "2"];
}

/** מזהה פנימי שונה בכוונה מהמספר המוצג. */
export const SUPPLIERS = file(supplierRow(151, 10031, "ספק לדוגמה א"), supplierRow(204, 10058, "ספק לדוגמה ב"));
export const PRT_SPK = file(prtSpkRow(1001, 151, true), prtSpkRow(1001, 204, false), prtSpkRow(1002, 204, true));

/** מספר תעודה כפי שקומקס כותב אותו: מרופד ברווחים לרוחב 30. */
export function paddedDoc(docNumber: number | string): string {
  return String(docNumber).padEnd(30, " ");
}

/** שורת Doc270_Lines ב-11 עמודות: תעודה, שורה, פריט, כמות, מחיר, הנחה, סכום, קבוע, מע"מ, ריק, מזהה פנימי. */
export function receiptLineRow(
  docNumber: number | string,
  lineNo: number | string,
  item: number | string,
  qty: string,
  price: string,
  total: string,
  docId: number | string,
  vat = ".0000",
) {
  return [paddedDoc(docNumber), lineNo, item, qty, price, ".0000", total, "2", vat, "", docId];
}

/** שורת DailyBuy ב-8 עמודות: מחסן, תאריך, פריט, כמות, שווי, ספק (מזהה פנימי; 0 = בלי ספק), קבוע, ריק. */
export function dailyBuyRow(
  store: number | string,
  date: string,
  item: number | string,
  qty: string,
  value: string,
  supplierInternalId: number | string,
) {
  return [store, date, item, qty, value, supplierInternalId, "2", ""];
}

/** שורת HechzerSpk_Header ב-11 עמודות: תעודה, תאריך ושעה, ספק (מזהה פנימי), מחסן, ריק, חמישה סכומים, קבוע. */
export function returnHeaderRow(
  docNumber: number | string,
  date: string,
  supplierInternalId: number | string,
  store: number | string,
  amount = ".0000",
) {
  return [paddedDoc(docNumber), `${date} 14:21:00.000`, supplierInternalId, store, "", amount, ".0000", amount, ".0000", amount, "2"];
}

/** שורת HechzerSpk_Lines ב-9 עמודות. בהחזרה הכמות והסכום שליליים. */
export function returnLineRow(
  docNumber: number | string,
  lineNo: number | string,
  item: number | string,
  qty: string,
  price: string,
  total: string,
) {
  return [paddedDoc(docNumber), lineNo, item, qty, price, ".0000", total, "2", ".0000"];
}

/** שורת Doc470_Header ב-8 עמודות: תעודה, תאריך ושעה, ריק, מחסן מקור, מחסן יעד, סכום, קבוע, מזהה פנימי. */
export function transferHeaderRow(
  docNumber: number | string,
  date: string,
  fromStore: number | string,
  toStore: number | string,
  docId: number | string,
) {
  return [paddedDoc(docNumber), `${date} 09:03:00.000`, "", fromStore, toStore, ".0000", "2", docId];
}

/** שורת Doc470_Lines ב-10 עמודות: תעודה, שורה, פריט, כמות, מחיר, הנחה, סכום, קבוע, מע"מ, מזהה פנימי. */
export function transferLineRow(
  docNumber: number | string,
  lineNo: number | string,
  item: number | string,
  qty: string,
  docId: number | string,
) {
  return [paddedDoc(docNumber), lineNo, item, qty, ".0000", ".0000", ".0000", "2", ".0000", docId];
}

/** שורת PriceListsItems ב-8 עמודות: מחירון, פריט, תאריך הקובץ, מחיר, אותו מחיר שוב, ריק או אפס, ריק או אפס, קבוע. */
export function priceRow(list: number | string, item: number | string, date: string, price: string, second: string = price) {
  return [list, item, date, price, second, "", "0", "2"];
}
