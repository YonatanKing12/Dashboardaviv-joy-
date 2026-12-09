/**
 * ממשק הכתיבה של הצינור. המימוש האמיתי ב-supabase.ts; הבדיקות רצות מול MemoryDb.
 * כל מה שהצינור עושה במסד עובר דרך הממשק הזה, כדי שהתזמור ייבדק בלי מסד.
 */
import type { FileKind } from "../file-kinds";
import type {
  EmployeeInsert,
  EmployeeLink,
  ExistingEmployee,
  ExistingStore,
  ProductCostRow,
  ProductUpsert,
  StoreUpsert,
} from "../resolve";
import type { DepartmentRow, ParseIssue, ProductGroupRow, RawLine, SaleLineCoreRow, SalesDailyCoreRow } from "../types";

export type RunTrigger = "cron" | "manual" | "backfill";
export type RunStatus = "success" | "partial" | "failed";
export type RunStep = "pull" | "raw" | "core" | "mart";

export type RunOutcome = {
  status: RunStatus;
  filesExpected: number;
  filesPulled: number;
  rowsRaw: number;
  rowsCore: number;
  rowsFailed: number;
  failedStep: RunStep | null;
  errorMessage: string | null;
  /** פירוט לכל שלב. נשמר ב-raw.ingest_runs.steps. */
  steps: unknown[];
};

export type LandedFile = {
  kind: FileKind;
  businessDate: string;
  sha256: string;
  sizeBytes: number;
  parseStatus: "landed" | "parsed" | "failed" | "skipped";
  rowsFailed: number | null;
};

export type FileParseStatus = "landed" | "parsed" | "failed" | "skipped";

export type FileOutcome = {
  lineCount: number;
  parseStatus: FileParseStatus;
  rowsParsed: number | null;
  rowsFailed: number | null;
  errorMessage: string | null;
};

export type DayReplaceResult = { written: number; removed: number };

export interface IngestDb {
  // ── ריצות ──
  /** מסמן כנכשלת כל ריצה שנשארה "רצה" יותר מ-olderThanMinutes (ריצה שנקטעה). */
  failStaleRuns(olderThanMinutes: number): Promise<number>;
  hasRunningRun(): Promise<boolean>;
  startRun(input: { trigger: RunTrigger; from: string; to: string }): Promise<number>;
  finishRun(runId: number, outcome: RunOutcome): Promise<void>;

  // ── raw ──
  /** קבצים שכבר נחתו, מתאריך נתון והלאה. */
  listLandedFiles(fromDate: string): Promise<LandedFile[]>;
  /** raw.begin_file(): פותח קובץ ומוחק את הקודם לאותו סוג ותאריך. */
  beginFile(input: {
    runId: number;
    kind: FileKind;
    fileName: string;
    businessDate: string;
    sha256: string;
    sizeBytes: number;
  }): Promise<{ fileId: number; storeLines: boolean }>;
  insertFileLines(fileId: number, lines: readonly RawLine[]): Promise<void>;
  insertParseErrors(fileId: number, issues: readonly ParseIssue[]): Promise<void>;
  finishFile(fileId: number, outcome: FileOutcome): Promise<void>;

  // ── קריאת מפות ──
  loadStores(): Promise<ExistingStore[]>;
  loadEmployees(): Promise<ExistingEmployee[]>;
  /** מפה ממזהה הפריט בקומקס למזהה המוצר במסד. */
  loadProductIds(): Promise<Map<number, number>>;
  loadDepartmentIds(): Promise<Set<number>>;
  loadProductGroupIds(): Promise<Set<number>>;
  /** כל שורות העלות של המוצרים האלה שבתוקף עד התאריך. */
  loadProductCosts(productIds: readonly number[], onDate: string): Promise<ProductCostRow[]>;

  // ── core: ישויות אב (upsert לפי המפתח הטבעי) ──
  upsertDepartments(rows: readonly DepartmentRow[]): Promise<number>;
  upsertProductGroups(rows: readonly ProductGroupRow[]): Promise<number>;
  /** pseudo נכתבים עם is_pseudo = true. ב-regular העמודה לא נשלחת ולכן לא משתנה. */
  upsertProducts(regular: readonly ProductUpsert[], pseudo: readonly ProductUpsert[]): Promise<number>;
  /** יוצר מוצר זמני לפריט שנמכר ואינו ב-Prt. מוצר קיים לא משתנה. */
  ensureProducts(stubs: readonly { comax_item_id: number; name: string }[]): Promise<number>;
  upsertStores(rows: readonly StoreUpsert[]): Promise<number>;
  upsertEmployees(links: readonly EmployeeLink[], inserts: readonly EmployeeInsert[]): Promise<number>;

  // ── core: עובדות (החלפת יום שלם) ──
  /** כותב את שורות היום ומוחק שורות של אותו יום שאינן מהריצה הזו. */
  replaceSalesDay(date: string, rows: readonly SalesDailyCoreRow[], runId: number): Promise<DayReplaceResult>;
  replaceSaleLinesDay(date: string, rows: readonly SaleLineCoreRow[], runId: number): Promise<DayReplaceResult>;

  // ── mart ותחזוקה ──
  /** mart.refresh_all(p_since). מחזיר את פירוט השלבים שהפונקציה מחזירה. */
  refreshMart(since: string | null): Promise<unknown>;
  /** mart.refresh_data_status(): אחרי שהריצה נסגרה, כדי שהמסכים יראו את מצבה הסופי. */
  refreshDataStatus(): Promise<void>;
  /** raw.purge_expired(). מחזיר כמה קבצים נמחקו. */
  purgeExpired(): Promise<number>;
}
