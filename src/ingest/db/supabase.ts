/**
 * הכותב האמיתי: מימוש IngestDb מעל הפונקציות שבסכמה ingest
 * (supabase/migrations/20261209000020_ingest_api.sql).
 *
 * raw ו-core אינם חשופים ל-API, ולכן אין כאן אף גישה ישירה לטבלה. כל פעולה היא
 * קריאת rpc אחת לפונקציה שרק תפקיד השירות רשאי להריץ, והפונקציה עושה פעולה שלמה
 * בטרנזקציה אחת. שמות הפרמטרים (p_...) והמפתחות ב-jsonb הם החוזה מול ההגירה:
 * שינוי בצד אחד מחייב שינוי בשני. db/supabase.pg.test.ts בודק את החוזה מול Postgres.
 *
 * הלקוח מגיע כפרמטר. הקובץ הזה אינו מייבא את לקוח השירות: רק הנתיב ב-
 * src/app/api/cron רשאי ליצור אותו (כלל ESLint), והוא מעביר אותו לכאן.
 *
 * אצוות: קובץ יכול להיות כמה מגה, ולכן שורות raw וישויות אב נשלחות בכמה קריאות.
 * החלפת יום (מכר, שורות קופה, תמונת מלאי) נשלחת תמיד בקריאה אחת, כי זה מה שהופך
 * אותה לפעולה אחת במסד.
 * כל הקריאות מחזירות ערך jsonb אחד ולא שורות, ולכן מגבלת 1,000 השורות של ה-API
 * (max_rows) אינה חלה עליהן.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FileKind } from "../file-kinds";
import type { ExistingEmployee, ExistingStore, ExistingSupplier, ProductCostRow } from "../resolve";
import type { CostKind, RawLine } from "../types";
import type { CostFillResult, CostsWriteResult, DayReplaceResult, IngestDb, LandedFile, ReceiptsWriteResult } from "./port";

/** כמה שורות של ישות אב בקריאה אחת. */
const MASTER_BATCH = 2000;
/** שורות raw בקריאה אחת: עד מספר השורות הזה, ועד בערך הגודל הזה בתווים. */
const RAW_BATCH_LINES = 2000;
const RAW_BATCH_CHARS = 1_000_000;
/** כמה תעודות (כניסה או החזרה) בקריאה אחת. ביום רגיל יש כעשר. */
const RECEIPT_DOC_BATCH = 200;
/** כמה מזהי מוצר בקריאת עלויות אחת. */
const COST_BATCH = 5000;

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** מחלק שורות raw לאצוות לפי מספר שורות וגם לפי גודל, כדי שקריאה אחת לא תתנפח. */
export function rawLineBatches(lines: readonly RawLine[]): RawLine[][] {
  const out: RawLine[][] = [];
  let batch: RawLine[] = [];
  let chars = 0;
  for (const line of lines) {
    const size = line.fields.reduce((n, f) => n + f.length + 3, 24);
    if (batch.length > 0 && (batch.length >= RAW_BATCH_LINES || chars + size > RAW_BATCH_CHARS)) {
      out.push(batch);
      batch = [];
      chars = 0;
    }
    batch.push(line);
    chars += size;
  }
  if (batch.length > 0) out.push(batch);
  return out;
}

