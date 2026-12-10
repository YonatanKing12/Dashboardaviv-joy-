/**
 * ממשק הכתיבה של הצינור. המימוש האמיתי ב-supabase.ts, מעל הפונקציות שבסכמה ingest
 * (supabase/migrations/20261209000020_ingest_api.sql); הבדיקות רצות מול MemoryDb.
 * כל מה שהצינור עושה במסד עובר דרך הממשק הזה, כדי שהתזמור ייבדק בלי מסד.
 */
import type { FileKind } from "../file-kinds";
import type {
  EmployeeInsert,
  EmployeeLink,
  ExistingEmployee,
  ExistingStore,
  ExistingSupplier,
  ProductCostRow,
  ProductUpsert,
  StoreUpsert,
  SupplierUpsert,
} from "../resolve";
import type {
  CostSource,
  DepartmentRow,
  ParseIssue,
  ProductCostCoreRow,
  ProductGroupRow,
  ProductSupplierCoreRow,
  RawLine,
  ReceiptDocCore,
  SaleLineCoreRow,
  SalesDailyCoreRow,
  StockDailyCoreRow,
  TransferCoreRow,
} from "../types";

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

/**
 * documents ו-lines: כמה תעודות ושורות נכתבו. removedLines: שורות שהיו בגרסה הקודמת של
 * תעודה ואינן בחדשה, ונמחקו. keptLines: שורות כאלה שנשארו, כי החלטה במסך התעודות
 * מצביעה עליהן.
 */
export type ReceiptsWriteResult = {
  documents: number;
  lines: number;
  removedLines: number;
  keptLines: number;
  /**
   * מספרי תעודות שלא עודכנו: נשלחו שוב כשבמספר שורה שיש עליו החלטה נמצא עכשיו פריט אחר.
   * עדכון היה מעביר את ההחלטה בשקט לפריט האחר. התעודה נשארת כפי שהייתה.
   */
  conflictDocs: string[];
};

/** written: שורות עלות שנוספו או עודכנו. unchanged: לא נכתבו, כי העלות לא השתנתה. */
export type CostsWriteResult = { written: number; unchanged: number };

/** כמה שורות מכירה קיבלו עלות, ומה היום המוקדם ביותר שבו זה קרה (null: אף שורה). */
export type CostFillResult = { salesDaily: number; saleLines: number; firstDate: string | null };

export interface IngestDb {
  // ── ריצות ──
  /**
   * פותח ריצה, בפעולה אחת: ריצה שנשארה "רצה" יותר מ-staleAfterMinutes (ריצה שנקטעה)
   * נסגרת כנכשלת, ואם ריצה אחרת עדיין פעילה מוחזר null ולא נפתחת ריצה. הבדיקה
   * והפתיחה הן פעולה אחת כדי ששתי קריאות בו זמנית לא יפתחו שתיהן ריצה.
   */
  startRun(input: { trigger: RunTrigger; from: string; to: string; staleAfterMinutes: number }): Promise<number | null>;
  finishRun(runId: number, outcome: RunOutcome): Promise<void>;

  // ── raw ──
  /** קבצים שכבר נחתו, מתאריך נתון והלאה. */
  listLandedFiles(fromDate: string): Promise<LandedFile[]>;
  /** פותח קובץ ומוחק את הקודם לאותו סוג ותאריך. הריצה חייבת להיות פעילה. */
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
  loadSuppliers(): Promise<ExistingSupplier[]>;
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
  /** לפי מספר הספק. נכתבים רק המזהה הפנימי והשם. מחזיר כמה שורות נוספו או השתנו. */
  upsertSuppliers(rows: readonly SupplierUpsert[]): Promise<number>;
  /**
   * לפי (מוצר, ספק). נכתב רק סימון "ספק ראשי"; עלות ומק"ט ספק לא נשלחים ולא משתנים.
   * קישור שאינו ברשימה לא נמחק. מחזיר כמה שורות נוספו או השתנו.
   */
  upsertProductSuppliers(rows: readonly ProductSupplierCoreRow[]): Promise<number>;

  // ── core: עובדות (החלפת יום שלם) ──
  /**
   * מחליף את היום בפעולה אחת: שורות היום נמחקות והחדשות נכנסות, ומי שקורא באמצע
   * רואה את היום הישן או את החדש. `rows` ריק נדחה: יום ריק לא מוחק יום קיים.
   * `removed` = שורות ישנות שאינן בקובץ החדש.
   */
  replaceSalesDay(date: string, rows: readonly SalesDailyCoreRow[], runId: number): Promise<DayReplaceResult>;
  replaceSaleLinesDay(date: string, rows: readonly SaleLineCoreRow[], runId: number): Promise<DayReplaceResult>;
  /** תמונת המלאי של יום אחד, באותם כללים: היום מוחלף בפעולה אחת, ורשימה ריקה נדחית. */
  replaceStockDay(date: string, rows: readonly StockDailyCoreRow[], runId: number): Promise<DayReplaceResult>;

  // ── core: תעודות ──
  /**
   * תעודות כניסה והחזרות לספק, בפעולה אחת. כל תעודה נכתבת לפי המפתח הטבעי שלה (סוג
   * ומזהה): תעודה שנשלחה שוב מחליפה את עצמה, ותעודות שאינן ברשימה לא נוגעים בהן.
   * אין מחיקת תעודות. יום הכניסה של תעודה קיימת אינו זז קדימה.
   */
  upsertReceipts(docs: readonly ReceiptDocCore[], runId: number): Promise<ReceiptsWriteResult>;
  /** ההעברות של יום אחד, בהחלפת יום שלם ובאותם כללים כמו המכר: רשימה ריקה נדחית. */
  replaceTransfersDay(date: string, rows: readonly TransferCoreRow[], runId: number): Promise<DayReplaceResult>;

  // ── core: עלות ──
  /**
   * עלות "קנייה אחרונה" של יום אחד, מהמחירון או מתעודות הכניסה. שורה נכתבת רק כשהעלות
   * שונה מהאחרונה שבתוקף באותו יום; באותו יום תעודה גוברת על המחירון. אין מחיקה,
   * וימים מאוחרים יותר אינם נוגעים. רשימה ריקה נדחית.
   */
  upsertProductCosts(
    date: string,
    source: CostSource,
    rows: readonly ProductCostCoreRow[],
    runId: number,
  ): Promise<CostsWriteResult>;
  /**
   * משלים עלות לשורות מכירה שאין להן, מהתאריך הנתון והלאה, לפי העלות שבתוקף ביום
   * המכירה. עלות שכבר רשומה אינה משתנה, והיסטוריה מהמערכת הישנה אינה נוגעת.
   */
  fillSalesCosts(fromDate: string, runId: number): Promise<CostFillResult>;

  // ── mart ותחזוקה ──
  /** מרענן את mart מהתאריך הנתון. מחזיר את פירוט השלבים של mart.refresh_all. */
  refreshMart(since: string | null): Promise<unknown>;
  /** מעדכן את mart.data_status. נקרא אחרי שהריצה נסגרה, כדי שהמסכים יראו את מצבה הסופי. */
  refreshDataStatus(): Promise<void>;
  /** מוחק מ-raw קבצים שעברו את תקופת השמירה. מחזיר כמה קבצים נמחקו. */
  purgeExpired(): Promise<number>;
}
