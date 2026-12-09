/**
 * הכותב האמיתי: מימוש IngestDb מעל לקוח Supabase.
 *
 * הלקוח מגיע כפרמטר. הקובץ הזה אינו מייבא את לקוח השירות: רק הנתיב ב-
 * src/app/api/cron רשאי ליצור אותו (כלל ESLint), והוא מעביר אותו לכאן.
 *
 * ⚠ לא הורץ מול מסד. שלושה דברים שצריך לדעת:
 *   1. raw ו-core אינם חשופים ל-PostgREST (supabase/config.toml: schemas = app, mart).
 *      כל קריאה כאן ל-schema("raw") ול-schema("core") תיכשל עד שהסכמות ייחשפו
 *      לתפקיד השירות, או עד שייכתבו פונקציות עוטפות בסכמה חשופה. ראו README.md.
 *   2. החלפת יום היא upsert ואחריו מחיקה של שורות ישנות, בשתי קריאות ולא בטרנזקציה
 *      אחת. באמצע עלולות להופיע לרגע שורות עודפות; אף פעם לא חסרות. טרנזקציה אמיתית
 *      דורשת פונקציה במסד.
 *   3. PostgREST מחזיר עד 1,000 שורות בקריאה (max_rows), ולכן כל קריאת רשימה מדפדפת.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import type { FileKind } from "../file-kinds";
import type { ExistingEmployee, ExistingStore, ProductCostRow } from "../resolve";
import type { CostKind } from "../types";
import type { DayReplaceResult, IngestDb, LandedFile } from "./port";

const PAGE = 1000;
const WRITE_BATCH = 500;
const RAW_BATCH = 1000;
const IN_LIST = 200;

type QueryError = { message: string } | null;

function check(error: QueryError, what: string): void {
  if (error) throw new Error(`${what}: ${error.message}`);
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** קורא את כל העמודים של שאילתה. הבנאי מקבל טווח ומחזיר את הקריאה. */
async function readAll<Row>(
  what: string,
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: QueryError }>,
): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    check(error, what);
    const rows = (data ?? []) as Row[];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

