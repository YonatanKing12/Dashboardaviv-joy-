/**
 * הקובץ לרואה החשבון. נבנה מאותן תוצאות ש-computePayroll החזיר למסך: הפונקציה
 * כאן רק מסדרת עמודות, ואינה מחשבת שכר. לכן הסכום בקובץ כולל את התקרה, והוא
 * אותו סכום שהעובד רואה (במערכת הישנה הקובץ לא החיל תקרות; מיפוי 4.4).
 *
 * הפורמט הוא CSV עם BOM, שנפתח באקסל בעברית. העמודות לפי הקובץ הישן
 * (app/api/bonuses/payroll-export), בגיליון אחד במקום שניים, ועם עמודת
 * "הופחת בגלל תקרה" שלא הייתה שם. העמודה באה אחרי התוספות ולפני הקנסות, כי
 * התקרה חלה על בסיס, בונוסים ותוספות יחד, והקנסות יורדים אחריה. בכל שורה:
 * בסיס + בונוסים + בונוס ישיר + תוספות − הופחת בגלל תקרה − קנסות = סך הכול.
 */
import { summarize, type AdjustmentKind, type PayrollOutcome, type PayScope } from "./payroll";

export type ExportRow = {
  code: string | null;
  name: string;
  storeName: string | null;
  payScope: PayScope;
  outcome: PayrollOutcome;
};

export const EXPORT_HEADERS = [
  "מספר עובד",
  "שם",
  "סניף",
  "סוג שכר",
  "שעות 100%",
  "שעות 125%",
  "שעות 150%",
  "תעריף שעתי",
  "בסיס",
  "בונוס מיעדים",
  "בונוס ישיר",
  "אוכל",
  "הבראה",
  "נסיעות",
  "שונות",
  "הופחת בגלל תקרה",
  "קנסות",
  "סך הכול ברוטו",
  "הערה",
] as const;

type Cell = string | number | null;

function sumKind(outcome: Extract<PayrollOutcome, { ok: true }>, kind: AdjustmentKind): number {
  return Math.round(outcome.adjustments.filter((a) => a.kind === kind).reduce((s, a) => s + a.amount, 0) * 100) / 100;
}

export function exportCells(row: ExportRow): Cell[] {
  const scope = row.payScope === "manager" ? "מנהל" : "סוכן";
  const head: Cell[] = [row.code, row.name, row.storeName, scope];
  const o = row.outcome;
  if (!o.ok) {
    return [...head, null, null, null, null, null, null, null, null, null, null, null, null, null, null, `לא חושב: ${o.message}`];
  }
  return [
    ...head,
    o.base.hours?.h100 ?? null,
    o.base.hours?.h125 ?? null,
    o.base.hours?.h150 ?? null,
    o.base.hourlyRate,
    o.base.amount,
    o.bonusTotal,
    o.directBonus,
    sumKind(o, "food"),
    sumKind(o, "recreation"),
    sumKind(o, "travel"),
    sumKind(o, "other"),
    o.cap.applied ? o.cap.reducedBy : 0,
    o.fines,
    o.total,
    o.warnings.join(" "),
  ];
}

/** תא אחד ב-CSV. טקסט שמתחיל ב-= + - @ מקבל גרש, כדי שאקסל לא יריץ אותו כנוסחה. */
export function csvCell(value: Cell): string {
  if (value === null) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function buildAccountantCsv(title: string, rows: readonly ExportRow[]): string {
  const totals = summarize(rows.map((r) => r.outcome));
  const lines: Cell[][] = [
    [title],
    [...EXPORT_HEADERS],
    ...rows.map(exportCells),
    ["", "סך הכול", "", "", null, null, null, null, null, null, null, null, null, null, null, null, null, totals.total, totals.failed > 0 ? `${totals.failed} עובדים לא חושבו ואינם בסכום` : ""],
  ];
  return "﻿" + lines.map((line) => line.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
