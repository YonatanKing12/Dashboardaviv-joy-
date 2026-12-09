/**
 * אקסל: המקום היחיד במערכת שקורא וכותב קובצי xlsx (ARCHITECTURE סעיף 3: exceljs).
 *
 * קריאה: הגיליון הראשון של קובץ xlsx, כשורות של טקסט. תאריך חוזר כיום/חודש/שנה ומספר
 * בלי מפריד אלפים, שתי צורות שמפענחי הקבצים של המודולים כבר קוראים.
 * כתיבה: טבלה אחת (כותרות ושורות) לגיליון מימין לשמאל, עם עמודות מספר, סכום ותאריך.
 *
 * קובץ xls ישן (בינארי) לא נקרא: הספרייה לא תומכת בו. הוא מזוהה לפי הבתים הראשונים
 * ומוחזרת הודעה שמבקשת לשמור כ-xlsx. "xls" שהוא בפועל טבלת HTML הוא קובץ טקסט,
 * והמודולים קוראים אותו בעצמם.
 *
 * שרת בלבד: הספרייה כבדה ולא נשלחת לדפדפן.
 */
import "server-only";

import ExcelJS from "exceljs";
import { LEGACY_XLS_MESSAGE, MAX_UPLOAD_BYTES, TOO_LARGE_MESSAGE, rowsToTableText, sniffFileKind, type FileText } from "./upload";

/** מעבר לזה הגיליון אינו קובץ שיקים, כרטסת או דוח מלאי. */
const MAX_ROWS = 50_000;
const MAX_COLUMNS = 200;
/** אורך הטקסט המרבי אחרי ההמרה, כדי שקובץ דחוס קטן לא יתנפח בלי גבול. */
const MAX_TEXT_CHARS = 3_000_000;

export type XlsxRows = { ok: true; rows: string[][] } | { ok: false; message: string };

const pad = (n: number) => String(n).padStart(2, "0");

/** מספר כפי שהוא, בלי זנב של נקודה צפה (0.1 + 0.2). */
function numberText(value: number): string {
  if (!Number.isFinite(value)) return "";
  return String(Number(value.toPrecision(15)));
}

/** תאריך של אקסל הוא יום בלי אזור זמן; הספרייה מחזירה אותו כחצות UTC. */
function dateText(value: Date): string {
  if (Number.isNaN(value.getTime())) return "";
  return `${pad(value.getUTCDate())}/${pad(value.getUTCMonth() + 1)}/${value.getUTCFullYear()}`;
}

function valueText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number") return numberText(value);
  if (typeof value === "boolean") return value ? "כן" : "לא";
  if (value instanceof Date) return dateText(value);
  if (typeof value === "object") {
    // נוסחה: התוצאה שאקסל שמר. קישור: הטקסט שמוצג. טקסט מעוצב: כל החלקים ברצף.
    if ("result" in value) return valueText(value.result as ExcelJS.CellValue);
    if ("richText" in value) return value.richText.map((part) => part.text).join("");
    if ("text" in value) return valueText(value.text as ExcelJS.CellValue);
    if ("error" in value) return "";
  }
  return "";
}

/** הגיליון הראשון של קובץ xlsx כשורות של טקסט. שורות ריקות לגמרי מדולגות. */
export async function readXlsxRows(data: Uint8Array): Promise<XlsxRows> {
  if (data.length === 0) return { ok: false, message: "הקובץ ריק." };
  if (data.length > MAX_UPLOAD_BYTES) return { ok: false, message: TOO_LARGE_MESSAGE };
  const kind = sniffFileKind(data);
  if (kind === "legacy-xls") return { ok: false, message: LEGACY_XLS_MESSAGE };
  if (kind !== "xlsx") return { ok: false, message: "זה לא קובץ אקסל (xlsx)." };

  const workbook = new ExcelJS.Workbook();
  try {
    // exceljs מצפה ל-ArrayBuffer; מעתיקים כדי לא להעביר חלון לתוך מאגר גדול יותר.
    await workbook.xlsx.load(data.slice().buffer);
  } catch {
    return { ok: false, message: "לא הצלחנו לפתוח את קובץ האקסל. ייתכן שהוא פגום או מוגן בסיסמה. אפשר לשמור אותו מחדש כ-xlsx או כ-CSV." };
  }
  const sheet = workbook.worksheets[0];
  if (!sheet) return { ok: false, message: "בקובץ האקסל אין גיליונות." };
  if (sheet.actualRowCount > MAX_ROWS) return { ok: false, message: "בגיליון יש יותר מדי שורות. האם נבחר הקובץ הנכון?" };

  const rows: string[][] = [];
  sheet.eachRow({ includeEmpty: false }, (row) => {
    const width = Math.min(row.cellCount, MAX_COLUMNS);
    const cells: string[] = [];
    for (let c = 1; c <= width; c++) {
      const cell = row.getCell(c);
      // תא ממוזג: הערך שייך לתא הראשון בלבד, אחרת הוא חוזר בכל עמודה.
      const repeated = cell.isMerged && cell.master.address !== cell.address;
      cells.push(repeated ? "" : valueText(cell.value).replace(/\s+/g, " ").trim());
    }
    while (cells.length > 0 && cells[cells.length - 1] === "") cells.pop();
    if (cells.length > 0) rows.push(cells);
  });
  if (rows.length === 0) return { ok: false, message: "בגיליון הראשון של הקובץ אין שורות." };
  return { ok: true, rows };
}