export function createSupabaseIngestDb(client: SupabaseClient): IngestDb {
  /** קריאה לפונקציה בסכמה ingest. שגיאה נזרקת עם שם הפונקציה. */
  async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await client.schema("ingest").rpc(fn, args);
    if (error) throw new Error(`ingest.${fn}: ${error.message}`);
    return data as T;
  }

  /** שולח רשימה באצוות לפונקציה שמחזירה כמה שורות נכתבו, ומסכם. */
  async function writeBatches(
    fn: string,
    rows: readonly object[],
    extra: Record<string, unknown> = {},
  ): Promise<number> {
    let written = 0;
    for (const batch of chunks(rows, MASTER_BATCH)) {
      written += Number(await call<number>(fn, { p_rows: batch, ...extra }));
    }
    return written;
  }

  async function replaceDay(fn: string, date: string, rows: readonly object[], runId: number): Promise<DayReplaceResult> {
    const result = await call<{ written: number; removed: number }>(fn, { p_run_id: runId, p_date: date, p_rows: rows });
    return { written: Number(result.written), removed: Number(result.removed) };
  }

  return {
    // ── ריצות ──
    async startRun({ trigger, from, to, staleAfterMinutes }) {
      const id = await call<number | string | null>("start_run", {
        p_trigger: trigger,
        p_from: from,
        p_to: to,
        p_stale_minutes: staleAfterMinutes,
      });
      return id === null ? null : Number(id);
    },

    async finishRun(runId, outcome) {
      await call<null>("finish_run", {
        p_run_id: runId,
        p_status: outcome.status,
        p_files_expected: outcome.filesExpected,
        p_files_pulled: outcome.filesPulled,
        p_rows_raw: outcome.rowsRaw,
        p_rows_core: outcome.rowsCore,
        p_rows_failed: outcome.rowsFailed,
        p_failed_step: outcome.failedStep,
        p_error_message: outcome.errorMessage,
        p_steps: outcome.steps,
      });
    },

    // ── raw ──
    async listLandedFiles(fromDate) {
      type Row = {
        kind: string;
        business_date: string;
        sha256: string;
        size_bytes: number | string;
        parse_status: LandedFile["parseStatus"];
        rows_failed: number | null;
      };
      const rows = await call<Row[]>("landed_files", { p_from: fromDate });
      return rows.map((r) => ({
        kind: r.kind as FileKind,
        businessDate: r.business_date,
        sha256: r.sha256,
        sizeBytes: Number(r.size_bytes),
        parseStatus: r.parse_status,
        rowsFailed: r.rows_failed,
      }));
    },

    async beginFile({ runId, kind, fileName, businessDate, sha256, sizeBytes }) {
      const row = await call<{ file_id: number | string | null; store_lines: boolean } | null>("begin_file", {
        p_run_id: runId,
        p_kind: kind,
        p_file_name: fileName,
        p_business_date: businessDate,
        p_sha256: sha256,
        p_size_bytes: sizeBytes,
      });
      if (!row || row.file_id === null || row.file_id === undefined) {
        throw new Error(`ingest.begin_file (${fileName}): לא הוחזר מזהה קובץ`);
      }
      return { fileId: Number(row.file_id), storeLines: row.store_lines === true };
    },

    async insertFileLines(fileId, lines) {
      for (const batch of rawLineBatches(lines)) {
        await call<number>("add_file_lines", {
          p_file_id: fileId,
          p_lines: batch.map((l) => ({ line_no: l.lineNo, fields: l.fields })),
        });
      }
    },

    async insertParseErrors(fileId, issues) {
      if (issues.length === 0) return;
      await call<number>("add_parse_errors", {
        p_file_id: fileId,
        p_issues: issues.map((i) => ({
          line_no: i.lineNo,
          reason: i.severity === "warning" ? `אזהרה: ${i.reason}` : i.reason,
        })),
      });
    },

    async finishFile(fileId, outcome) {
      await call<null>("finish_file", {
        p_file_id: fileId,
        p_line_count: outcome.lineCount,
        p_parse_status: outcome.parseStatus,
        p_rows_parsed: outcome.rowsParsed,
        p_rows_failed: outcome.rowsFailed,
        p_error_message: outcome.errorMessage,
      });
    },

    // ── קריאת מפות ──
    async loadStores() {
      type Row = { id: number; comax_code: number; comax_store_id: number | null; is_stock_adjustment?: boolean };
      const rows = await call<Row[]>("lookup", { p_what: "stores" });
      return rows.map(
        (r): ExistingStore => ({
          id: r.id,
          comaxCode: r.comax_code,
          comaxStoreId: r.comax_store_id,
          isStockAdjustment: r.is_stock_adjustment === true,
        }),
      );
    },

    async loadEmployees() {
      type Row = { id: number; comax_agent_id: number | null; comax_agent_code: string | null };
      const rows = await call<Row[]>("lookup", { p_what: "employees" });
      return rows.map(
        (r): ExistingEmployee => ({ id: r.id, comaxAgentId: r.comax_agent_id, comaxAgentCode: r.comax_agent_code }),
      );
    },

    async loadSuppliers() {
      type Row = { id: number; comax_code: number | null; comax_supplier_id: number | null };
      const rows = await call<Row[]>("lookup", { p_what: "suppliers" });
      return rows.map(
        (r): ExistingSupplier => ({ id: r.id, comaxCode: r.comax_code, comaxSupplierId: r.comax_supplier_id }),
      );
    },

    async loadProductIds() {
      const rows = await call<{ id: number; comax_item_id: number }[]>("lookup", { p_what: "products" });
      return new Map(rows.map((r) => [r.comax_item_id, r.id]));
    },

    async loadDepartmentIds() {
      return new Set(await call<number[]>("lookup", { p_what: "departments" }));
    },

    async loadProductGroupIds() {
      return new Set(await call<number[]>("lookup", { p_what: "product_groups" }));
    },

    async loadProductCosts(productIds, onDate) {
      type Row = { product_id: number; cost_kind: CostKind; valid_from: string; unit_cost: number | string };
      const out: ProductCostRow[] = [];
      for (const ids of chunks(productIds, COST_BATCH)) {
        const rows = await call<Row[]>("product_costs", { p_product_ids: ids, p_on: onDate });
        for (const r of rows) {
          out.push({
            productId: r.product_id,
            kind: r.cost_kind,
            validFrom: r.valid_from,
            unitCost: Number(r.unit_cost),
          });
        }
      }
      return out;
    },

    // ── core: ישויות אב ──
    upsertDepartments(rows) {
      return writeBatches(
        "upsert_departments",
        rows.map((r) => ({ comax_id: r.comaxId, name: r.name })),
      );
    },

    upsertProductGroups(rows) {
      return writeBatches(
        "upsert_product_groups",
        rows.map((r) => ({ comax_id: r.comaxId, display_code: r.displayCode, name: r.name })),
      );
    },

    upsertProducts(regular, pseudo) {
      // is_pseudo נשלח רק לפריטים חשבונאיים. שורה בלי הדגל לא מבטלת סימון קיים במסד.
      const payload = [...regular, ...pseudo.map((r) => ({ ...r, is_pseudo: true }))];
      return writeBatches("upsert_products", payload, { p_only_new: false });
    },

    ensureProducts(stubs) {
      return writeBatches("upsert_products", stubs, { p_only_new: true });
    },

    upsertStores(rows) {
      // רק שלוש העמודות האלה נשלחות ונכתבות, ולכן הסיווג שבעל המערכת קבע לא נדרס.
      return writeBatches("upsert_stores", rows);
    },

    async upsertEmployees(links, inserts) {
      if (links.length === 0 && inserts.length === 0) return 0;
      // עשרות שורות לכל היותר, ושתי הרשימות באותה טרנזקציה.
      return Number(await call<number>("upsert_employees", { p_links: links, p_inserts: inserts }));
    },

    upsertSuppliers(rows) {
      // רק שלוש העמודות האלה נשלחות ונכתבות: "ספק כללי" ו"פעיל" לא משתנים.
      return writeBatches("upsert_suppliers", rows);
    },

    upsertProductSuppliers(rows) {
      return writeBatches("upsert_product_suppliers", rows);
    },

    // ── core: עובדות ──
    replaceSalesDay(date, rows, runId) {
      return replaceDay("replace_sales_day", date, rows, runId);
    },

    replaceSaleLinesDay(date, rows, runId) {
      return replaceDay("replace_sale_lines_day", date, rows, runId);
    },

    async replaceStockDay(date, rows, runId) {
      if (rows.some((r) => r.stock_date !== date)) {
        throw new Error(`ingest.replace_stock_day: every row must have stock_date ${date}`);
      }
      // תמונת מלאי היא כמה אלפי שורות בקריאה אחת, ולכן נשלח רק מה שיש בו ערך:
      // התאריך עובר כפרמטר, ועלות ושווי נשלחים רק כשהם ידועים.
      const payload = rows.map((r) => ({
        store_id: r.store_id,
        product_id: r.product_id,
        qty: r.qty,
        ...(r.unit_cost === null ? {} : { unit_cost: r.unit_cost }),
        ...(r.stock_value === null ? {} : { stock_value: r.stock_value }),
      }));
      return replaceDay("replace_stock_day", date, payload, runId);
    },

    // ── core: תעודות ──
    async upsertReceipts(docs, runId) {
      const total: ReceiptsWriteResult = { documents: 0, lines: 0, removedLines: 0, keptLines: 0, conflictDocs: [] };
      // כל תעודה שלמה בתוך אצווה אחת, כך שתעודה נכתבת כולה או לא נכתבת.
      for (const batch of chunks(docs, RECEIPT_DOC_BATCH)) {
        const r = await call<{
          documents: number;
          lines: number;
          removed_lines: number;
          kept_lines: number;
          conflict_docs?: unknown;
        }>("upsert_receipts", { p_run_id: runId, p_docs: batch });
        total.documents += Number(r.documents);
        total.lines += Number(r.lines);
        total.removedLines += Number(r.removed_lines);
        total.keptLines += Number(r.kept_lines);
        if (Array.isArray(r.conflict_docs)) total.conflictDocs.push(...r.conflict_docs.map(String));
      }
      return total;
    },

    async replaceTransfersDay(date, rows, runId) {
      if (rows.some((r) => r.transfer_date !== date)) {
        throw new Error(`ingest.replace_transfers_day: every row must have transfer_date ${date}`);
      }
      // התאריך עובר כפרמטר ולא בכל שורה: יום של ספירת מלאי הוא כמה אלפי שורות.
      const payload = rows.map((r) => ({
        comax_doc_id: r.comax_doc_id,
        line_no: r.line_no,
        from_store_id: r.from_store_id,
        to_store_id: r.to_store_id,
        product_id: r.product_id,
        qty: r.qty,
      }));
      return replaceDay("replace_transfers_day", date, payload, runId);
    },

    // ── core: עלות ──
    async upsertProductCosts(date, source, rows, runId): Promise<CostsWriteResult> {
      // קריאה אחת: כ-9,000 שורות קצרות ביום. הסוג קבוע, כי רק "קנייה אחרונה" אומת.
      const r = await call<{ written: number; unchanged: number }>("upsert_product_costs", {
        p_run_id: runId,
        p_date: date,
        p_kind: "last_purchase",
        p_source: source,
        p_rows: rows,
      });
      return { written: Number(r.written), unchanged: Number(r.unchanged) };
    },

    async fillSalesCosts(fromDate, runId): Promise<CostFillResult> {
      const r = await call<{ sales_daily: number; sale_lines: number; first_date: string | null }>("fill_sales_costs", {
        p_run_id: runId,
        p_from: fromDate,
      });
      return { salesDaily: Number(r.sales_daily), saleLines: Number(r.sale_lines), firstDate: r.first_date ?? null };
    },

    // ── mart ותחזוקה ──
    refreshMart(since) {
      return call<unknown>("refresh_mart", { p_since: since });
    },

    async refreshDataStatus() {
      await call<null>("refresh_data_status");
    },

    async purgeExpired() {
      return Number((await call<number | null>("purge_expired")) ?? 0);
    },
  };
}
