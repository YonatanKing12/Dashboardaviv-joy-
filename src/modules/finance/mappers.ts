/**
 * משורות המסד למה שהרכיבים מקבלים. טהור: משמש גם את queries.ts וגם את נתוני הדוגמה,
 * כך שהתצוגה המקדימה עוברת באותה המרה כמו הנתונים האמיתיים.
 */
import { checkState } from "./domain/check-flow";
import type { IsoDate } from "./domain/dates";
import { toAmount } from "./domain/money";
import { ledgerRowEffect, whyNotCounted, type BalanceComponents } from "./domain/supplier-balance";
import type { BalanceComponentsRow, CheckRow, CheckView, LedgerEntryView, LedgerRow } from "./types";

export function toComponents(row: BalanceComponentsRow): BalanceComponents {
  return {
    year: row.year,
    invoicesDebit: toAmount(row.invoices_debit),
    invoicesCredit: toAmount(row.invoices_credit),
    deliveryNotesNet: toAmount(row.delivery_notes_net),
    checksPaid: toAmount(row.checks_paid),
    checksOpen: toAmount(row.checks_open),
    manualDebit: toAmount(row.manual_debit),
    manualCredit: toAmount(row.manual_credit),
    comaxPurchasesNet: toAmount(row.comax_purchases_net),
  };
}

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

const INVOICE_TITLES: Record<string, string> = {
  tax_invoice: "חשבונית מס",
  credit_note: "זיכוי",
  receipt: "קבלה",
  delivery_note: "תעודת משלוח",
  other: "מסמך",
};

const MANUAL_TITLES: Record<string, string> = {
  opening_balance: "יתרת פתיחה",
  bank_transfer: "העברה בנקאית",
  cash: "מזומן",
  credit_card: "כרטיס אשראי",
  credit_note: "זיכוי",
  adjustment: "התאמה",
  other: "תנועה ידנית",
};

export function toLedgerEntry(row: LedgerRow): LedgerEntryView {
  const debit = toAmount(row.debit);
  const credit = toAmount(row.credit);
  const forBalance = { source: row.source, debit, credit, isSettled: row.is_settled };
  let title: string;
  let note = row.description?.trim() || null;
  if (row.source === "check") {
    title = row.is_settled ? "שיק שנפרע" : "שיק פתוח";
  } else if (row.source === "invoice") {
    title = INVOICE_TITLES[row.entry_type] ?? "מסמך";
  } else if (row.source === "comax_purchases") {
    title = credit > 0 ? "החזרות לספק בקומקס, חודשי" : "רכש בקומקס, חודשי";
  } else {
    // בתנועה ידנית התיאור הוא מה שהמשתמש בחר או כתב, והוא הכותרת.
    title = note ?? MANUAL_TITLES[row.entry_type] ?? "תנועה ידנית";
    note = null;
  }
  return {
    key: `${row.source}:${row.source_id}`,
    date: row.entry_date,
    source: row.source,
    title,
    ref: row.ref,
    note,
    debit,
    credit,
    effect: ledgerRowEffect(forBalance),
    notCounted: whyNotCounted(forBalance),
    manualId: row.source === "manual" ? row.source_id : null,
  };
}
