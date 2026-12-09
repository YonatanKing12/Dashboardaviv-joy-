/**
 * העלאת קבצים: גבול הגודל, זיהוי סוג הקובץ לפי הבתים הראשונים, וטבלה כטקסט.
 *
 * הקובץ טהור (בלי שרת ובלי ספריות), ולכן גם רכיבי לקוח מייבאים ממנו.
 * קריאת אקסל עצמה נעשית בשרת בלבד, ב-`lib/excel.ts`.
 *
 * הגבול כאן קשור ל-`experimental.serverActions.bodySizeLimit` ב-next.config.ts:
 * קובץ עברי של 4MB בקידוד ישן הופך לעד 8MB כשהוא נשלח לשרת כטקסט.
 */

/** הגודל המרבי של קובץ שמעלים למערכת. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const MAX_UPLOAD_LABEL = "4MB";
export const TOO_LARGE_MESSAGE = `הקובץ גדול מדי. הגודל המרבי הוא ${MAX_UPLOAD_LABEL}.`;

export const LEGACY_XLS_MESSAGE =
  "זה קובץ אקסל בפורמט הישן (xls), והמערכת לא קוראת אותו. פותחים את הקובץ באקסל, בוחרים \"שמירה בשם\" בסוג xlsx, ומעלים את הקובץ החדש.";

export type FileKind = "xlsx" | "legacy-xls" | "pdf" | "other";

/**
 * סוג הקובץ לפי הבתים הראשונים, לא לפי הסיומת: קומקס מייצא "xls" שהוא בפועל
 * טבלת HTML, וזה קובץ טקסט ("other") שהמפענחים של המודולים כבר קוראים.
 */
export function sniffFileKind(bytes: Uint8Array): FileKind {
  const [b0, b1, b2, b3] = bytes;
  if (b0 === 0x50 && b1 === 0x4b && b2 === 0x03 && b3 === 0x04) return "xlsx";
  if (b0 === 0xd0 && b1 === 0xcf && b2 === 0x11 && b3 === 0xe0) return "legacy-xls";
  if (b0 === 0x25 && b1 === 0x50 && b2 === 0x44 && b3 === 0x46) return "pdf";
  return "other";
}

/**
 * שורות של תאים לטקסט מופרד בטאבים, הצורה שמפענחי הקבצים של המודולים מקבלים.
 * כל השורות מקבלות אותו מספר תאים, ותא שיש בו מפריד או מירכאות נעטף במירכאות,
 * כך שזיהוי המפריד במפענחים בוחר תמיד בטאב.
 */
export function rowsToTableText(rows: readonly (readonly string[])[]): string {
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  const cell = (value: string) => {
    const flat = value.replace(/[\t\r\n]+/g, " ").trim();
    return /[",;|]/.test(flat) ? `"${flat.replaceAll('"', '""')}"` : flat;
  };
  return rows.map((row) => Array.from({ length: width }, (_, i) => cell(row[i] ?? "")).join("\t")).join("\n");
}

export type FileText = { ok: true; text: string } | { ok: false; message: string };

/** ממיר קובץ xlsx לטבלת טקסט. פעולת שרת של המודול, שמתחילה בשומר ההרשאה שלו. */
export type XlsxConverter = (formData: FormData) => Promise<FileText>;

/**
 * קורא קובץ שהמשתמש בחר כטקסט, בדפדפן. קומקס מייצא לעיתים בקידוד עברית ישן
 * (windows-1255), ולכן מנסים UTF-8 ואם הוא לא תקין עוברים לקידוד הישן.
 * קובץ xlsx נשלח לשרת להמרה (הספרייה לא נטענת בדפדפן) וחוזר כטבלת טקסט.
 */
export async function readFileAsText(file: File, convertXlsx: XlsxConverter): Promise<FileText> {
  if (file.size === 0) return { ok: false, message: "הקובץ ריק." };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, message: TOO_LARGE_MESSAGE };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffFileKind(bytes);
  if (kind === "pdf") return { ok: false, message: "קובץ PDF לא נתמך. צריך קובץ אקסל (xlsx) או CSV." };
  if (kind === "legacy-xls") return { ok: false, message: LEGACY_XLS_MESSAGE };
  if (kind === "xlsx") {
    const formData = new FormData();
    formData.set("file", file);
    try {
      return await convertXlsx(formData);
    } catch {
      return { ok: false, message: "אין חיבור לשרת. בדוק את הרשת ונסה שוב." };
    }
  }
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return { ok: true, text: new TextDecoder("utf-16le").decode(bytes) };
  try {
    return { ok: true, text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    return { ok: true, text: new TextDecoder("windows-1255").decode(bytes) };
  }
}
