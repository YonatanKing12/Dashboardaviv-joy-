/**
 * הזמנה שמורה כטבלה לקובץ אקסל, לשליחה לספק. אותן שורות ואותו סכום כמו בתצוגת
 * ההדפסה: כאן רק מסדרים עמודות. הקובץ עצמו נכתב ב-lib/excel.ts.
 */
import type { XlsxTable } from "@/lib/excel";
import { formatDate } from "@/lib/format";
import type { OrderDetail } from "./types";

export function orderExportTable(order: OrderDetail): XlsxTable {
  const { total } = order;
  return {
    sheetName: `הזמנה ${order.id}`,
    title: [`הזמנה ${order.id} מ${order.supplierName}`, `תאריך: ${formatDate(order.createdAt)}`, ...(order.notes ? [order.notes] : [])],
    columns: [
      { header: "פריט" },
      { header: 'מק"ט' },
      { header: "כמות", kind: "number" },
      { header: "מחיר ליחידה", kind: "money" },
      { header: 'סה"כ', kind: "money" },
    ],
    rows: order.lines.map((line) => [
      line.name,
      line.itemCode,
      line.qty,
      line.unitCost,
      line.unitCost === null ? null : Math.round(line.qty * line.unitCost * 100) / 100,
    ]),
    footer: [
      total.linesWithoutCost > 0 ? "סך הכול (בלי פריטים שאין להם מחיר)" : "סך הכול",
      null,
      total.units,
      null,
      total.amount,
    ],
  };
}
