/**
 * הטיפוסים של מודול כספים.
 *
 * החלק הראשון: שורות כפי שהן מגיעות מהמסד, כתובות ידנית לפי קובצי ההגירה
 * (0008_app_finance.sql, 0015_views.sql). סכום מגיע כמחרוזת או כמספר.
 * החלק השני: מה שהרכיבים מקבלים, אחרי המרה. סכומים הם תמיד number.
 */
import type { CheckFlow, CheckState, CheckStatus, WeekGroup } from "./domain/check-flow";
import type { IsoDate } from "./domain/dates";
import type { RawAmount } from "./domain/money";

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

/** mart.suppliers */
export type SupplierRow = { id: number; comax_code: number | null; name: string; is_placeholder: boolean; is_active: boolean };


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