export function createSupabaseIngestDb(client: SupabaseClient): IngestDb {
  const raw = () => client.schema("raw");
  const core = () => client.schema("core");
  const mart = () => client.schema("mart");
  const now = () => new Date().toISOString();

  async function replaceDay(
    table: "sales_daily" | "sale_lines",
    onConflict: string,
    date: string,
    rows: readonly object[],
    runId: number,
    extra: Record<string, string> = {},
  ): Promise<DayReplaceResult> {
    const stamp = now();
    for (const batch of chunks(rows, WRITE_BATCH)) {
      const payload = batch.map((row) => ({ ...row, ...extra, ingest_run_id: runId, updated_at: stamp }));
      const { error } = await core().from(table).upsert(payload, { onConflict });
      check(error, `כתיבה ל-core.${table}`);
    }
    // שורות של אותו יום שלא נכתבו בריצה הזו כבר אינן בקובץ: מוחקים אותן.
    const { error, count } = await core()
      .from(table)
      .delete({ count: "exact" })
      .eq("sale_date", date)
      .or(`ingest_run_id.is.null,ingest_run_id.neq.${runId}`);
    check(error, `מחיקת שורות ישנות מ-core.${table}`);
    return { written: rows.length, removed: count ?? 0 };
  }

  return {
    // ── ריצות ──
    async failStaleRuns(olderThanMinutes) {
      const cutoff = new Date(Date.now() - olderThanMinutes * 60_000).toISOString();
      const { data, error } = await raw()
        .from("ingest_runs")
        .update({ status: "failed", finished_at: now(), error_message: "הריצה נקטעה לפני שהסתיימה" })
        .eq("status", "running")
        .lt("started_at", cutoff)
        .select("id");
      check(error, "סגירת ריצות שנקטעו");
      return (data ?? []).length;
    },

    async hasRunningRun() {
      const { data, error } = await raw().from("ingest_runs").select("id").eq("status", "running").limit(1);
      check(error, "בדיקת ריצה פעילה");
      return (data ?? []).length > 0;
    },

    async startRun({ trigger, from, to }) {
      const { data, error } = await raw()
        .from("ingest_runs")
        .insert({ trigger_source: trigger, business_date_from: from, business_date_to: to })
        .select("id")
        .single();
      check(error, "פתיחת ריצה");
      return Number((data as { id: number | string }).id);
    },

    async finishRun(runId, outcome) {
      const { error } = await raw()
        .from("ingest_runs")
        .update({
          status: outcome.status,
          finished_at: now(),
          files_expected: outcome.filesExpected,
          files_pulled: outcome.filesPulled,
          rows_raw: outcome.rowsRaw,
          rows_core: outcome.rowsCore,
          rows_failed: outcome.rowsFailed,
          failed_step: outcome.failedStep,
          error_message: outcome.errorMessage,
          steps: outcome.steps,
        })
        .eq("id", runId);
      check(error, "סגירת ריצה");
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
      const rows = await readAll<Row>("קריאת הקבצים שנחתו", (from, to) =>
        raw()
          .from("files")
          .select("kind, business_date, sha256, size_bytes, parse_status, rows_failed")
          .gte("business_date", fromDate)
          .order("id")
          .range(from, to),
      );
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
      const { data, error } = await raw().rpc("begin_file", {
        p_run_id: runId,
        p_kind: kind,
        p_file_name: fileName,
        p_business_date: businessDate,
        p_sha256: sha256,
        p_size_bytes: sizeBytes,
      });
      check(error, `raw.begin_file (${fileName})`);
      const row = (Array.isArray(data) ? data[0] : data) as { file_id: number | string; store_lines: boolean } | null;
      if (!row || row.file_id === null || row.file_id === undefined) {
        throw new Error(`raw.begin_file (${fileName}): לא הוחזר מזהה קובץ`);
      }
      return { fileId: Number(row.file_id), storeLines: row.store_lines === true };
    },

    async insertFileLines(fileId, lines) {
      for (const batch of chunks(lines, RAW_BATCH)) {
        const payload = batch.map((l) => ({ file_id: fileId, line_no: l.lineNo, fields: l.fields }));
        const { error } = await raw().from("file_lines").insert(payload);
        check(error, "כתיבה ל-raw.file_lines");
      }
    },

    async insertParseErrors(fileId, issues) {
      for (const batch of chunks(issues, RAW_BATCH)) {
        const payload = batch.map((i) => ({
          file_id: fileId,
          line_no: i.lineNo,
          reason: i.severity === "warning" ? `אזהרה: ${i.reason}` : i.reason,
        }));
        const { error } = await raw().from("parse_errors").insert(payload);
        check(error, "כתיבה ל-raw.parse_errors");
      }
    },

    async finishFile(fileId, outcome) {
      const { error } = await raw()
        .from("files")
        .update({
          line_count: outcome.lineCount,
          parse_status: outcome.parseStatus,
          rows_parsed: outcome.rowsParsed,
          rows_failed: outcome.rowsFailed,
          error_message: outcome.errorMessage,
        })
        .eq("id", fileId);
      check(error, "עדכון מצב קובץ");
    },

    // ── קריאת מפות ──
    async loadStores() {
      type Row = { id: number; comax_code: number; comax_store_id: number | null };
      const rows = await readAll<Row>("קריאת מחסנים", (from, to) =>
        core().from("stores").select("id, comax_code, comax_store_id").order("id").range(from, to),
      );
      return rows.map((r): ExistingStore => ({ id: r.id, comaxCode: r.comax_code, comaxStoreId: r.comax_store_id }));
    },

    async loadEmployees() {
      type Row = { id: number; comax_agent_id: number | null; comax_agent_code: string | null };
      const rows = await readAll<Row>("קריאת עובדים", (from, to) =>
        core().from("employees").select("id, comax_agent_id, comax_agent_code").order("id").range(from, to),
      );
      return rows.map(
        (r): ExistingEmployee => ({ id: r.id, comaxAgentId: r.comax_agent_id, comaxAgentCode: r.comax_agent_code }),
      );
    },

    async loadProductIds() {
      type Row = { id: number; comax_item_id: number };
      const rows = await readAll<Row>("קריאת מוצרים", (from, to) =>
        core()
          .from("products")
          .select("id, comax_item_id")
          .not("comax_item_id", "is", null)
          .order("id")
          .range(from, to),
      );
      return new Map(rows.map((r) => [r.comax_item_id, r.id]));
    },

    async loadDepartmentIds() {
      const rows = await readAll<{ comax_id: number }>("קריאת מחלקות", (from, to) =>
        core().from("departments").select("comax_id").order("comax_id").range(from, to),
      );
      return new Set(rows.map((r) => r.comax_id));
    },

    async loadProductGroupIds() {
      const rows = await readAll<{ comax_id: number }>("קריאת קבוצות", (from, to) =>
        core().from("product_groups").select("comax_id").order("comax_id").range(from, to),
      );
      return new Set(rows.map((r) => r.comax_id));
    },

    async loadProductCosts(productIds, onDate) {
      type Row = { product_id: number; cost_kind: CostKind; valid_from: string; unit_cost: number | string };
      const out: ProductCostRow[] = [];
      for (const ids of chunks(productIds, IN_LIST)) {
        const rows = await readAll<Row>("קריאת עלויות", (from, to) =>
          core()
            .from("product_costs")
            .select("product_id, cost_kind, valid_from, unit_cost")
            .in("product_id", ids)
            .lte("valid_from", onDate)
            .order("product_id")
            .order("cost_kind")
            .order("valid_from")
            .range(from, to),
        );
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
    async upsertDepartments(rows) {
      const stamp = now();
      for (const batch of chunks(rows, WRITE_BATCH)) {
        const payload = batch.map((r) => ({ comax_id: r.comaxId, name: r.name, updated_at: stamp }));
        const { error } = await core().from("departments").upsert(payload, { onConflict: "comax_id" });
        check(error, "כתיבה ל-core.departments");
      }
      return rows.length;
    },

    async upsertProductGroups(rows) {
      const stamp = now();
      for (const batch of chunks(rows, WRITE_BATCH)) {
        const payload = batch.map((r) => ({
          comax_id: r.comaxId,
          display_code: r.displayCode,
          name: r.name,
          updated_at: stamp,
        }));
        const { error } = await core().from("product_groups").upsert(payload, { onConflict: "comax_id" });
        check(error, "כתיבה ל-core.product_groups");
      }
      return rows.length;
    },

    async upsertProducts(regular, pseudo) {
      for (const batch of chunks(regular, WRITE_BATCH)) {
        const { error } = await core().from("products").upsert(batch, { onConflict: "comax_item_id" });
        check(error, "כתיבה ל-core.products");
      }
      for (const batch of chunks(pseudo, WRITE_BATCH)) {
        const payload = batch.map((r) => ({ ...r, is_pseudo: true }));
        const { error } = await core().from("products").upsert(payload, { onConflict: "comax_item_id" });
        check(error, "כתיבה ל-core.products (פריטים חשבונאיים)");
      }
      return regular.length + pseudo.length;
    },

    async ensureProducts(stubs) {
      for (const batch of chunks(stubs, WRITE_BATCH)) {
        const { error } = await core()
          .from("products")
          .upsert(batch, { onConflict: "comax_item_id", ignoreDuplicates: true });
        check(error, "יצירת מוצרים זמניים ב-core.products");
      }
      return stubs.length;
    },

    async upsertStores(rows) {
      for (const batch of chunks(rows, WRITE_BATCH)) {
        // רק שלוש העמודות האלה נשלחות, ולכן הסיווג שבעל המערכת קבע לא נדרס.
        const { error } = await core().from("stores").upsert(batch, { onConflict: "comax_code" });
        check(error, "כתיבה ל-core.stores");
      }
      return rows.length;
    },

    async upsertEmployees(links, inserts) {
      // עובד קיים: עדכון המזהים של קומקס בלבד, שורה שורה (עשרות שורות לכל היותר).
      for (const link of links) {
        const { error } = await core()
          .from("employees")
          .update({ comax_agent_id: link.comax_agent_id, comax_agent_code: link.comax_agent_code })
          .eq("id", link.id);
        check(error, "עדכון core.employees");
      }
      for (const batch of chunks(inserts, WRITE_BATCH)) {
        const { error } = await core().from("employees").insert(batch);
        check(error, "כתיבה ל-core.employees");
      }
      return links.length + inserts.length;
    },

    // ── core: עובדות ──
    replaceSalesDay(date, rows, runId) {
      // origin נשלח במפורש: שורה שהגיעה מהמסד הישן לאותו יום הופכת לשורת SFTP.
      return replaceDay("sales_daily", "sale_date,store_id,product_id", date, rows, runId, { origin: "sftp" });
    },

    replaceSaleLinesDay(date, rows, runId) {
      return replaceDay("sale_lines", "comax_doc_id,comax_line_id", date, rows, runId);
    },

    // ── mart ותחזוקה ──
    async refreshMart(since) {
      const { data, error } = await mart().rpc("refresh_all", { p_since: since });
      check(error, "mart.refresh_all");
      return data;
    },

    async refreshDataStatus() {
      const { error } = await mart().rpc("refresh_data_status");
      check(error, "mart.refresh_data_status");
    },

    async purgeExpired() {
      const { data, error } = await raw().rpc("purge_expired");
      check(error, "raw.purge_expired");
      return Number(data ?? 0);
    },
  };
}
