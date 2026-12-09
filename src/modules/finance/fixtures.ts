/**
 * נתוני דוגמה לתצוגה המקדימה (‎/dev/preview/finance) בלבד. הכול מומצא.
 *
 * הנתונים כתובים בצורת שורות המסד ועוברים באותם mappers ובאותו domain כמו הנתונים
 * האמיתיים, כך שהתצוגה המקדימה בודקת גם את החישוב ולא רק את הציור.
 * מקרים קשים בכוונה: שם ארוך, יתרה שלילית, שיק בלי ספק, שיק ששונה ידנית, ספק בלי תנועות.
 */
import { buildCheckFlow, groupByWeek, summarizeUpcoming } from "./domain/check-flow";
import { planCheckImport, type ExistingCheck } from "./domain/check-import-plan";
import { parseChecksFile } from "./domain/checks-file";
import { addDays, type IsoDate } from "./domain/dates";
import { sumAmounts } from "./domain/money";
import { reconcile } from "./domain/reconcile";
import { parseStatementFile } from "./domain/statement-file";
import { computeSupplierBalance, explainBalance, sortByBalance } from "./domain/supplier-balance";
import { buildSupplierIndex, linkSupplier } from "./domain/supplier-match";
import { toCheckView, toComponents, toLedgerEntry } from "./mappers";
import type {
  BalanceComponentsRow,
  CheckFlowData,
  CheckImportPreview,
  CheckRow,
  ChecksScreenData,
  ChecksView,
  FinanceOverview,
  LedgerRow,
  ReconciliationView,
  SupplierLedgerData,
  SupplierListItem,
  SupplierRow,
} from "./types";

const SUPPLIERS: SupplierRow[] = [
  { id: 1, comax_code: 101, name: "ספק לדוגמה א", is_placeholder: false, is_active: true },
  { id: 2, comax_code: 102, name: 'ספק לדוגמה ב, יבוא ושיווק מוצרי אלקטרוניקה ואביזרים נלווים בע"מ', is_placeholder: false, is_active: true },
  { id: 3, comax_code: 103, name: "ספק לדוגמה ג", is_placeholder: false, is_active: true },
  { id: 4, comax_code: 104, name: "ספק לדוגמה ד", is_placeholder: false, is_active: true },
  { id: 5, comax_code: 105, name: "ספק לדוגמה ה", is_placeholder: false, is_active: true },
  { id: 6, comax_code: null, name: "ספק לדוגמה ו", is_placeholder: false, is_active: true },
];
const NAMES = new Map(SUPPLIERS.map((s) => [s.id, s.name]));

type Seed = [id: number, supplier: number | null, offsetDays: number, amount: string, status?: CheckRow["status"], extra?: Partial<CheckRow>];
const SEEDS: Seed[] = [
  [1, 1, 0, "18400.00"],
  [2, 2, 1, "42750.50", "pending", { edited_manually: true, notes: "נדחה בשבוע, בתיאום עם הספק" }],
  [3, 3, 4, "9900.00"],
  [4, null, 5, "3200.00", "pending", { party_name: "מוטב לדוגמה שאינו ספק", source: "manual" }],
  [5, 1, 9, "18400.00"],
  [6, 4, 12, "61000.00"],
  [7, 2, 16, "42750.50"],
  [8, 1, 23, "18400.00"],
  [9, 3, 24, "12350.00", "pending", { source: "manual" }],
  [10, 4, 41, "61000.00"],
  [11, 2, 58, "42750.50"],
  [12, 1, -6, "18400.00"],
  [13, 3, -20, "7700.00", "cleared"],
  [14, 4, -34, "61000.00"],
  [15, 2, 8, "5000.00", "canceled", { edited_manually: true, notes: "הוחלף בהעברה בנקאית" }],
];

function checkRows(today: IsoDate): CheckRow[] {
  return SEEDS.map(([id, supplier, offset, amount, status = "pending", extra = {}]) => {
    const due = addDays(today, offset);
    return {
      id,
      source: "import",
      direction: "outgoing",
      supplier_id: supplier,
      party_name: supplier === null ? "מוטב לדוגמה" : (NAMES.get(supplier) ?? null),
      amount,
      due_date: due,
      check_number: String(50100 + id),
      bank_name: null,
      status,
      edited_manually: false,
      notes: null,
      is_paid: status === "cleared" || (status === "pending" && due < today),
      is_open: status === "pending" && due >= today,
      ...extra,
    };
  });
}

