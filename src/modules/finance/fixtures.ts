/**
 * נתוני דוגמה לתצוגה המקדימה (‎/dev/preview/finance) בלבד. הכול מומצא.
 *
 * הנתונים כתובים בצורת שורות המסד ועוברים באותם mappers ובאותו domain כמו הנתונים
 * האמיתיים, כך שהתצוגה המקדימה בודקת גם את החישוב ולא רק את הציור.
 * מקרים קשים בכוונה: שם ארוך, שיק בלי ספק, שיק ששונה ידנית, שיק מבוטל.
 */
import { buildCheckFlow, groupByWeek } from "./domain/check-flow";
import { planCheckImport, type ExistingCheck } from "./domain/check-import-plan";
import { parseChecksFile } from "./domain/checks-file";
import { addDays, type IsoDate } from "./domain/dates";
import { sumAmounts } from "./domain/money";
import { buildSupplierIndex, linkSupplier } from "./domain/supplier-match";
import { toCheckView } from "./mappers";
import type { CheckFlowData, CheckImportPreview, CheckRow, ChecksScreenData, ChecksView, SupplierRow } from "./types";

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
