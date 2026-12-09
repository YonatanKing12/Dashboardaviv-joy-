/**
 * קריאת קובץ טקסט של קומקס: קידוד, פיצול לשורות ולשדות, והמרת ערכים.
 *
 * מה ידוע על המבנה (מקור: COMAX_SFTP_PEEK_2026_08_12.md, parser.ts הישן, כלל 18
 * ב-07_docs_knowledge.md): קובצי ה-SFTP מופרדים בטאב, נגמרים ב-CRLF, מקודדים
 * UTF-8, ואין בהם שורת כותרת. קובצי הייצוא הידני הישנים של קומקס היו UTF-16-LE או
 * Windows-1255; מסלול הגיבוי הידני יעלה "את אותם קבצים בדיוק", ולכן המפענח מזהה
 * גם את הקידודים האלה במקום להניח.
 *
 * הכלל: לא מתקנים שדות. raw מקבל אותם כפי שהגיעו; רק תו NUL מוסר, כי Postgres
 * לא מקבל אותו בטקסט.
 */
import type { RawLine } from "./types";

export type TextEncoding = "utf-8" | "utf-16le" | "windows-1255";

/** מפענח בייטים לטקסט. UTF-8 קודם; אם הוא לא תקין, Windows-1255. */
export function decodeFileBytes(bytes: Uint8Array): { text: string; encoding: TextEncoding } {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { text: clean(new TextDecoder("utf-16le").decode(bytes)), encoding: "utf-16le" };
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { text: clean(text), encoding: "utf-8" };
  } catch {
    return { text: clean(new TextDecoder("windows-1255").decode(bytes)), encoding: "windows-1255" };
  }
}

function clean(text: string): string {
  const withoutBom = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return withoutBom.includes("\u0000") ? withoutBom.replaceAll("\u0000", "") : withoutBom;
}

/** מפצל לשורות ולשדות. שורות ריקות לגמרי מדולגות, ומספר השורה נשאר הפיזי. */
export function splitLines(text: string): RawLine[] {
  const out: RawLine[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line === undefined || line === "") continue;
    out.push({ lineNo: i + 1, fields: line.split("\t") });
  }
  return out;
}

/** true כשאין בקובץ שום תוכן (קומקס יוצר קבצים ריקים וממלא אותם אחר כך). */
export function isBlankText(text: string): boolean {
  return text.trim() === "";
}

/** מספר שלם לא שלילי, בלי סימן ובלי נקודה. כל דבר אחר: null. */
export function parseId(value: string | undefined): number | null {
  if (value === undefined) return null;
  const v = value.trim();
  if (!/^\d{1,15}$/.test(v)) return null;
  return Number(v);
}

/**
 * מספר עשרוני כפי שקומקס כותב אותו: "1.00", "-3.0", ".00", "1050.0000".
 * ריק או לא מספר: null. אין כאן ניחוש של מפריד אלפים; ערך עם פסיק נדחה.
 */
export function parseDecimal(value: string | undefined): number | null {
  if (value === undefined) return null;
  const v = value.trim();
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(v)) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/**
 * תאריך מקומקס ל-YYYY-MM-DD. מתקבלים: "2026-08-12", "2026-08-12 11:38:00",
 * "2026-08-12 11:38:00.000" (כך בכותרות התעודות),
 * "12/08/2026", "12.08.26". תאריך שאינו קיים בלוח (31/02) נדחה.
 */
export function parseComaxDate(value: string | undefined): string | null {
  if (value === undefined) return null;
  const v = value.trim();
  let y: number, m: number, d: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[ T]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?)?$/.exec(v);
  const local = /^(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})$/.exec(v);
  if (iso) {
    [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  } else if (local) {
    [d, m, y] = [Number(local[1]), Number(local[2]), Number(local[3])];
    if (y < 100) y += 2000;
  } else {
    return null;
  }
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function round3(n: number): number {
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

export function round4(n: number): number {
  return Math.round((n + Number.EPSILON) * 10000) / 10000;
}