function manualRows(today: IsoDate): LedgerRow[] {
  const row = (id: number, supplier: number, offset: number, type: string, debit: number, credit: number, description: string, ref: string | null = null): LedgerRow => ({
    supplier_id: supplier,
    entry_date: addDays(today, offset),
    source: "manual",
    source_id: String(id),
    entry_type: type,
    ref,
    debit,
    credit,
    is_settled: null,
    description,
  });
  return [
    row(1, 1, -3, "bank_transfer", 0, "4000.00" as unknown as number, "העברה בנקאית: מקדמה על הזמנה", "774411"),
    row(2, 1, -40, "opening_balance", "2500.00" as unknown as number, 0, "יתרת פתיחה"),
    row(3, 5, -10, "credit_note", 0, 1850, "זיכוי"),
    row(4, 3, -2, "credit_card", 0, 900, "כרטיס אשראי"),
  ];
}

function ledgerRows(today: IsoDate): LedgerRow[] {
  const checks: LedgerRow[] = checkRows(today)
    .filter((c) => c.supplier_id !== null && c.status !== "canceled")
    .map((c) => ({
      supplier_id: c.supplier_id as number,
      entry_date: c.due_date,
      source: "check",
      source_id: String(c.id),
      entry_type: c.status,
      ref: c.check_number,
      debit: 0,
      credit: c.amount,
      is_settled: c.is_paid,
      description: c.notes,
    }));
  const invoices: LedgerRow[] = [
    { supplier_id: 1, entry_date: addDays(today, -45), source: "invoice", source_id: "9001", entry_type: "tax_invoice", ref: "30021", debit: "36800.00", credit: 0, is_settled: null, description: null },
    { supplier_id: 1, entry_date: addDays(today, -30), source: "invoice", source_id: "9002", entry_type: "credit_note", ref: "Z-118", debit: 0, credit: "650.00", is_settled: null, description: "החזרת סחורה פגומה" },
    { supplier_id: 1, entry_date: addDays(today, -15), source: "invoice", source_id: "9003", entry_type: "tax_invoice", ref: "30177", debit: "55200.00", credit: 0, is_settled: null, description: null },
    { supplier_id: 1, entry_date: addDays(today, -9).slice(0, 8) + "01", source: "comax_purchases", source_id: "p1", entry_type: "purchases", ref: null, debit: "91350.00", credit: 0, is_settled: null, description: null },
  ];
  return [...checks, ...manualRows(today), ...invoices];
}

function componentsFor(rows: LedgerRow[], supplierId: number): BalanceComponentsRow {
  const mine = rows.filter((r) => r.supplier_id === supplierId);
  const sum = (pick: (r: LedgerRow) => boolean, side: "debit" | "credit") => sumAmounts(mine.filter(pick).map((r) => Number(r[side])));
  return {
    supplier_id: supplierId,
    year: 2026,
    invoices_debit: sum((r) => r.source === "invoice", "debit"),
    invoices_credit: sum((r) => r.source === "invoice", "credit"),
    delivery_notes_net: 0,
    checks_paid: sum((r) => r.source === "check" && r.is_settled === true, "credit"),
    checks_open: sum((r) => r.source === "check" && r.is_settled === false, "credit"),
    manual_debit: sum((r) => r.source === "manual", "debit"),
    manual_credit: sum((r) => r.source === "manual", "credit"),
    comax_purchases_net: sum((r) => r.source === "comax_purchases", "debit"),
  };
}

export function overviewFixture(today: IsoDate): FinanceOverview {
  const rows = ledgerRows(today);
  const checks = checkRows(today)
    .filter((c) => c.is_open)
    .map((c) => toCheckView(c, NAMES, today));
  const items: SupplierListItem[] = SUPPLIERS.map((s) => {
    const balance = computeSupplierBalance([toComponents(componentsFor(rows, s.id))]);
    return { id: s.id, name: s.name, balance: balance.balance, openChecks: balance.openChecks };
  });
  const withBalance = sortByBalance(items.filter((s) => s.balance !== 0));
  const unlinked = checks.filter((c) => !c.linked);
  return {
    today,
    upcoming: summarizeUpcoming(checks, today),
    totalDebt: sumAmounts(withBalance.map((s) => s.balance)),
    weekChecks: checks.filter((c) => c.dueDate <= addDays(today, 6)),
    suppliers: withBalance,
    settled: items.filter((s) => s.balance === 0),
    unlinked: { count: unlinked.length, total: sumAmounts(unlinked.map((c) => c.amount)) },
    isEmpty: false,
  };
}

