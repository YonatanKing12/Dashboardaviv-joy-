/**
 * משורות המסד למה שהרכיבים מקבלים. טהור: משמש גם את queries.ts וגם את נתוני הדוגמה,
 * כך שהתצוגה המקדימה עוברת באותה המרה כמו הנתונים האמיתיים.
 */
import { checkState } from "./domain/check-flow";
import type { IsoDate } from "./domain/dates";
import { toAmount } from "./domain/money";
import type { CheckRow, CheckView } from "./types";

export function toCheckView(row: CheckRow, supplierNames: ReadonlyMap<number, string>, today: IsoDate): CheckView {
  const supplierName = row.supplier_id === null ? undefined : supplierNames.get(row.supplier_id);
  return {
    id: String(row.id),
    supplierId: row.supplier_id,
    partyName: supplierName ?? row.party_name?.trim() ?? "מוטב לא ידוע",
    linked: row.supplier_id !== null,
    amount: toAmount(row.amount),
    dueDate: row.due_date,
    checkNumber: row.check_number,
    bankName: row.bank_name,
    notes: row.notes,
    source: row.source,
    direction: row.direction,
    // המסד קובע (is_open, is_paid); checkState משלים רק את "מבוטל" ו"ממתין לאישור".
    state: row.is_open ? "open" : row.is_paid ? "paid" : checkState(row.status, row.due_date, today),
    editedManually: row.edited_manually,
  };
}
