/**
 * העלאה ידנית של מדדי שכר: טבלה שמדביקים מגיליון.
 *
 * זה לא מפענח של קובצי קומקס. במערכת הישנה היו כ-21 סוגי קבצים, כל אחד במבנה
 * משלו, שזוהו לפי שם הקובץ (lib/bonus/excel-parser.ts); המבנה שלהם לא שוחזר
 * כאן, ובריפו אין ספריית אקסל. הפורמט כאן מוגדר על ידינו:
 *
 *   שורה ראשונה: כותרות. העמודה הראשונה היא המזהה (מספר סוכן בקומקס, או קוד
 *   מחסן בקומקס). כל עמודה אחרת היא מדד, לפי המפתח שלו או לפי השם שלו במרשם
 *   המדדים (למשל mazor או "מחזור").
 *   כל שורה אחרת: מזהה וערכים. תא ריק = אין נתון, והמדד לא נוגעים בו.
 *
 * כללים: עמודה לא מוכרת או מזהה לא מוכר לא נזרקים בשקט; הם מוצגים בתצוגה
 * המקדימה, והשמירה נחסמת עד שמתקנים. ערך שלילי מותר (החזרות).
 */

export type MetricDef = { key: string; label: string; appliesTo: "employee" | "store" | "both" };
export type UploadTarget = "employee" | "store";

export type ParsedUpload = {
  /** המדדים שזוהו, לפי סדר העמודות. */
  metricKeys: string[];
  rows: Array<{ line: number; code: string; values: Record<string, number> }>;
  errors: string[];
};

function splitLine(line: string, delimiter: string): string[] {
  return line.split(delimiter).map((cell) => cell.trim().replace(/^"(.*)"$/, "$1").trim());
}

/** "‎12,345.50 ₪" → 12345.5. מחזיר null לטקסט שאינו מספר. */
export function parseAmount(text: string): number | null {
  const cleaned = text.replace(/[₪\s,‎‏]/g, "");
  if (cleaned === "" || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  return Number(cleaned);
}

export function parseMetricsTable(text: string, defs: readonly MetricDef[], target: UploadTarget): ParsedUpload {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  const errors: string[] = [];
  if (lines.length < 2) {
    return { metricKeys: [], rows: [], errors: ["צריך שורת כותרות ולפחות שורת נתונים אחת."] };
  }
  const header = lines[0] ?? "";
  const delimiter = header.includes("\t") ? "\t" : ",";
  const headers = splitLine(header, delimiter);

  const allowed = defs.filter((d) => d.appliesTo === "both" || d.appliesTo === target);
  const columns: Array<string | null> = headers.slice(1).map((title) => {
    const found = allowed.find((d) => d.key === title.toLowerCase() || d.label === title);
    if (!found) errors.push(`העמודה "${title}" אינה מדד מוכר${target === "store" ? " לסניף" : " לעובד"}.`);
    return found?.key ?? null;
  });
  const metricKeys = columns.filter((key): key is string => key !== null);
  if (new Set(metricKeys).size !== metricKeys.length) errors.push("אותו מדד מופיע בשתי עמודות.");
  if (metricKeys.length === 0 && errors.length === 0) errors.push("אין עמודות של מדדים.");

  const rows: ParsedUpload["rows"] = [];
  const seen = new Set<string>();
  lines.slice(1).forEach((line, index) => {
    const lineNumber = index + 2;
    const cells = splitLine(line, delimiter);
    const code = cells[0] ?? "";
    if (code === "") {
      errors.push(`שורה ${lineNumber}: חסר מזהה בעמודה הראשונה.`);
      return;
    }
    if (seen.has(code)) {
      errors.push(`שורה ${lineNumber}: המזהה ${code} מופיע פעמיים.`);
      return;
    }
    seen.add(code);
    const values: Record<string, number> = {};
    columns.forEach((key, column) => {
      if (key === null) return;
      const cell = cells[column + 1] ?? "";
      if (cell === "") return;
      const value = parseAmount(cell);
      if (value === null) errors.push(`שורה ${lineNumber}: "${cell}" אינו מספר.`);
      else values[key] = value;
    });
    rows.push({ line: lineNumber, code, values });
  });

  return { metricKeys, rows, errors };
}

export type MatchedUpload = {
  matched: Array<{ id: number; name: string; code: string; values: Record<string, number> }>;
  /** מזהים שלא נמצא להם עובד או סניף. */
  unknownCodes: string[];
};

export function matchUpload(
  parsed: ParsedUpload,
  entities: ReadonlyArray<{ id: number; name: string; code: string | null }>,
): MatchedUpload {
  const byCode = new Map(entities.filter((e) => e.code !== null).map((e) => [String(e.code).trim(), e]));
  const matched: MatchedUpload["matched"] = [];
  const unknownCodes: string[] = [];
  for (const row of parsed.rows) {
    const entity = byCode.get(row.code);
    if (entity) matched.push({ id: entity.id, name: entity.name, code: row.code, values: row.values });
    else unknownCodes.push(row.code);
  }
  return { matched, unknownCodes };
}
