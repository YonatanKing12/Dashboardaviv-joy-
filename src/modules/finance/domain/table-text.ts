/**
 * קובץ טקסט לטבלה של תאים. משמש את מפענח השיקים ואת מפענח כרטסת הספק.
 *
 * כללים:
 *   · נתמכים: CSV (פסיק או נקודה-פסיק), טקסט מופרד בטאבים, וטבלת HTML. קומקס מייצא
 *     לעיתים "אקסל" שהוא בפועל טבלת HTML; המערכת הישנה קראה אותו כך (import-action.ts).
 *   · קובץ xlsx מומר לטקסט מופרד בטאבים לפני שהוא מגיע לכאן (lib/excel.ts, דרך
 *     פעולת השרת convertXlsxFile). קובץ בינארי שבכל זאת הגיע לכאן מזוהה לפי הבתים
 *     הראשונים ונדחה עם הודעה שאומרת מה לעשות.
 *   · המפריד נבחר לפי מה שמופיע הכי הרבה בשורות הראשונות, מחוץ למירכאות.
 */

export type TableResult = { ok: true; rows: string[][] } | { ok: false; message: string };

const BINARY_MESSAGE =
  "זה קובץ אקסל, והמערכת עדיין לא קוראת אקסל. פותחים את הקובץ, בוחרים \"שמירה בשם\" בסוג CSV, ומעלים את הקובץ החדש.";

export function looksBinary(text: string): boolean {
  const head = text.slice(0, 8);
  return head.startsWith("PK\u0003\u0004") || head.startsWith("ÐÏ\u0011à") || head.startsWith("%PDF") || text.slice(0, 2000).includes("\u0000");
}

export function textToTable(input: string): TableResult {
  if (looksBinary(input)) {
    return { ok: false, message: input.startsWith("%PDF") ? "קובץ PDF לא נתמך. צריך קובץ CSV." : BINARY_MESSAGE };
  }
  const text = input.replace(/^﻿/, "");
  if (text.trim() === "") return { ok: false, message: "הקובץ ריק." };
  const rows = /<t[rd][\s>]/i.test(text) ? htmlRows(text) : delimitedRows(text);
  const cleaned = rows.map((r) => r.map(cleanCell)).filter((r) => r.some((c) => c !== ""));
  if (cleaned.length === 0) return { ok: false, message: "לא נמצאו שורות בקובץ." };
  return { ok: true, rows: cleaned };
}

function cleanCell(cell: string): string {
  return cell.replace(/[‎‏ ]/g, " ").replace(/\s+/g, " ").trim();
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/gi, "&");
}

function htmlRows(html: string): string[][] {
  const rows: string[][] = [];
  for (const tr of html.matchAll(/<tr[\s>][\s\S]*?(?:<\/tr>|(?=<tr[\s>])|$)/gi)) {
    const cells: string[] = [];
    for (const td of tr[0].matchAll(/<t[dh](?:\s[^>]*)?>([\s\S]*?)(?:<\/t[dh]>|(?=<t[dh][\s>])|(?=<\/tr>)|$)/gi)) {
      cells.push(decodeEntities((td[1] ?? "").replace(/<[^>]*>/g, " ")));
    }
    if (cells.length > 0) rows.push(cells);
  }
  return rows;
}

function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 20);
  let best = ",";
  let bestCount = 0;
  for (const candidate of ["\t", ",", ";", "|"]) {
    let count = 0;
    for (const line of sample) {
      let quoted = false;
      for (const ch of line) {
        if (ch === '"') quoted = !quoted;
        else if (ch === candidate && !quoted) count++;
      }
    }
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

function delimitedRows(text: string): string[][] {
  const delimiter = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell.trim() === "") {
      // מירכאות פותחות תא רק בתחילתו. באמצע תא (בע"מ) הן תו רגיל.
      quoted = true;
      cell = "";
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** השוואת כותרות: בלי גרשיים, נקודות, רווחים וסימני כיוון. "ת. פרעון" ו"ת.פירעון" שווים. */
export function normalizeHeader(cell: string): string {
  return cell
    .toLowerCase()
    .replace(/["'׳״`.:\-_/\\()\s]/g, "")
    .replace(/פירעון/g, "פרעון")
    .replace(/צק/g, "שיק")
    .replace(/המחאה/g, "שיק");
}

export type HeaderSpec<K extends string> = Record<K, readonly string[]>;

/**
 * מוצא את שורת הכותרת: השורה הראשונה (מתוך 15 הראשונות) שמכילה את כל העמודות
 * הנדרשות. מחזיר לכל מפתח את מספר העמודה שלו, לפי הכותרת ולא לפי המיקום.
 * כינוי ברשימה מתאים כשהוא שווה לכותרת המנורמלת; כינויים מוקדמים ברשימה גוברים.
 */
export function findHeader<K extends string>(
  rows: string[][],
  spec: HeaderSpec<K>,
  isComplete: (found: Partial<Record<K, number>>) => boolean,
): { rowIndex: number; columns: Partial<Record<K, number>> } | null {
  const keys = Object.keys(spec) as K[];
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const normalized = (rows[r] ?? []).map(normalizeHeader);
    const found: Partial<Record<K, number>> = {};
    for (const key of keys) {
      for (const alias of spec[key]) {
        const index = normalized.indexOf(normalizeHeader(alias));
        if (index !== -1) {
          found[key] = index;
          break;
        }
      }
    }
    if (isComplete(found)) return { rowIndex: r, columns: found };
  }
  return null;
}