/**
 * קובץ xlsx שהגיע מטופס, כטבלת טקסט מופרדת בטאבים: הצורה שמפענחי הקבצים של המודולים
 * מקבלים. פעולת השרת של המודול קוראת לזה אחרי שומר ההרשאה שלה.
 */
export async function xlsxUploadToTableText(file: unknown): Promise<FileText> {
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "צריך לבחור קובץ." };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, message: TOO_LARGE_MESSAGE };
  return xlsxBytesToTableText(new Uint8Array(await file.arrayBuffer()));
}

export async function xlsxBytesToTableText(data: Uint8Array): Promise<FileText> {
  const read = await readXlsxRows(data);
  if (!read.ok) return read;
  const text = rowsToTableText(read.rows);
  if (text.length > MAX_TEXT_CHARS) return { ok: false, message: TOO_LARGE_MESSAGE };
  return { ok: true, text };
}

// ───────────────────────── כתיבה ─────────────────────────

export type XlsxColumnKind = "text" | "number" | "money" | "date";

export type XlsxColumn = {
  header: string;
  /** text כברירת מחדל. money: שתי ספרות אחרי הנקודה. date: ערך של YYYY-MM-DD או Date. */
  kind?: XlsxColumnKind;
  /** רוחב העמודה בתווים. בלי זה נקבע לפי התוכן. */
  width?: number;
};

export type XlsxCell = string | number | Date | null | undefined;

export type XlsxTable = {
  sheetName: string;
  columns: readonly XlsxColumn[];
  rows: readonly (readonly XlsxCell[])[];
  /** שורות טקסט מעל הכותרות: שם הדוח, תאריך, הערה. */
  title?: readonly string[];
  /** שורת סיכום מודגשת בסוף הטבלה. */
  footer?: readonly XlsxCell[];
};

const NUMBER_FORMATS: Record<XlsxColumnKind, string | undefined> = {
  text: undefined,
  number: "#,##0.##",
  money: "#,##0.00",
  date: "dd/mm/yyyy",
};

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})/;

function toCellValue(value: XlsxCell, kind: XlsxColumnKind): ExcelJS.CellValue {
  if (value === null || value === undefined || value === "") return null;
  if (kind === "date") {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
    const match = typeof value === "string" ? ISO_DAY.exec(value) : null;
    // יום בלי שעה: חצות UTC, כך שאקסל מציג את אותו יום בכל אזור זמן.
    return match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : String(value);
  }
  if (kind === "number" || kind === "money") {
    if (typeof value === "number") return Number.isFinite(value) ? value : null;
    // טקסט בעמודת מספרים ("אין מחיר") נשאר טקסט; לא הופכים אותו לאפס.
    return value;
  }
  if (value instanceof Date) return value;
  // ערך טקסט נכתב תמיד כטקסט ולא כנוסחה, גם כשהוא מתחיל ב-=.
  return String(value);
}

function displayLength(value: XlsxCell): number {
  if (value === null || value === undefined) return 0;
  if (value instanceof Date) return 10;
  return String(value).length;
}

/** שם גיליון חוקי: עד 31 תווים, בלי התווים שאקסל אוסר. */
function safeSheetName(name: string): string {
  return name.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31) || "גיליון";
}

/** טבלה אחת לקובץ xlsx: גיליון מימין לשמאל, שורת כותרות מודגשת וקפואה. */
export async function writeXlsx(table: XlsxTable): Promise<Uint8Array<ArrayBuffer>> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Compass";
  const titleRows = table.title?.length ?? 0;
  const sheet = workbook.addWorksheet(safeSheetName(table.sheetName), {
    views: [{ rightToLeft: true, state: "frozen", ySplit: titleRows + 1 }],
  });

  for (const line of table.title ?? []) sheet.addRow([line]).font = { bold: true };

  const header = sheet.addRow(table.columns.map((column) => column.header));
  header.font = { bold: true };
  header.border = { bottom: { style: "thin" } };

  const kinds = table.columns.map((column) => column.kind ?? "text");
  const addDataRow = (cells: readonly XlsxCell[]) => sheet.addRow(kinds.map((kind, i) => toCellValue(cells[i], kind)));
  for (const row of table.rows) addDataRow(row);
  if (table.footer) {
    const footer = addDataRow(table.footer);
    footer.font = { bold: true };
    footer.border = { top: { style: "thin" } };
  }

  table.columns.forEach((column, i) => {
    const sheetColumn = sheet.getColumn(i + 1);
    const kind = kinds[i] ?? "text";
    const format = NUMBER_FORMATS[kind];
    if (format) sheetColumn.numFmt = format;
    if (kind !== "text") sheetColumn.alignment = { horizontal: "right" };
    const longest = table.rows.reduce((max, row) => Math.max(max, displayLength(row[i])), column.header.length);
    sheetColumn.width = column.width ?? Math.min(48, Math.max(8, longest + 3));
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const bytes = new Uint8Array(buffer.byteLength);
  bytes.set(new Uint8Array(buffer as ArrayBuffer));
  return bytes;
}

/** תשובת הורדה של קובץ xlsx. שם הקובץ באנגלית ובספרות; שם בעברית עובר ב-filename*. */
export function xlsxResponse(bytes: Uint8Array<ArrayBuffer>, fileName: string): Response {
  const ascii = fileName.replace(/[^\w.-]+/g, "-");
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      "Cache-Control": "no-store",
    },
  });
}