export function emptyOverviewFixture(today: IsoDate): FinanceOverview {
  return {
    today,
    upcoming: summarizeUpcoming([], today),
    totalDebt: 0,
    weekChecks: [],
    suppliers: [],
    settled: [],
    unlinked: { count: 0, total: 0 },
    isEmpty: true,
  };
}

export function ledgerFixture(today: IsoDate, supplierId: number, view: "balance" | "all"): SupplierLedgerData | null {
  const supplier = SUPPLIERS.find((s) => s.id === supplierId);
  if (!supplier) return null;
  const all = ledgerRows(today);
  const mine = all.filter((r) => r.supplier_id === supplierId);
  const shown =
    view === "all"
      ? [...mine].sort((a, b) => b.entry_date.localeCompare(a.entry_date))
      : [
          ...mine.filter((r) => r.source === "check" && r.is_settled === false).sort((a, b) => a.entry_date.localeCompare(b.entry_date)),
          ...mine.filter((r) => r.source === "manual"),
        ];
  const balance = computeSupplierBalance([toComponents(componentsFor(all, supplierId))]);
  return {
    supplier: { id: supplier.id, name: supplier.name },
    balance,
    lines: explainBalance(balance),
    view,
    entries: shown.map(toLedgerEntry),
    page: 1,
    pageCount: 1,
    total: shown.length,
  };
}

export function checksFixture(today: IsoDate, view: ChecksView): ChecksScreenData {
  const all = checkRows(today).map((c) => toCheckView(c, NAMES, today));
  const state = view === "open" ? "open" : view === "paid" ? "paid" : "canceled";
  const checks = all.filter((c) => c.state === state).sort((a, b) => (view === "open" ? a.dueDate.localeCompare(b.dueDate) : b.dueDate.localeCompare(a.dueDate)));
  return {
    today,
    view,
    weeks: view === "open" ? groupByWeek(checks, today) : [],
    checks: view === "open" ? [] : checks,
    total: checks.length,
    totalAmount: sumAmounts(checks.map((c) => c.amount)),
    page: 1,
    pageCount: 1,
    suppliers: SUPPLIERS.map((s) => ({ id: s.id, name: s.name })),
  };
}

export function flowFixture(today: IsoDate): CheckFlowData {
  const checks = checkRows(today)
    .filter((c) => c.is_open && c.due_date <= addDays(today, 29))
    .map((c) => toCheckView(c, NAMES, today));
  const checksByDay: CheckFlowData["checksByDay"] = {};
  for (const check of checks) (checksByDay[check.dueDate] ??= []).push(check);
  return { today, flow: buildCheckFlow(checks, today), checksByDay };
}

