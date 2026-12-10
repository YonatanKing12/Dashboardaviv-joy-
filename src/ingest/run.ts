/**
 * התזמור של הצינור הלילי (ARCHITECTURE סעיף 6.2):
 *   1. משיכה מה-FTP    2. נחיתה ב-raw    3. פענוח ועדכון core
 *   4. ריענון mart      5. רישום הריצה ב-raw.ingest_runs
 *
 * מה נחשב הצלחה:
 *   success  כל מה שתוכנן נמשך ונכתב, ואף שורת תנועה לא נדחתה.
 *   partial  הריצה הסתיימה, אבל משהו חסר: יום בלי קובצי מכירות, שורות מכירה
 *            שנדחו (למשל מחסן לא מוכר), קובץ שלא פוענח, או שנגמר הזמן לפני שכל
 *            הימים טופלו. המסכים ממשיכים להציג "מעודכן עד" לפי ההצלחה האחרונה.
 *   failed   שלב נכשל (FTP, כתיבה ל-raw או ל-core, ריענון mart). הריצה נעצרת,
 *            והשלב והשגיאה נרשמים. שום דבר לא מסומן כתקין.
 *            יוצאים מן הכלל: תמונת המלאי, תעודות ההעברה וקובצי הספקים. המכירות אינן
 *            תלויות בהם, ולכן כישלון בהם נרשם (שלב step_failed), הריצה חלקית, וממשיכים.
 *
 * שורות שנדחו בקובצי אב (למשל פריט בלי מזהה) נספרות ב-rows_failed ונרשמות ב-
 * raw.parse_errors, אבל לא מורידות את הריצה ל-partial: שורה פגומה אחת ב-Prt.txt
 * הייתה משאירה את "מעודכן עד" תקוע לתמיד.
 *
 * מלאי: קובץ היתרות (Prt_ItrotStore) נבדק בכל ריצה, וכשתוכנו השתנה הוא נכתב כתמונת
 * מלאי של היום שבו קומקס כתב אותו (processStockSnapshot). ימים קודמים לא נמחקים.
 *
 * תעודות: תעודות הכניסה (Doc270_Lines, עם DailyBuy שממנו נגזרים המחסן והספק) וההחזרות
 * לספק נכתבות תעודה אחר תעודה (processPurchases); תעודות ההעברה (470) בהחלפת יום שלם
 * (processTransfers). תעודה שאי אפשר לקבוע לה מחסן או ספק אינה נכתבת ונרשמת כשגיאה.
 *
 * עלות: המחירון "קנייה אחרונה" (PriceListsItems, מחירון 5) ותעודות הכניסה של היום נכתבים
 * ל-core.product_costs לפני קובצי המכירות של אותו יום, כך שמכירה מקבלת את העלות שבתוקף
 * ביום שלה. בסוף הריצה מושלמת עלות לשורות מכירה שנטענו בלי עלות (fillSalesCosts): רק
 * שורות ריקות, ורק מעלות שכבר הייתה בתוקף ביום המכירה. עלות רשומה אינה משתנה בדיעבד.
 *
 * הרצה חוזרת: קובץ שכבר נחת ופוענח בלי שגיאות, ותוכנו לא השתנה (sha256), מדולג.
 * קובץ שהשתנה מחליף את היום שלו ב-raw וב-core. לכן אותה ריצה פעמיים נותנת אותה
 * תוצאה, והשלמת טווח שנקטעה ממשיכה מהמקום שבו נעצרה.
 */
import { createHash } from "node:crypto";
import { addDays } from "./dates";
import type { FileOutcome, IngestDb, LandedFile, RunStatus, RunStep, RunTrigger } from "./db/port";
import type { FileKind } from "./file-kinds";
import { fileKindDef } from "./file-kinds";
import { FtpFileMissingError, type FtpClient } from "./ftp/client";
import { parseAgents, parseDepartments, parseProductGroups, parseProducts, parseStores } from "./parsers/masters";
import { LAST_PURCHASE_LIST_ID, parsePriceListItems } from "./parsers/prices";
import {
  parseDailyBuy,
  parseReceiptLines,
  parseSupplierReturnHeaders,
  parseSupplierReturnLines,
} from "./parsers/receipts";
import { parseDailySales, parseKupaHeaders, parseKupaLines } from "./parsers/sales";
import { parseStockBalances } from "./parsers/stock";
import { parseProductSuppliers, parseSuppliers } from "./parsers/suppliers";
import { parseTransferHeaders, parseTransferLines } from "./parsers/transfers";
import { earliestRelevantDate, landedKey, planWork, type DateRange, type PlannedFile } from "./plan";
import {
  planEmployeeUpserts,
  planProductUpserts,
  planStoreUpserts,
  planSupplierUpserts,
  massCostChange,
  receiptCosts,
  resolveDailySales,
  resolveLastPurchaseCosts,
  resolveProductSuppliers,
  resolveReceipts,
  resolveSaleLines,
  resolveStockSnapshot,
  resolveSupplierReturns,
  resolveTransfers,
  returnMovements,
  snapshotDate,
  unitCostsOn,
  unknownItemIds,
} from "./resolve";
import { canReplaceDay } from "./row-policy";
import { decodeFileBytes, isBlankText, splitLines } from "./text";
import type {
  DailyBuyRow,
  ParseIssue,
  ParseResult,
  RawLine,
  ReceiptLineRow,
  SupplierReturnHeaderRow,
  SupplierReturnLineRow,
  UnitCost,
} from "./types";

export const DEFAULT_LOOKBACK_DAYS = 3;
/** אחרי כמה זמן מפסיקים להתחיל עבודה חדשה, כדי לסיים מסודר לפני מגבלת הזמן של הנתיב. */
export const DEFAULT_BUDGET_MS = 200_000;
/** ריצה ש"רצה" יותר מזה נחשבת ריצה שנקטעה. */
export const STALE_RUN_MINUTES = 20;
/** כמה שמות של קבצים לא מוכרים נרשמים בריצה. */
export const MAX_UNRECOGNIZED_NAMES = 80;
/** כמה בעיות נרשמות ב-raw.parse_errors לכל קובץ. מעבר לזה נרשמת שורת סיכום אחת. */
export const MAX_ISSUES_PER_FILE = 500;

export type IngestDeps = {
  /** נקרא פעם אחת, בתחילת שלב המשיכה. כישלון בחיבור נרשם ככישלון של הריצה. */
  connectFtp: () => Promise<FtpClient>;
  db: IngestDb;
  /** שעון במילישניות. ברירת מחדל: Date.now. */
  clock?: () => number;
};

export type IngestOptions = {
  trigger: RunTrigger;
  /** היום לפי ישראל, YYYY-MM-DD. */
  today: string;
  /** טווח מפורש להשלמה. בלי טווח: היום, הימים האחרונים, וכל מה שעוד לא נאסף. */
  range?: DateRange;
  lookbackDays?: number;
  budgetMs?: number;
};

export type IngestSummary = {
  /** busy = ריצה אחרת פעילה, ולא נפתחה ריצה חדשה. */
  status: RunStatus | "busy";
  runId: number | null;
  window: DateRange;
  failedStep: RunStep | null;
  error: string | null;
  filesExpected: number;
  filesPulled: number;
  filesUnchanged: number;
  rowsRaw: number;
  rowsCore: number;
  rowsFailed: number;
  /** קובצי מכירות שחסרים לימים שעברו, בצורת "סוג תאריך". */
  missing: string[];
  /** ימים שלא טופלו כי נגמר הזמן. הרצה נוספת ממשיכה מהם. */
  remainingDates: string[];
  notes: string[];
  durationMs: number;
};

