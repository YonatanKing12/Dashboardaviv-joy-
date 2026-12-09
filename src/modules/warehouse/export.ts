/**
 * רשימת העברות כטבלה לקובץ אקסל. אותן שורות ואותו סדר כמו במסך (buildTransferView),
 * בלי דפדוף. הקובץ עצמו נכתב ב-lib/excel.ts.
 */
import type { XlsxTable } from "@/lib/excel";
import { formatDate } from "@/lib/format";
import { buildTransferView, type TransferFilters } from "./domain/view";
import type { ReportSummary, StoreInfo, TransferLine } from "./types";

export function transfersExportTable(input: {
  lines: TransferLine[];
  stores: StoreInfo[];
  filters: TransferFilters;
  stockDate: string | null;
  /** דוח שמור: נוספת עמודת "בוצע". בחישוב חי אין מה לסמן. */
  report: ReportSummary | null;
}): XlsxTable {
  const { lines, stores, filters, report } = input;
  const nameOf = new Map(stores.map((store) => [store.id, store.name]));
  const view = buildTransferView(lines, stores, filters, 1, Math.max(1, lines.length));
  const stockDate = report?.stockDate ?? input.stockDate;

  return {
    sheetName: "העברות",
    title: [report?.title ?? "העברות מומלצות", ...(stockDate ? [`לפי המלאי של ${formatDate(stockDate)}`] : [])],
    columns: [
      { header: "אל" },
      { header: "מ" },
      { header: "פריט" },
      { header: 'מק"ט' },
      { header: "כמות", kind: "number" },
      ...(report ? [{ header: "בוצע" }] : []),
    ],
    rows: view.groups.flatMap((group) =>
      group.lines.map((line) => [
        group.store.name,
        nameOf.get(line.fromStoreId) ?? `מחסן ${line.fromStoreId}`,
        line.productName,
        line.itemCode,
        line.qty,
        ...(report ? [line.done ? "כן" : ""] : []),
      ]),
    ),
    footer: ["סך הכול", null, null, null, view.units, ...(report ? [null] : [])],
  };
}
