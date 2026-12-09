/**
 * הטיפוסים של מודול כספים.
 *
 * החלק הראשון: שורות כפי שהן מגיעות מהמסד, כתובות ידנית לפי קובצי ההגירה
 * (0008_app_finance.sql, 0015_views.sql). סכום מגיע כמחרוזת או כמספר.
 * החלק השני: מה שהרכיבים מקבלים, אחרי המרה. סכומים הם תמיד number.
 */
import type { CheckFlow, CheckState, CheckStatus, UpcomingSummary, WeekGroup } from "./domain/check-flow";
import type { IsoDate } from "./domain/dates";
import type { RawAmount } from "./domain/money";
import type { ReconPair, ReconRow } from "./domain/reconcile";
import type { BalanceLine, SupplierBalance } from "./domain/supplier-balance";

// ───────────────────────── שורות מהמסד ─────────────────────────

/** app.checks_effective */
export type CheckRow = {
  id: number;
  source: "import" | "manual" | "scan";
  direction: "outgoing" | "incoming";
  supplier_id: number | null;
  party_name: string | null;
  amount: RawAmount;
  due_date: IsoDate;
  check_number: string | null;
  bank_name: string | null;
  status: CheckStatus;
  edited_manually: boolean;
  notes: string | null;
  is_paid: boolean;
  is_open: boolean;
};
export const CHECK_COLUMNS =
  "id, source, direction, supplier_id, party_name, amount, due_date, check_number, bank_name, status, edited_manually, notes, is_paid, is_open";

/** app.supplier_balance_components */
export type BalanceComponentsRow = {
  supplier_id: number;
  year: number;
  invoices_debit: RawAmount;
  invoices_credit: RawAmount;
  delivery_notes_net: RawAmount;
  checks_paid: RawAmount;
  checks_open: RawAmount;
  manual_debit: RawAmount;
  manual_credit: RawAmount;
  comax_purchases_net: RawAmount;
};

export type LedgerSource = "invoice" | "check" | "manual" | "comax_purchases";

/** app.supplier_ledger */
export type LedgerRow = {
  supplier_id: number;
  entry_date: IsoDate;
  source: LedgerSource;
  source_id: string;
  entry_type: string;
  ref: string | null;
  debit: RawAmount;
  credit: RawAmount;
  is_settled: boolean | null;
  description: string | null;
};
export const LEDGER_COLUMNS = "supplier_id, entry_date, source, source_id, entry_type, ref, debit, credit, is_settled, description";

/** mart.suppliers */
export type SupplierRow = { id: number; comax_code: number | null; name: string; is_placeholder: boolean; is_active: boolean };

export type SupplierCategory = "regular" | "cellcom" | "trade_in" | "internal";

// ───────────────────────── מה שהרכיבים מקבלים ─────────────────────────

export type ActionResult = { ok: true; message?: string } | { ok: false; message: string };

export type CheckView = {
  id: string;
  supplierId: number | null;
  /** שם הספק, או שם המוטב כשאין ספק מקושר. */
  partyName: string;
  linked: boolean;
  amount: number;
  dueDate: IsoDate;
  checkNumber: string | null;
  bankName: string | null;
  notes: string | null;
  source: "import" | "manual" | "scan";
  direction: "outgoing" | "incoming";
  state: CheckState;
  editedManually: boolean;
};

export type SupplierOption = { id: number; name: string };

export type SupplierListItem = {
  id: number;
  name: string;
  balance: number;
  openChecks: number;
};

export type FinanceOverview = {
  today: IsoDate;
  upcoming: UpcomingSummary;
  /** סך היתרות של הספקים ברשימה. */
  totalDebt: number;
  /** השיקים של שבעת הימים הקרובים. */
  weekChecks: CheckView[];
  /** ספקים עם יתרה, ממוינים. */
  suppliers: SupplierListItem[];
  /** ספקים שהיתרה שלהם אפס. */
  settled: SupplierListItem[];
  /** שיקים פתוחים בלי ספק מקושר: לא נכללים באף יתרה. */
  unlinked: { count: number; total: number };
  /** אין במערכת אף שיק ואף תנועה. */
  isEmpty: boolean;
};

export type LedgerEntryView = {
  key: string;
  date: IsoDate;
  source: LedgerSource;
  title: string;
  ref: string | null;
  note: string | null;
  debit: number;
  credit: number;
  /** כמה התנועה משנה את היתרה. 0 = לא נספרת. */
  effect: number;
  /** למה לא נספרת. null כשהיא נספרת. */
  notCounted: string | null;
  /** מזהה למחיקה, רק לתנועה ידנית. */
  manualId: string | null;
};

export type SupplierLedgerData = {
  supplier: { id: number; name: string };
  balance: SupplierBalance;
  lines: BalanceLine[];
  view: "balance" | "all";
  entries: LedgerEntryView[];
  /** רק בתצוגת "כל התנועות". */
  page: number;
  pageCount: number;
  total: number;
};

export type ChecksView = "open" | "paid" | "canceled";

export type ChecksScreenData = {
  today: IsoDate;
  view: ChecksView;
  /** בתצוגת "עתידיים": לפי שבוע. */
  weeks: Array<WeekGroup<CheckView>>;
  /** בשאר התצוגות: רשימה שטוחה. */
  checks: CheckView[];
  total: number;
  totalAmount: number | null;
  page: number;
  pageCount: number;
  suppliers: SupplierOption[];
};

export type CheckFlowData = { today: IsoDate; flow: CheckFlow; checksByDay: Record<IsoDate, CheckView[]> };

export type ImportPreviewRow = { line: number; partyName: string; linked: boolean; amount: number; dueDate: IsoDate; checkNumber: string };

export type CheckImportPreview = {
  fileName: string;
  /** כשיש חסם אי אפשר לאשר. */
  blocker: string | null;
  rowsInFile: number;
  added: { count: number; total: number; sample: ImportPreviewRow[] };
  identical: number;
  protectedRows: { count: number; sample: ImportPreviewRow[] };
  removed: { count: number; total: number; sample: ImportPreviewRow[] };
  rejected: Array<{ line: number; reason: string; text: string }>;
  unlinked: number;
  /** חתימה של התוכנית. האישור נשלח איתה, ואם המצב השתנה בינתיים הוא נדחה. */
  token: string;
};

export type ImportPreviewResult = { ok: true; preview: CheckImportPreview } | { ok: false; message: string };

export type ReconciliationView = {
  fileName: string;
  range: { from: IsoDate; to: IsoDate };
  theirClosing: number | null;
  closingFrom: "column" | "sum" | null;
  ourBalance: number;
  /** היתרה אצל הספק פחות היתרה אצלנו. null כשאין יתרה בקובץ. */
  balanceDiff: number | null;
  matched: ReconPair[];
  amountDiff: ReconPair[];
  missingOurs: ReconRow[];
  missingTheirs: ReconRow[];
  totals: { missingOurs: number; missingTheirs: number; amountDiff: number };
  rejected: Array<{ line: number; reason: string; text: string }>;
};

export type ReconciliationResult = { ok: true; result: ReconciliationView } | { ok: false; message: string };