class StepError extends Error {
  constructor(
    public readonly step: RunStep,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = "StepError";
  }
}

async function inStep<T>(step: RunStep, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof StepError) throw error;
    throw new StepError(step, error);
  }
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function countRejected(issues: readonly ParseIssue[]): number {
  return issues.reduce((n, issue) => n + (issue.severity === "rejected" ? 1 : 0), 0);
}

function capIssues(issues: readonly ParseIssue[]): ParseIssue[] {
  if (issues.length <= MAX_ISSUES_PER_FILE) return [...issues];
  // השורות שנדחו קודם: הן אלה שחסרות בנתונים.
  const sorted = [...issues].sort((a, b) => Number(b.severity === "rejected") - Number(a.severity === "rejected"));
  const kept = sorted.slice(0, MAX_ISSUES_PER_FILE);
  kept.push({
    lineNo: null,
    severity: "warning",
    reason: `ועוד ${issues.length - MAX_ISSUES_PER_FILE} בעיות שלא נרשמו אחת אחת`,
  });
  return kept;
}

type Landed = { fileId: number; storeLines: boolean; lines: RawLine[]; text: string };

export async function runIngest(deps: IngestDeps, options: IngestOptions): Promise<IngestSummary> {
  const { db } = deps;
  const clock = deps.clock ?? Date.now;
  const startedAt = clock();
  const lookbackDays = options.lookbackDays ?? DEFAULT_LOOKBACK_DAYS;
  const budgetMs = options.budgetMs ?? DEFAULT_BUDGET_MS;
  const planOptions = { today: options.today, range: options.range, lookbackDays };
  const window: DateRange = options.range ?? { from: addDays(options.today, -lookbackDays), to: options.today };

  const summary: IngestSummary = {
    status: "success",
    runId: null,
    window,
    failedStep: null,
    error: null,
    filesExpected: 0,
    filesPulled: 0,
    filesUnchanged: 0,
    rowsRaw: 0,
    rowsCore: 0,
    rowsFailed: 0,
    missing: [],
    remainingDates: [],
    notes: [],
    durationMs: 0,
  };
  const steps: Record<string, unknown>[] = [];
  const touchedDates = new Set<string>();
  let coreTouched = false;
  let degraded = false; // משהו חסר או נדחה: הריצה תסתיים כ-partial
  /** היום המוקדם ביותר שנכתבה לו עלות בריצה הזו. ממנו מושלמת עלות למכירות שכבר נטענו. */
  const costsWritten: { from: string | null } = { from: null };
  const noteCosts = (date: string, written: number) => {
    if (written > 0 && (costsWritten.from === null || date < costsWritten.from)) costsWritten.from = date;
  };

  // פעולה אחת במסד: סוגרת ריצה שנקטעה, ופותחת ריצה רק אם אין ריצה פעילה אחרת.
  const opened = await db.startRun({
    trigger: options.trigger,
    from: window.from,
    to: window.to,
    staleAfterMinutes: STALE_RUN_MINUTES,
  });
  if (opened === null) {
    return { ...summary, status: "busy", notes: ["ריצה אחרת של הצינור פעילה כרגע"], durationMs: clock() - startedAt };
  }
  const runId = opened;
  summary.runId = runId;

  const outOfTime = () => clock() - startedAt > budgetMs;
  const timed = async <T>(step: string, info: () => Record<string, unknown>, work: () => Promise<T>): Promise<T> => {
    const t = clock();
    try {
      return await work();
    } finally {
      steps.push({ step, ms: clock() - t, ...info() });
    }
  };

  // ── עזרי קובץ ──

  async function download(ftp: FtpClient, file: PlannedFile): Promise<Uint8Array | null> {
    try {
      return await inStep("pull", () => ftp.download(file.name));
    } catch (error) {
      // הקובץ היה ברשימה ונעלם עד ההורדה: קומקס מחק או מחליף אותו ברגע זה.
      if (error instanceof StepError && error.cause instanceof FtpFileMissingError) {
        summary.notes.push(`${file.name}: נעלם מהשרת בזמן הריצה`);
        degraded = true;
        return null;
      }
      throw error;
    }
  }

  async function land(file: PlannedFile, businessDate: string, bytes: Uint8Array, sha: string): Promise<Landed> {
    const { text } = decodeFileBytes(bytes);
    const lines = splitLines(text);
    const begun = await inStep("raw", async () => {
      const result = await db.beginFile({
        runId,
        kind: file.kind,
        fileName: file.name,
        businessDate,
        sha256: sha,
        sizeBytes: bytes.length,
      });
      if (result.storeLines) await db.insertFileLines(result.fileId, lines);
      return result;
    });
    summary.filesPulled += 1;
    if (begun.storeLines) summary.rowsRaw += lines.length;
    return { fileId: begun.fileId, storeLines: begun.storeLines, lines, text };
  }

  async function closeFile(landed: Landed, outcome: Omit<FileOutcome, "lineCount">, issues: readonly ParseIssue[]) {
    summary.rowsFailed += countRejected(issues);
    await inStep("raw", async () => {
      if (issues.length > 0) await db.insertParseErrors(landed.fileId, capIssues(issues));
      await db.finishFile(landed.fileId, { lineCount: landed.lines.length, ...outcome });
    });
  }

  /** מריץ כתיבה ל-core. אם היא נכשלת, הקובץ מסומן כנכשל לפני שהריצה נעצרת. */
  async function writeCore<T>(landedFiles: readonly Landed[], work: () => Promise<T>): Promise<T> {
    try {
      return await inStep("core", work);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      for (const landed of landedFiles) {
        await db
          .finishFile(landed.fileId, {
            lineCount: landed.lines.length,
            parseStatus: "failed",
            rowsParsed: null,
            rowsFailed: null,
            errorMessage: message.slice(0, 500),
          })
          .catch(() => undefined);
      }
      throw error;
    }
  }

  /**
   * שלב שהמכירות אינן תלויות בו: תמונת המלאי, תעודות ההעברה, והספקים. כישלון בו נרשם,
   * הריצה מסומנת חלקית, וממשיכים. בלי זה, קובץ אחד שנכשל כל לילה (קובץ היתרות נושא את
   * ה-1 בחודש ומעובד לפני הימים האחרונים, ונבדק בכל ריצה) היה עוצר את הריצה לפני
   * המכירות של היום, לילה אחרי לילה. הקובץ עצמו כבר סומן כנכשל (writeCore), ולכן הוא
   * נמשך שוב בריצה הבאה. המחירון ותעודות הכניסה אינם כאן: הם קובעים את עלות המכירות.
   */
  async function nonBlocking(what: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      if (!(error instanceof StepError)) throw error;
      degraded = true;
      const message = error.message.slice(0, 300);
      summary.notes.push(`${what}: נכשל בשלב ${error.step} (${message}). הריצה המשיכה בלעדיו`);
      steps.push({ step: "step_failed", what, failedStep: error.step, error: message });
    }
  }

  // ── קובצי אב ──

  async function processMaster(ftp: FtpClient, file: PlannedFile): Promise<void> {
    const bytes = await download(ftp, file);
    if (bytes === null) return;
    const { text } = decodeFileBytes(bytes);
    if (isBlankText(text)) {
      summary.notes.push(`${file.name}: הקובץ ריק ולא נקלט`);
      return;
    }
    const landed = await land(file, options.today, bytes, sha256Hex(bytes));
    const doneStatus = landed.storeLines ? "parsed" : "skipped";

    if (fileKindDef(file.kind).handling === "land") {
      await closeFile(
        landed,
        { parseStatus: landed.storeLines ? "landed" : "skipped", rowsParsed: null, rowsFailed: null, errorMessage: null },
        [],
      );
      return;
    }

    let issues: ParseIssue[] = [];
    let rowsParsed = 0;
    let written = 0;

    switch (file.kind) {
      case "departments": {
        const parsed = parseDepartments(landed.text);
        issues = parsed.issues;
        rowsParsed = parsed.rows.length;
        written = await writeCore([landed], () => db.upsertDepartments(parsed.rows));
        break;
      }
      case "prt_groups": {
        const parsed = parseProductGroups(landed.text);
        issues = parsed.issues;
        rowsParsed = parsed.rows.length;
        written = await writeCore([landed], () => db.upsertProductGroups(parsed.rows));
        break;
      }
      case "prt": {
        const parsed = parseProducts(landed.text);
        rowsParsed = parsed.rows.length;
        written = await writeCore([landed], async () => {
          const [departments, groups] = await Promise.all([db.loadDepartmentIds(), db.loadProductGroupIds()]);
          const plan = planProductUpserts(parsed.rows, { departments, groups });
          issues = [...parsed.issues, ...plan.issues];
          return db.upsertProducts(plan.regular, plan.pseudo);
        });
        break;
      }
      case "store": {
        const parsed = parseStores(landed.text);
        rowsParsed = parsed.rows.length;
        written = await writeCore([landed], async () => {
          const plan = planStoreUpserts(parsed.rows, await db.loadStores());
          issues = [...parsed.issues, ...plan.issues];
          return db.upsertStores(plan.upserts);
        });
        break;
      }
      case "sochen": {
        const parsed = parseAgents(landed.text);
        rowsParsed = parsed.rows.length;
        written = await writeCore([landed], async () => {
          const plan = planEmployeeUpserts(parsed.rows, await db.loadEmployees());
          issues = [...parsed.issues, ...plan.issues];
          return db.upsertEmployees(plan.links, plan.inserts);
        });
        break;
      }
      case "suppliers": {
        const parsed = parseSuppliers(landed.text);
        rowsParsed = parsed.rows.length;
        written = await writeCore([landed], async () => {
          const plan = planSupplierUpserts(parsed.rows, await db.loadSuppliers());
          issues = [...parsed.issues, ...plan.issues];
          return db.upsertSuppliers(plan.upserts);
        });
        break;
      }
      case "prt_spk": {
        const parsed = parseProductSuppliers(landed.text);
        rowsParsed = parsed.rows.length;
        written = await writeCore([landed], async () => {
          const [productIds, suppliers] = await Promise.all([db.loadProductIds(), db.loadSuppliers()]);
          const supplierIds = new Map<number, number>();
          for (const s of suppliers) if (s.comaxSupplierId !== null) supplierIds.set(s.comaxSupplierId, s.id);
          const resolved = resolveProductSuppliers(parsed.rows, { productIds, supplierIds });
          issues = [...parsed.issues, ...resolved.issues];
          return db.upsertProductSuppliers(resolved.rows);
        });
        break;
      }
      default:
        throw new StepError("core", new Error(`אין מפענח לסוג ${file.kind}`));
    }

    summary.rowsCore += written;
    coreTouched = coreTouched || written > 0;

    if (rowsParsed === 0) {
      // יש בקובץ שורות ואף אחת לא פוענחה: כנראה המבנה אינו כפי שהונח.
      degraded = true;
      summary.notes.push(`${file.name}: אף שורה לא פוענחה. ייתכן שמבנה הקובץ שונה מהמתועד`);
      await closeFile(
        landed,
        {
          parseStatus: "failed",
          rowsParsed: 0,
          rowsFailed: countRejected(issues),
          errorMessage: "אף שורה לא פוענחה",
        },
        issues,
      );
      return;
    }
    await closeFile(
      landed,
      { parseStatus: doneStatus, rowsParsed, rowsFailed: countRejected(issues), errorMessage: null },
      issues,
    );
  }

  // ── קובצי תנועות ──

  type Lookups = {
    storeIds: Map<number, number>;
    productIds: Map<number, number>;
    employeeIds: Map<number, number>;
    /** מהמזהה הפנימי של הספק בקומקס למזהה במסד. */
    supplierIds: Map<number, number>;
    /** המספרים הפנימיים של מחסני איזון הספירות: תעודת 470 מולם היא תיקון ספירה. */
    adjustmentStoreIds: Set<number>;
  };

  async function loadLookups(): Promise<Lookups> {
    return inStep("core", async () => {
      const [stores, employees, suppliers, productIds] = await Promise.all([
        db.loadStores(),
        db.loadEmployees(),
        db.loadSuppliers(),
        db.loadProductIds(),
      ]);
      const storeIds = new Map<number, number>();
      const adjustmentStoreIds = new Set<number>();
      for (const s of stores) {
        if (s.comaxStoreId === null) continue;
        storeIds.set(s.comaxStoreId, s.id);
        if (s.isStockAdjustment) adjustmentStoreIds.add(s.comaxStoreId);
      }
      const employeeIds = new Map<number, number>();
      for (const e of employees) if (e.comaxAgentId !== null) employeeIds.set(e.comaxAgentId, e.id);
      const supplierIds = new Map<number, number>();
      for (const sup of suppliers) if (sup.comaxSupplierId !== null) supplierIds.set(sup.comaxSupplierId, sup.id);
      return { storeIds, productIds, employeeIds, supplierIds, adjustmentStoreIds };
    });
  }

  /** פריט שנמכר ואינו ב-Prt.txt מקבל מוצר זמני, כדי שהמכירה לא תיעלם מהסכומים. */
  async function ensureProducts(lookups: Lookups, rows: readonly { comaxItemId: number }[]): Promise<ParseIssue[]> {
    const unknown = unknownItemIds(rows, lookups.productIds);
    if (unknown.length === 0) return [];
    await db.ensureProducts(unknown.map((id) => ({ comax_item_id: id, name: `פריט ${id} (לא בקובץ הפריטים)` })));
    lookups.productIds = await db.loadProductIds();
    const shown = unknown.slice(0, 20).join(", ");
    return [
      {
        lineNo: null,
        severity: "warning",
        reason: `${unknown.length} פריטים אינם ב-Prt.txt ונרשמו כמוצרים זמניים: ${shown}${unknown.length > 20 ? "…" : ""}`,
      },
    ];
  }

  async function costsFor(
    lookups: Lookups,
    rows: readonly { comaxItemId: number }[],
    date: string,
  ): Promise<Map<number, UnitCost>> {
    const ids = new Set<number>();
    for (const row of rows) {
      const id = lookups.productIds.get(row.comaxItemId);
      if (id !== undefined) ids.add(id);
    }
    if (ids.size === 0) return new Map();
    return unitCostsOn(await db.loadProductCosts([...ids], date), date);
  }

  function unchanged(landedFiles: ReadonlyMap<string, LandedFile>, kind: FileKind, date: string, sha: string): boolean {
    const prev = landedFiles.get(landedKey(kind, date));
    return prev !== undefined && prev.sha256 === sha && prev.parseStatus === "parsed" && (prev.rowsFailed ?? 0) === 0;
  }

  function noteEmpty(file: PlannedFile, date: string): void {
    summary.notes.push(`${file.name}: הקובץ ריק ולא נקלט`);
    if (date < options.today) {
      degraded = true;
      summary.missing.push(`${file.kind} ${date}`);
    }
  }

  /**
   * המחירון "קנייה אחרונה" של יום אחד → core.product_costs. הקובץ כולו נוחת ב-raw (כל
   * המחירונים), ורק מחירון העלות נכתב ל-core. קובץ שאין בו אף שורה של המחירון הזה אינו
   * כותב דבר: עלות קיימת נשארת כפי שהיא.
   */
  async function processPriceList(
    ftp: FtpClient,
    file: PlannedFile,
    date: string,
    lookups: Lookups,
    landedFiles: ReadonlyMap<string, LandedFile>,
  ): Promise<void> {
    const bytes = await download(ftp, file);
    if (bytes === null) return;
    if (isBlankText(decodeFileBytes(bytes).text)) return; // קומקס יוצר קבצים ריקים וממלא אותם אחר כך
    const sha = sha256Hex(bytes);
    if (unchanged(landedFiles, file.kind, date, sha)) {
      summary.filesUnchanged += 1;
      return;
    }

    const landed = await land(file, date, bytes, sha);
    const parsed = parsePriceListItems(landed.text);
    const result = await writeCore([landed], async () => {
      const resolved = resolveLastPurchaseCosts(parsed.rows, { fileDate: date, productIds: lookups.productIds });
      const issues = [...parsed.issues, ...resolved.issues];
      if (resolved.rows.length === 0) return { issues, resolved, written: null, mass: null };
      // שינוי גורף מול העלות הרשומה: כנראה שמספר המחירון כבר אינו "קנייה אחרונה". לא כותבים.
      const previous = unitCostsOn(
        await db.loadProductCosts(
          resolved.rows.map((r) => r.product_id),
          date,
        ),
        date,
      );
      const mass = massCostChange(resolved.rows, previous);
      if (mass.refuse) return { issues, resolved, written: null, mass };
      return { issues, resolved, written: await db.upsertProductCosts(date, "price_list", resolved.rows, runId), mass };
    });

    const rejected = countRejected(result.issues);
    if (rejected > 0) degraded = true;
    steps.push({
      step: "price_list",
      date,
      lists: parsed.lists,
      lines: parsed.allRows,
      costRows: result.resolved.rows.length,
      written: result.written?.written ?? 0,
      unchanged: result.written?.unchanged ?? 0,
      zeroPrices: result.resolved.zeroPrices,
      unknownItems: result.resolved.unknownItems,
      ...(result.mass?.refuse ? { refused: true, comparable: result.mass.comparable, changed: result.mass.changed } : {}),
    });
    if (result.written === null) {
      degraded = true;
      const reason = result.mass?.refuse
        ? `העלות של ${result.mass.changed} מתוך ${result.mass.comparable} פריטים במחירון ${LAST_PURCHASE_LIST_ID} שונה מהעלות הרשומה. שינוי גורף כזה אינו עדכון מחירים רגיל; ייתכן שמספרי המחירונים השתנו. צריך לבדוק ידנית`
        : parsed.rows.length === 0 && rejected === 0
          ? `אין בקובץ אף שורה של מחירון ${LAST_PURCHASE_LIST_ID} ("קנייה אחרונה")`
          : "אין אף שורת עלות תקינה";
      summary.notes.push(`${file.name}: ${reason}. העלות לא עודכנה מהקובץ הזה`);
      await closeFile(landed, { parseStatus: "failed", rowsParsed: 0, rowsFailed: rejected, errorMessage: reason }, result.issues);
      return;
    }
    summary.rowsCore += result.written.written;
    if (result.written.written > 0) coreTouched = true;
    noteCosts(date, result.written.written);
    await closeFile(
      landed,
      { parseStatus: "parsed", rowsParsed: result.resolved.rows.length, rowsFailed: rejected, errorMessage: null },
      result.issues,
    );
  }

  async function processDailySales(
    ftp: FtpClient,
    file: PlannedFile,
    date: string,
    lookups: Lookups,
    landedFiles: ReadonlyMap<string, LandedFile>,
  ): Promise<void> {
    const bytes = await download(ftp, file);
    if (bytes === null) return;
    if (isBlankText(decodeFileBytes(bytes).text)) return noteEmpty(file, date);
    const sha = sha256Hex(bytes);
    if (unchanged(landedFiles, file.kind, date, sha)) {
      summary.filesUnchanged += 1;
      return;
    }

    const landed = await land(file, date, bytes, sha);
    const parsed = parseDailySales(landed.text);
    const result = await writeCore([landed], async () => {
      const stubIssues = await ensureProducts(lookups, parsed.rows);
      const unitCosts = await costsFor(lookups, parsed.rows, date);
      const resolved = resolveDailySales(parsed.rows, { fileDate: date, ...lookups, unitCosts });
      const issues = [...parsed.issues, ...stubIssues, ...resolved.issues];
      if (!canReplaceDay(resolved.rows.length)) return { issues, written: null };
      const replaced = await db.replaceSalesDay(date, resolved.rows, runId);
      return { issues, written: replaced.written };
    });

    const rejected = countRejected(result.issues);
    if (rejected > 0) degraded = true;
    if (result.written === null) {
      degraded = true;
      summary.notes.push(`${file.name}: אין אף שורה תקינה. המכר הקיים ליום ${date} לא הוחלף`);
      await closeFile(
        landed,
        { parseStatus: "failed", rowsParsed: 0, rowsFailed: rejected, errorMessage: "אין אף שורה תקינה; היום לא הוחלף" },
        result.issues,
      );
      return;
    }
    summary.rowsCore += result.written;
    coreTouched = true;
    touchedDates.add(date);
    await closeFile(
      landed,
      { parseStatus: "parsed", rowsParsed: result.written, rowsFailed: rejected, errorMessage: null },
      result.issues,
    );
  }

  async function processKupa(
    ftp: FtpClient,
    headerFile: PlannedFile | undefined,
    linesFile: PlannedFile | undefined,
    date: string,
    lookups: Lookups,
    landedFiles: ReadonlyMap<string, LandedFile>,
  ): Promise<void> {
    if (!headerFile || !linesFile) {
      // אחד מהשניים חסר: אי אפשר לשייך שורות למסמכים. הקיים נוחת ב-raw ומסומן.
      const present = headerFile ?? linesFile;
      if (!present) return;
      degraded = true;
      summary.notes.push(`${present.name}: הקובץ התאום שלו חסר, ולכן שורות הקופה של ${date} לא נטענו`);
      const bytes = await download(ftp, present);
      if (bytes === null || isBlankText(decodeFileBytes(bytes).text)) return;
      const landed = await land(present, date, bytes, sha256Hex(bytes));
      await closeFile(
        landed,
        { parseStatus: "failed", rowsParsed: null, rowsFailed: null, errorMessage: "הקובץ התאום חסר" },
        [],
      );
      return;
    }

    const headerBytes = await download(ftp, headerFile);
    const linesBytes = await download(ftp, linesFile);
    if (headerBytes === null || linesBytes === null) return;
    if (isBlankText(decodeFileBytes(headerBytes).text)) return noteEmpty(headerFile, date);
    if (isBlankText(decodeFileBytes(linesBytes).text)) return noteEmpty(linesFile, date);
    const headerSha = sha256Hex(headerBytes);
    const linesSha = sha256Hex(linesBytes);
    if (
      unchanged(landedFiles, headerFile.kind, date, headerSha) &&
      unchanged(landedFiles, linesFile.kind, date, linesSha)
    ) {
      summary.filesUnchanged += 2;
      return;
    }

    const landedHeader = await land(headerFile, date, headerBytes, headerSha);
    const landedLines = await land(linesFile, date, linesBytes, linesSha);
    const headers = parseKupaHeaders(landedHeader.text);
    const lines = parseKupaLines(landedLines.text);

    const result = await writeCore([landedHeader, landedLines], async () => {
      const stubIssues = await ensureProducts(lookups, lines.rows);
      const unitCosts = await costsFor(lookups, lines.rows, date);
      const resolved = resolveSaleLines(headers.rows, lines.rows, { fileDate: date, ...lookups, unitCosts });
      const headerIssues = [...headers.issues, ...resolved.headerIssues];
      const lineIssues = [...lines.issues, ...stubIssues, ...resolved.lineIssues];
      if (!canReplaceDay(resolved.rows.length)) return { headerIssues, lineIssues, written: null };
      const replaced = await db.replaceSaleLinesDay(date, resolved.rows, runId);
      return { headerIssues, lineIssues, written: replaced.written };
    });

    const rejectedHeaders = countRejected(result.headerIssues);
    const rejectedLines = countRejected(result.lineIssues);
    if (rejectedHeaders + rejectedLines > 0) degraded = true;

    if (result.written === null) {
      degraded = true;
      summary.notes.push(`${linesFile.name}: אין אף שורה תקינה. שורות הקופה הקיימות ליום ${date} לא הוחלפו`);
      const failed = { parseStatus: "failed" as const, errorMessage: "אין אף שורה תקינה; היום לא הוחלף" };
      await closeFile(landedHeader, { ...failed, rowsParsed: 0, rowsFailed: rejectedHeaders }, result.headerIssues);
      await closeFile(landedLines, { ...failed, rowsParsed: 0, rowsFailed: rejectedLines }, result.lineIssues);
      return;
    }
    summary.rowsCore += result.written;
    coreTouched = true;
    touchedDates.add(date);
    await closeFile(
      landedHeader,
      { parseStatus: "parsed", rowsParsed: headers.rows.length, rowsFailed: rejectedHeaders, errorMessage: null },
      result.headerIssues,
    );
    await closeFile(
      landedLines,
      { parseStatus: "parsed", rowsParsed: result.written, rowsFailed: rejectedLines, errorMessage: null },
      result.lineIssues,
    );
  }

  /**
   * קובץ היתרות → תמונת מלאי ליום אחד ב-core.stock_daily.
   * היום נקבע לפי מועד הכתיבה של הקובץ בשרת (snapshotDate); כשאי אפשר לקבוע אותו,
   * הקובץ נוחת ב-raw ושום דבר לא נכתב ל-core.
   */
  async function processStockSnapshot(
    ftp: FtpClient,
    file: PlannedFile,
    fileDate: string,
    lookups: Lookups,
    landedFiles: ReadonlyMap<string, LandedFile>,
  ): Promise<void> {
    const bytes = await download(ftp, file);
    if (bytes === null) return;
    if (isBlankText(decodeFileBytes(bytes).text)) return; // קומקס יוצר קבצים ריקים וממלא אותם אחר כך
    const sha = sha256Hex(bytes);
    const dated = snapshotDate(fileDate, file.modifiedAt, options.today);
    const prev = landedFiles.get(landedKey(file.kind, fileDate));
    // אותו תוכן שכבר נטען, או אותו תוכן שגם הפעם אין דרך לקבוע לו יום: אין מה לעשות.
    if (unchanged(landedFiles, file.kind, fileDate, sha) || (!dated.ok && prev?.sha256 === sha)) {
      summary.filesUnchanged += 1;
      return;
    }

    const landed = await land(file, fileDate, bytes, sha);
    if (!dated.ok) {
      // קובץ של החודש הנוכחי שאי אפשר לתארך פירושו שהמלאי לא מתעדכן. קובץ ישן הוא רק הערה.
      if (fileDate.slice(0, 7) === options.today.slice(0, 7)) degraded = true;
      summary.notes.push(`${file.name}: ${dated.reason}. המלאי לא עודכן מהקובץ הזה`);
      await closeFile(landed, { parseStatus: "landed", rowsParsed: null, rowsFailed: null, errorMessage: dated.reason }, []);
      return;
    }
    const stockDate = dated.date;

    const parsed = parseStockBalances(landed.text);
    const result = await writeCore([landed], async () => {
      const stubIssues = await ensureProducts(lookups, parsed.rows);
      const resolved = resolveStockSnapshot(parsed.rows, { stockDate, fileDate, ...lookups });
      const issues = [...parsed.issues, ...stubIssues, ...resolved.issues];
      if (!canReplaceDay(resolved.rows.length)) return { issues, written: null, zeroRows: resolved.zeroRows };
      const replaced = await db.replaceStockDay(stockDate, resolved.rows, runId);
      return { issues, written: replaced.written, zeroRows: resolved.zeroRows };
    });

    const rejected = countRejected(result.issues);
    if (rejected > 0) degraded = true;
    if (result.written === null) {
      degraded = true;
      summary.notes.push(`${file.name}: אין אף יתרה תקינה. המלאי הקיים ליום ${stockDate} לא הוחלף`);
      await closeFile(
        landed,
        { parseStatus: "failed", rowsParsed: 0, rowsFailed: rejected, errorMessage: "אין אף יתרה תקינה; המלאי לא הוחלף" },
        result.issues,
      );
      return;
    }
    summary.rowsCore += result.written;
    coreTouched = true;
    steps.push({
      step: "stock",
      file: file.name,
      modifiedAt: file.modifiedAt?.toISOString() ?? null,
      stockDate,
      rows: result.written,
      zeroRows: result.zeroRows,
    });
    await closeFile(
      landed,
      { parseStatus: "parsed", rowsParsed: result.written, rowsFailed: rejected, errorMessage: null },
      result.issues,
    );
  }

  // ── תעודות ──

  type Fetched = { file: PlannedFile; bytes: Uint8Array; sha: string };

  /** מוריד קובץ אם הוא מתוכנן ויש בו תוכן. קובץ ריק (קומקס עוד לא מילא אותו) נחשב כאילו אינו. */
  async function fetchFilled(ftp: FtpClient, file: PlannedFile | undefined): Promise<Fetched | null> {
    if (!file) return null;
    const bytes = await download(ftp, file);
    if (bytes === null || isBlankText(decodeFileBytes(bytes).text)) return null;
    return { file, bytes, sha: sha256Hex(bytes) };
  }

  const EMPTY_PARSE = { rows: [], issues: [], skipped: 0, lineCount: 0 };
  function noRows<T>(): ParseResult<T> {
    return EMPTY_PARSE as ParseResult<T>;
  }

  /**
   * תעודות כניסה והחזרות לספק של יום אחד → core.receipts ו-core.receipt_lines.
   *
   * ארבעה קבצים: Doc270_Lines (שורות תעודות הכניסה), DailyBuy (ממנו נגזרים המחסן והספק
   * של כל תעודה), ו-HechzerSpk_Header + HechzerSpk_Lines (החזרות לספק). הם מעובדים יחד,
   * כי DailyBuy הוא נטו מהחזרות. תעודת כניסה בלי DailyBuy אינה נכתבת: בלי מחסן וספק
   * אין לה מקום ב-core. הכתיבה היא upsert לפי תעודה ולא מחיקת יום, כי החלטות במסך
   * התעודות מצביעות על השורות.
   */
  async function processPurchases(
    ftp: FtpClient,
    byKind: ReadonlyMap<FileKind, PlannedFile>,
    date: string,
    lookups: Lookups,
    landedFiles: ReadonlyMap<string, LandedFile>,
  ): Promise<void> {
    const fetched = {
      lines: await fetchFilled(ftp, byKind.get("doc270_lines")),
      buy: await fetchFilled(ftp, byKind.get("daily_buy")),
      returnHeader: await fetchFilled(ftp, byKind.get("hechzer_spk_header")),
      returnLines: await fetchFilled(ftp, byKind.get("hechzer_spk_lines")),
    };
    const present = Object.values(fetched).filter((f): f is Fetched => f !== null);
    if (present.length === 0) return;
    if (present.every((f) => unchanged(landedFiles, f.file.kind, date, f.sha))) {
      summary.filesUnchanged += present.length;
      return;
    }

    const landOne = async (f: Fetched | null) => (f ? { name: f.file.name, landed: await land(f.file, date, f.bytes, f.sha) } : null);
    const lines = await landOne(fetched.lines);
    const buy = await landOne(fetched.buy);
    const returnHeader = await landOne(fetched.returnHeader);
    const returnLines = await landOne(fetched.returnLines);
    const allLanded = [lines, buy, returnHeader, returnLines].flatMap((f) => (f ? [f.landed] : []));

    const parsedLines = lines ? parseReceiptLines(lines.landed.text) : noRows<ReceiptLineRow>();
    const parsedBuy = buy ? parseDailyBuy(buy.landed.text) : noRows<DailyBuyRow>();
    const returnsPaired = returnHeader !== null && returnLines !== null;
    const parsedReturnHeaders =
      returnsPaired && returnHeader
        ? parseSupplierReturnHeaders(returnHeader.landed.text)
        : noRows<SupplierReturnHeaderRow>();
    const parsedReturnLines =
      returnsPaired && returnLines
        ? parseSupplierReturnLines(returnLines.landed.text)
        : noRows<SupplierReturnLineRow>();

    const result = await writeCore(allLanded, async () => {
      const stubIssues = await ensureProducts(lookups, [...parsedLines.rows, ...parsedReturnLines.rows]);
      const ctx = { fileDate: date, ...lookups };
      const returns = resolveSupplierReturns(parsedReturnHeaders.rows, parsedReturnLines.rows, ctx);
      const receipts = buy
        ? resolveReceipts(
            parsedLines.rows,
            parsedBuy.rows,
            returnMovements(parsedReturnHeaders.rows, parsedReturnLines.rows),
            ctx,
          )
        : { docs: [], lineIssues: [], buyIssues: [] };
      const docs = [...receipts.docs, ...returns.docs];
      const written = docs.length > 0 ? await db.upsertReceipts(docs, runId) : null;
      // עלות הקנייה שבתעודות היא "קנייה אחרונה" מיום הכניסה. ביום הזה הפריט חסר במחירון.
      const costRows = receiptCosts(receipts.docs);
      const costs = costRows.length > 0 ? await db.upsertProductCosts(date, "receipt", costRows, runId) : null;
      return { stubIssues, returns, receipts, written, costs };
    });

    const { receipts, returns, written } = result;
    if (result.costs) {
      summary.rowsCore += result.costs.written;
      noteCosts(date, result.costs.written);
    }
    const lineCount = (docs: readonly { lines: readonly unknown[] }[]) => docs.reduce((n, d) => n + d.lines.length, 0);
    if (written) {
      summary.rowsCore += written.lines;
      coreTouched = true;
    }
    steps.push({
      step: "receipts",
      date,
      receipts: receipts.docs.length,
      receiptLines: lineCount(receipts.docs),
      returns: returns.docs.length,
      removedLines: written?.removedLines ?? 0,
      keptLines: written?.keptLines ?? 0,
      costsWritten: result.costs?.written ?? 0,
      ...(written && written.conflictDocs.length > 0 ? { conflictDocs: written.conflictDocs } : {}),
    });
    // תעודה שנשלחה שוב ושורה שיש עליה החלטה מחזיקה עכשיו פריט אחר: המסד לא עדכן אותה.
    // זו שגיאה שמישהו צריך לראות, ולכן היא נרשמת על קובץ השורות והריצה חלקית.
    const conflictIssues: ParseIssue[] = (written?.conflictDocs ?? []).map((docNumber) => ({
      lineNo: null,
      severity: "rejected",
      reason: `תעודה ${docNumber} נשלחה שוב, ובשורה שיש עליה החלטה נמצא עכשיו פריט אחר. התעודה לא עודכנה, כדי שההחלטה לא תעבור לפריט אחר. צריך לבדוק אותה ידנית`,
    }));

    const close = async (
      target: { name: string; landed: Landed } | null,
      rowsParsed: number,
      issues: readonly ParseIssue[],
      failure: string | null,
    ) => {
      if (!target) return;
      const rejected = countRejected(issues);
      if (rejected > 0 || failure !== null) degraded = true;
      if (failure !== null) summary.notes.push(`${target.name}: ${failure}`);
      await closeFile(
        target.landed,
        {
          parseStatus: failure === null ? "parsed" : "failed",
          rowsParsed: failure === null ? rowsParsed : 0,
          rowsFailed: rejected,
          errorMessage: failure,
        },
        issues,
      );
    };

    const linesFailure = !buy
      ? `קובץ DailyBuy של ${date} חסר, ובלעדיו המחסן והספק של תעודות הכניסה אינם ידועים. התעודות לא נטענו`
      : parsedLines.rows.length === 0
        ? "אף שורה לא פוענחה. ייתכן שמבנה הקובץ שונה מהמתועד"
        : receipts.docs.length === 0
          ? "אף תעודת כניסה לא נכתבה; הסיבות רשומות בשגיאות הפענוח"
          : null;
    await close(
      lines,
      lineCount(receipts.docs),
      [...parsedLines.issues, ...result.stubIssues, ...receipts.lineIssues, ...conflictIssues],
      linesFailure,
    );
    await close(
      buy,
      parsedBuy.rows.length,
      [...parsedBuy.issues, ...receipts.buyIssues],
      parsedBuy.rows.length === 0 ? "אף שורה לא פוענחה. ייתכן שמבנה הקובץ שונה מהמתועד" : null,
    );
    const twinMissing = returnsPaired ? null : `הקובץ התאום שלו חסר, ולכן ההחזרות לספק של ${date} לא נטענו`;
    await close(returnHeader, returns.docs.length, [...parsedReturnHeaders.issues, ...returns.headerIssues], twinMissing);
    await close(returnLines, lineCount(returns.docs), [...parsedReturnLines.issues, ...returns.lineIssues], twinMissing);
  }

  /**
   * תעודות ההעברה של יום אחד (Doc470_Header + Doc470_Lines) → core.transfers, בהחלפת
   * יום שלם. תיקוני ספירת מלאי (תעודות מול מחסן איזון הספירות) נספרים ואינם נכתבים.
   */
  async function processTransfers(
    ftp: FtpClient,
    headerFile: PlannedFile | undefined,
    linesFile: PlannedFile | undefined,
    date: string,
    lookups: Lookups,
    landedFiles: ReadonlyMap<string, LandedFile>,
  ): Promise<void> {
    const header = await fetchFilled(ftp, headerFile);
    const lines = await fetchFilled(ftp, linesFile);
    if (!header && !lines) return;
    if (!header || !lines) {
      const present = header ?? lines;
      if (!present) return;
      degraded = true;
      summary.notes.push(`${present.file.name}: הקובץ התאום שלו חסר, ולכן ההעברות של ${date} לא נטענו`);
      const landed = await land(present.file, date, present.bytes, present.sha);
      await closeFile(landed, { parseStatus: "failed", rowsParsed: null, rowsFailed: null, errorMessage: "הקובץ התאום חסר" }, []);
      return;
    }
    if (unchanged(landedFiles, header.file.kind, date, header.sha) && unchanged(landedFiles, lines.file.kind, date, lines.sha)) {
      summary.filesUnchanged += 2;
      return;
    }

    const landedHeader = await land(header.file, date, header.bytes, header.sha);
    const landedLines = await land(lines.file, date, lines.bytes, lines.sha);
    const parsedHeaders = parseTransferHeaders(landedHeader.text);
    const parsedLines = parseTransferLines(landedLines.text);

    const result = await writeCore([landedHeader, landedLines], async () => {
      const stubIssues = await ensureProducts(lookups, parsedLines.rows);
      const resolved = resolveTransfers(parsedHeaders.rows, parsedLines.rows, { fileDate: date, ...lookups });
      const replaced = canReplaceDay(resolved.rows.length) ? await db.replaceTransfersDay(date, resolved.rows, runId) : null;
      return { stubIssues, resolved, written: replaced ? replaced.written : null };
    });

    const { resolved } = result;
    const headerIssues = [...parsedHeaders.issues, ...resolved.headerIssues];
    const lineIssues = [...parsedLines.issues, ...result.stubIssues, ...resolved.lineIssues];
    const rejectedHeaders = countRejected(headerIssues);
    const rejectedLines = countRejected(lineIssues);
    if (rejectedHeaders + rejectedLines > 0) degraded = true;
    steps.push({
      step: "transfers",
      date,
      rows: result.written ?? 0,
      stockCountDocs: resolved.adjustmentDocs,
      stockCountLines: resolved.adjustmentLines,
    });

    // יום שכל התעודות בו הן תיקוני ספירה: אין מה לכתוב, וזו אינה תקלה.
    const onlyAdjustments = result.written === null && resolved.adjustmentLines > 0 && rejectedHeaders + rejectedLines === 0;
    if (result.written === null && !onlyAdjustments) {
      degraded = true;
      summary.notes.push(`${lines.file.name}: אין אף שורת העברה תקינה. ההעברות הקיימות ליום ${date} לא הוחלפו`);
      const failed = { parseStatus: "failed" as const, errorMessage: "אין אף שורת העברה תקינה; היום לא הוחלף" };
      await closeFile(landedHeader, { ...failed, rowsParsed: 0, rowsFailed: rejectedHeaders }, headerIssues);
      await closeFile(landedLines, { ...failed, rowsParsed: 0, rowsFailed: rejectedLines }, lineIssues);
      return;
    }
    if (result.written !== null) {
      summary.rowsCore += result.written;
      coreTouched = true;
    }
    await closeFile(
      landedHeader,
      { parseStatus: "parsed", rowsParsed: parsedHeaders.rows.length, rowsFailed: rejectedHeaders, errorMessage: null },
      headerIssues,
    );
    await closeFile(
      landedLines,
      { parseStatus: "parsed", rowsParsed: result.written ?? 0, rowsFailed: rejectedLines, errorMessage: null },
      lineIssues,
    );
  }

  /** קובץ שאין לו מפענח: נוחת ב-raw כפי שהוא. */
  async function processLandOnly(
    ftp: FtpClient,
    file: PlannedFile,
    date: string,
    landedFiles: ReadonlyMap<string, LandedFile>,
  ): Promise<void> {
    const prev = landedFiles.get(landedKey(file.kind, date));
    // קובץ שלא מפוענח ממילא, ובאותו גודל כמו זה שכבר נחת: לא מורידים שוב.
    if (prev && prev.sizeBytes === file.size) {
      summary.filesUnchanged += 1;
      return;
    }
    const bytes = await download(ftp, file);
    if (bytes === null) return;
    if (isBlankText(decodeFileBytes(bytes).text)) return; // קומקס יוצר קבצים ריקים וממלא אותם אחר כך
    const sha = sha256Hex(bytes);
    if (prev && prev.sha256 === sha) {
      summary.filesUnchanged += 1;
      return;
    }
    const landed = await land(file, date, bytes, sha);
    await closeFile(landed, { parseStatus: "landed", rowsParsed: null, rowsFailed: null, errorMessage: null }, []);
  }

  // ── הריצה עצמה ──

  let ftp: FtpClient | null = null;
  let failure: StepError | null = null;

  try {
    ftp = await inStep("pull", () => deps.connectFtp());
    const connection = ftp;

    const plan = await timed(
      "list",
      () => ({ files: summary.filesExpected }),
      async () => {
        const listing = await inStep("pull", () => connection.list());
        const landed = await inStep("raw", () => db.listLandedFiles(earliestRelevantDate(listing, planOptions)));
        const planned = planWork(listing, landed, planOptions);
        summary.filesExpected = planned.masters.length + planned.days.reduce((n, d) => n + d.files.length, 0);
        return { ...planned, landed: new Map(landed.map((f) => [landedKey(f.kind, f.businessDate), f])) };
      },
    );

    for (const m of plan.missing) summary.missing.push(`${m.kind} ${m.date}`);
    if (plan.missing.length > 0) degraded = true;
    if (plan.blocked.length > 0) summary.notes.push(`קבצים חסומים שלא יורדו: ${plan.blocked.join(", ")}`);
    if (plan.unregistered.length > 0) {
      const shown = plan.unregistered.slice(0, 12).join(", ");
      summary.notes.push(
        `קבצים שהסוג שלהם עוד לא רשום ב-raw.file_kinds ולכן לא נחתו (${plan.unregistered.length}): ${shown}${plan.unregistered.length > 12 ? "…" : ""}`,
      );
    }
    if (plan.ignoredNames.length > 0) {
      // תיעוד של מה שקומקס שולח ואינו ברשימת הסוגים (למשל קובץ כותרות בשם שלא ציפינו לו).
      steps.push({
        step: "unrecognized",
        count: plan.ignoredNames.length,
        files: plan.ignoredNames.slice(0, MAX_UNRECOGNIZED_NAMES),
      });
    }
    if (plan.masters.length === 0 && plan.days.length === 0) {
      degraded = true;
      summary.notes.push("לא נמצא ב-FTP אף קובץ מוכר");
    }

    await timed(
      "masters",
      () => ({ files: plan.masters.length }),
      async () => {
        for (const file of plan.masters) {
          // ספקים וקישורי פריט-ספק אינם תנאי למכירות. תעודה שהספק שלה לא נרשם נדחית עם הסבר.
          if (file.kind === "suppliers" || file.kind === "prt_spk") {
            await nonBlocking(file.name, () => processMaster(connection, file));
          } else {
            await processMaster(connection, file);
          }
        }
      },
    );

    const lookups = await loadLookups();

    for (const [i, day] of plan.days.entries()) {
      if (outOfTime()) {
        // יום שנקטע באמצע (נרשם בתוך הלולאה) נשאר ברשימה, לפני הימים שעוד לא התחילו.
        summary.remainingDates = [...new Set([...summary.remainingDates, ...plan.days.slice(i).map((d) => d.date)])];
        break;
      }
      await timed(
        `day ${day.date}`,
        () => ({ files: day.files.length }),
        async () => {
          const byKind = new Map(day.files.map((f) => [f.kind, f]));
          const has = (...kinds: FileKind[]) => kinds.some((kind) => byKind.has(kind));
          // עלות לפני מכירות: המחירון ותעודות הכניסה של היום קובעים את העלות של מכירות היום.
          const prices = byKind.get("price_lists_items");
          if (prices) await processPriceList(connection, prices, day.date, lookups, plan.landed);
          else if (byKind.has("daily_sales") && !plan.landed.has(landedKey("price_lists_items", day.date))) {
            // בלי מחירון, מכירות היום מקבלות את העלות האחרונה שידועה. זה נרשם, כדי שיום כזה לא יעבור בשקט.
            summary.notes.push(`אין מחירון (PriceListsItems) ליום ${day.date}: מכירות היום מחושבות לפי העלות האחרונה שרשומה`);
          }
          if (has("doc270_lines", "daily_buy", "hechzer_spk_header", "hechzer_spk_lines")) {
            await processPurchases(connection, byKind, day.date, lookups, plan.landed);
          }
          const sales = byKind.get("daily_sales");
          if (sales) await processDailySales(connection, sales, day.date, lookups, plan.landed);
          await processKupa(
            connection,
            byKind.get("kupa_doc_header"),
            byKind.get("kupa_doc_lines"),
            day.date,
            lookups,
            plan.landed,
          );
          const stock = byKind.get("prt_itrot_store");
          if (stock) {
            await nonBlocking(stock.name, () => processStockSnapshot(connection, stock, day.date, lookups, plan.landed));
          }
          const late = () => {
            if (!outOfTime()) return false;
            if (!summary.remainingDates.includes(day.date)) summary.remainingDates.push(day.date);
            return true;
          };
          if (has("doc470_header", "doc470_lines") && !late()) {
            const transferFile = byKind.get("doc470_lines") ?? byKind.get("doc470_header");
            await nonBlocking(transferFile?.name ?? `תעודות העברה ${day.date}`, () =>
              processTransfers(
                connection,
                byKind.get("doc470_header"),
                byKind.get("doc470_lines"),
                day.date,
                lookups,
                plan.landed,
              ),
            );
          }
          for (const file of day.files) {
            if (fileKindDef(file.kind).handling !== "land") continue;
            if (outOfTime()) {
              if (!summary.remainingDates.includes(day.date)) summary.remainingDates.push(day.date);
              break;
            }
            await processLandOnly(connection, file, day.date, plan.landed);
          }
        },
      );
    }
    if (summary.remainingDates.length > 0) {
      degraded = true;
      summary.notes.push(`נגמר הזמן לפני שכל הימים טופלו. נותרו: ${summary.remainingDates.join(", ")}`);
    }

    // השלמת עלות למכירות שנטענו בלי עלות: קובץ מכירות שלא השתנה אינו נטען שוב, ולכן יום
    // שהעלות שלו הגיעה אחריו היה נשאר ריק. רק שורות ריקות, ורק מעלות שבתוקף ביום המכירה.
    const fillFrom = costsWritten.from !== null && costsWritten.from < window.from ? costsWritten.from : window.from;
    const filled = await timed(
      "cost_fill",
      () => ({ from: fillFrom }),
      () => inStep("core", () => db.fillSalesCosts(fillFrom, runId)),
    );
    if (filled.salesDaily + filled.saleLines > 0) {
      steps.push({ step: "cost_fill.rows", salesDaily: filled.salesDaily, saleLines: filled.saleLines, firstDate: filled.firstDate });
      coreTouched = true;
      if (filled.firstDate !== null) touchedDates.add(filled.firstDate);
    }
  } catch (error) {
    failure = error instanceof StepError ? error : new StepError("pull", error);
  } finally {
    if (ftp) await ftp.close().catch(() => undefined);
  }

  // ── ריענון mart ──
  // גם כשהריצה נכשלה באמצע: אם משהו כבר נכתב ל-core, mart חייב לשקף אותו.
  if (failure === null || coreTouched) {
    const earliestTouched = [...touchedDates].sort()[0];
    const since = earliestTouched !== undefined && earliestTouched < window.from ? earliestTouched : window.from;
    try {
      const martSteps = await timed(
        "mart",
        () => ({ since }),
        () => inStep("mart", () => db.refreshMart(since)),
      );
      steps.push({ step: "mart.refresh_all", detail: martSteps });
    } catch (error) {
      if (failure === null) failure = error as StepError;
      else summary.notes.push(`גם ריענון mart נכשל: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // ── תחזוקה: מחיקת קבצים שעברו את תקופת השמירה. כישלון כאן אינו מכשיל את הריצה ──
  if (failure === null) {
    try {
      const purged = await db.purgeExpired();
      steps.push({ step: "purge", files: purged });
    } catch (error) {
      summary.notes.push(`מחיקת קבצים ישנים מ-raw נכשלה: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // ── סגירת הריצה ──
  if (failure) {
    summary.status = "failed";
    summary.failedStep = failure.step;
    summary.error = failure.message.slice(0, 1000);
  } else {
    summary.status = degraded ? "partial" : "success";
  }
  summary.durationMs = clock() - startedAt;
  if (summary.missing.length > 0) steps.push({ step: "missing", files: summary.missing });
  if (summary.notes.length > 0) steps.push({ step: "notes", notes: summary.notes });

  await db.finishRun(runId, {
    status: summary.status,
    filesExpected: summary.filesExpected,
    filesPulled: summary.filesPulled,
    rowsRaw: summary.rowsRaw,
    rowsCore: summary.rowsCore,
    rowsFailed: summary.rowsFailed,
    failedStep: summary.failedStep,
    errorMessage: summary.error,
    steps,
  });

  // אחרי הסגירה: mart.data_status נקרא מ-ingest_runs, ורק עכשיו המצב שם סופי.
  await db.refreshDataStatus().catch((error: unknown) => {
    summary.notes.push(`עדכון מצב הנתונים נכשל: ${error instanceof Error ? error.message : String(error)}`);
  });

  return summary;
}
