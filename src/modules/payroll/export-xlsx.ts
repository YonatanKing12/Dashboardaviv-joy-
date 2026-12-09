/**
 * הקובץ לרואה החשבון כטבלת אקסל. אותן עמודות ואותם ערכים כמו קובץ ה-CSV
 * (domain/export.ts: EXPORT_HEADERS, exportCells): כאן רק קובעים לכל עמודה אם היא
 * טקסט, מספר או סכום. שום חישוב שכר לא נעשה כאן.
 */
import type { XlsxColumnKind, XlsxTable } from "@/lib/excel";
import { EXPORT_HEADERS, exportCells, type ExportRow } from "./domain/export";
import { summarize } from "./domain/payroll";

const KINDS: Record<(typeof EXPORT_HEADERS)[number], XlsxColumnKind> = {
  "מספר עובד": "text",
  שם: "text",
  סניף: "text",
  "סוג שכר": "text",
  "שעות 100%": "number",
  "שעות 125%": "number",
  "שעות 150%": "number",
  "תעריף שעתי": "money",
  בסיס: "money",
  "בונוס מיעדים": "money",
  "בונוס ישיר": "money",
  "הופחת בגלל תקרה": "money",
  אוכל: "money",
  הבראה: "money",
  נסיעות: "money",
  שונות: "money",
  קנסות: "money",
  "סך הכול ברוטו": "money",
  הערה: "text",
};

export function accountantXlsxTable(title: string, rows: readonly ExportRow[]): XlsxTable {
  const totals = summarize(rows.map((row) => row.outcome));
  const totalIndex = EXPORT_HEADERS.indexOf("סך הכול ברוטו");
  const footer = EXPORT_HEADERS.map((_, i) =>
    i === 1 ? "סך הכול" : i === totalIndex ? totals.total : i === EXPORT_HEADERS.length - 1 && totals.failed > 0 ? `${totals.failed} עובדים לא חושבו ואינם בסכום` : null,
  );
  return {
    sheetName: "שכר",
    title: [title],
    columns: EXPORT_HEADERS.map((header) => ({ header, kind: KINDS[header] })),
    rows: rows.map(exportCells),
    footer,
  };
}
