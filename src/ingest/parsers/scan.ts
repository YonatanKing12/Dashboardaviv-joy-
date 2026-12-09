/**
 * השלד המשותף לכל המפענחים: עובר על השורות, מסנן ריקות ושורות סיכום לפי
 * row-policy, ומוסר כל שורת פירוט לפונקציה שמפענחת אותה.
 */
import { classifyLine } from "../row-policy";
import { splitLines } from "../text";
import type { ParseIssue, ParseResult, RawLine } from "../types";

export type Reject = (reason: string) => null;
export type Warn = (reason: string) => void;

type ScanOptions = {
  /** אינדקס (מ-0) של שדה המפתח שמזהה שורת פירוט. */
  keyIndex?: number;
  /** מספר השדות המינימלי שהמבנה המתועד דורש. */
  minFields: number;
};

export function scanLines<T>(
  text: string,
  options: ScanOptions,
  parseDetail: (line: RawLine, reject: Reject, warn: Warn) => T | null,
): ParseResult<T> {
  const lines = splitLines(text);
  const rows: T[] = [];
  const issues: ParseIssue[] = [];
  let skipped = 0;

  for (const line of lines) {
    const cls = classifyLine(line.fields, options.keyIndex ?? 0);
    if (cls === "blank" || cls === "summary") {
      skipped += 1;
      continue;
    }
    const reject: Reject = (reason) => {
      issues.push({ lineNo: line.lineNo, severity: "rejected", reason });
      return null;
    };
    const warn: Warn = (reason) => {
      issues.push({ lineNo: line.lineNo, severity: "warning", reason });
    };
    if (cls === "malformed") {
      reject(`שדה המזהה אינו מספר: "${(line.fields[options.keyIndex ?? 0] ?? "").trim().slice(0, 40)}"`);
      continue;
    }
    if (line.fields.length < options.minFields) {
      reject(`בשורה ${line.fields.length} שדות, והמבנה דורש לפחות ${options.minFields}`);
      continue;
    }
    const row = parseDetail(line, reject, warn);
    if (row !== null) rows.push(row);
  }

  return { rows, issues, skipped, lineCount: lines.length };
}

/** השדה הראשון, מאינדקס נתון והלאה, שיש בו תו שאינו ספרה או סימן פיסוק מספרי. */
export function firstTextField(fields: string[], fromIndex: number): string | null {
  for (let i = fromIndex; i < fields.length; i++) {
    const v = (fields[i] ?? "").trim();
    if (v !== "" && /[^\d\s.,:/-]/.test(v)) return v;
  }
  return null;
}

/** מסיר כפילויות לפי מפתח: הראשונה נשארת, והאחרות נדחות עם הסבר. */
export function rejectDuplicates<T extends { lineNo: number }>(
  result: ParseResult<T>,
  keyOf: (row: T) => string | number,
  label: string,
): ParseResult<T> {
  const seen = new Set<string | number>();
  const rows: T[] = [];
  const issues = [...result.issues];
  for (const row of result.rows) {
    const key = keyOf(row);
    if (seen.has(key)) {
      issues.push({ lineNo: row.lineNo, severity: "rejected", reason: `${label} ${key} מופיע פעמיים בקובץ` });
      continue;
    }
    seen.add(key);
    rows.push(row);
  }
  return { ...result, rows, issues };
}