const day = (iso: IsoDate) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** תצוגה מקדימה של ייבוא: קובץ דוגמה של שש עמודות מול השיקים שבנתוני הדוגמה. */
export function importPreviewFixture(today: IsoDate): CheckImportPreview {
  const existingRows = checkRows(today);
  const lines = ["שם\tמס' ספק\tת. פרעון\tמספר שיק\tפ. תשלום\tסכום"];
  for (const c of existingRows.filter((r) => r.supplier_id !== null && r.id !== 6 && r.id !== 15)) {
    // שיק 2 נדחה ידנית: בקובץ הוא מופיע עדיין בתאריך המקורי.
    const due = c.id === 2 ? addDays(c.due_date, -7) : c.due_date;
    lines.push(`${NAMES.get(c.supplier_id as number)}\t${100 + (c.supplier_id as number)}\t${day(due)}\t${c.check_number}\t20004${c.id}\t${c.amount}`);
  }
  for (let i = 0; i < 26; i++) {
    lines.push(`ספק לדוגמה ה\t105\t${day(addDays(today, 30 + i * 3))}\t${60200 + i}\t20009${i}\t${(2400 + i * 150).toFixed(2)}`);
  }
  lines.push(`ספק חדש שלא ברשימה\t\t${day(addDays(today, 20))}\t60300\t2000999\t1,480.00`);
  lines.push(`ספק לדוגמה ג\t103\t31/02/2027\t60301\t2000998\t500.00`);

  const file = parseChecksFile(lines.join("\n"));
  const index = buildSupplierIndex(SUPPLIERS.map((s) => ({ id: s.id, name: s.name, comaxCode: s.comax_code })));
  const linked = file.rows.map((row) => ({ ...row, supplierId: linkSupplier(index, { code: row.supplierCode, name: row.partyName }) }));
  const existing: ExistingCheck[] = existingRows.map((c) => ({
    id: String(c.id),
    source: c.source,
    status: c.status,
    direction: c.direction,
    editedManually: c.edited_manually,
    supplierId: c.supplier_id,
    partyName: c.party_name,
    amount: Number(c.amount),
    dueDate: c.due_date,
    checkNumber: c.check_number,
  }));
  const plan = planCheckImport(linked, existing);
  const sample = (r: (typeof linked)[number]) => ({ line: r.line, partyName: r.partyName ?? "", linked: r.supplierId !== null, amount: r.amount, dueDate: r.dueDate, checkNumber: r.checkNumber });
  return {
    fileName: "checks-example.csv",
    blocker: file.blocker,
    rowsInFile: file.rows.length + file.rejected.length,
    added: { count: plan.added.length, total: plan.addedTotal, sample: plan.added.slice(0, 8).map(sample) },
    identical: plan.identical.length,
    protectedRows: { count: plan.protectedRows.length, sample: plan.protectedRows.slice(0, 8).map(sample) },
    removed: {
      count: plan.removed.length,
      total: plan.removedTotal,
      sample: plan.removed.map((c) => ({ line: 0, partyName: (c.supplierId !== null ? NAMES.get(c.supplierId) : null) ?? c.partyName ?? "", linked: true, amount: c.amount, dueDate: c.dueDate, checkNumber: c.checkNumber ?? "" })),
    },
    rejected: file.rejected,
    unlinked: plan.unlinked,
    token: "0".repeat(64),
  };
}

/** תוצאת התאמה לדוגמה: כרטסת של "ספק לדוגמה א" מול התנועות שלו בנתוני הדוגמה. */
export function reconciliationFixture(today: IsoDate): ReconciliationView {
  const supplierId = 1;
  const all = ledgerRows(today);
  const d = (offset: number) => day(addDays(today, offset));
  const text = [
    "תאריך,אסמכתא,פרטים,חובה,זכות,יתרה",
    `${d(-45)},0030021,חשבונית מס,36800.00,,36800.00`,
    `${d(-34)},88120,חשבונית מס,4120.00,,40920.00`,
    `${d(-30)},Z118,זיכוי,,650.00,40270.00`,
    `${d(-15)},30177,חשבונית מס,55800.00,,96070.00`,
    `${d(-6)},50112,שיק,,18400.00,77670.00`,
    `${d(-3)},774411,העברה בנקאית,,4000.00,73670.00`,
  ].join("\n");
  const statement = parseStatementFile(text);
  const dates = statement.rows.map((r) => r.date).sort();
  const range = { from: dates[0] ?? today, to: dates[dates.length - 1] ?? today };
  const ours = all
    .filter((r) => r.supplier_id === supplierId && r.source !== "comax_purchases" && r.entry_date >= range.from && r.entry_date <= range.to)
    .map((row) => {
      const entry = toLedgerEntry(row);
      return { id: entry.key, date: entry.date, ref: entry.ref, amount: sumAmounts([entry.debit, -entry.credit]), description: entry.title };
    });
  const result = reconcile(ours, statement.rows);
  const ourBalance = computeSupplierBalance([toComponents(componentsFor(all, supplierId))]).balance;
  return {
    fileName: "supplier-statement-example.csv",
    range,
    theirClosing: statement.closingBalance,
    closingFrom: statement.closingFrom,
    ourBalance,
    balanceDiff: statement.closingBalance === null ? null : sumAmounts([statement.closingBalance, -ourBalance]),
    ...result,
    rejected: statement.rejected,
  };
}

export const FIXTURE_SUPPLIER = { id: 1, name: "ספק לדוגמה א" };
