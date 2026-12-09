/**
 * בדיקת החוזה בין db/supabase.ts לפונקציות שבסכמה ingest, מול Postgres אמיתי.
 *
 * הבדיקה מדלגת על עצמה אם INGEST_TEST_PGPORT לא מוגדר, ולכן ב-CI וב-`vitest run`
 * רגיל היא לא רצה. הרצה מקומית, מול אשכול שכל ההגירות הורצו בו:
 *   INGEST_TEST_PGPORT=54330 npx vitest run src/ingest/db/supabase.pg.test.ts
 * (רשות: INGEST_TEST_PGHOST, ברירת מחדל ‎/tmp; INGEST_TEST_PGDATABASE, ברירת מחדל compass.)
 *
 * אין כאן supabase-js מול שרת ואין PostgREST. במקומם מתאם קטן שמדמה את
 * `client.schema("ingest").rpc(fn, args)` דרך psql, באותה דרך שבה PostgREST מריץ
 * פונקציה: שמות הפרמטרים חייבים להתאים בדיוק לחתימה, והערכים עוברים כ-JSON אחד
 * שמפורק לפי טיפוסי הפרמטרים (json_to_record), בתפקיד service_role. כך נבדקים שמות
 * הפרמטרים, צורת ה-jsonb והערכים שחוזרים. מה שלא נבדק: PostgREST עצמו (חשיפת
 * הסכמה, מגבלות גודל בקשה וזמן) ו-supabase-js.
 *
 * כל המזהים כאן מומצאים וגבוהים (9xxx), כדי לא להתנגש בנתונים אחרים באותו מסד.
 */
import { execFileSync } from "node:child_process";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { addDays, israelDate, toComaxFileDate } from "../dates";
import { MemoryFtp } from "../ftp/client";
import { runIngest } from "../run";
import { file, headerRow, lineRow, prtRow, prtSpkRow, salesRow, stockRow, supplierRow } from "../test-fixtures";
import { createSupabaseIngestDb, rawLineBatches } from "./supabase";

const PORT = process.env.INGEST_TEST_PGPORT;
const HOST = process.env.INGEST_TEST_PGHOST ?? "/tmp";
const DATABASE = process.env.INGEST_TEST_PGDATABASE ?? "compass";

/** מריץ SQL דרך psql ומחזיר את הפלט (שורה לכל רשומה, בלי כותרות). */
function psql(sql: string): string {
  return execFileSync(
    "psql",
    ["-h", HOST, "-p", String(PORT), "-U", "postgres", "-d", DATABASE, "-v", "ON_ERROR_STOP=1", "-q", "-A", "-t", "-f", "-"],
    { input: sql, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 },
  ).trim();
}

type Signature = { names: string[]; types: string[]; returns: string };
const signatures = new Map<string, Signature | null>();

function signatureOf(fn: string): Signature | null {
  if (!/^[a-z_]+$/.test(fn)) return null;
  if (!signatures.has(fn)) {
    const out = psql(`
      select json_build_object(
        'names', coalesce(p.proargnames, '{}'),
        'types', coalesce((select array_agg(format_type(t.oid, null) order by t.ord)
                           from unnest(p.proargtypes) with ordinality as t(oid, ord)), '{}'),
        'returns', format_type(p.prorettype, null))
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'ingest' and p.proname = '${fn}'`);
    signatures.set(fn, out === "" ? null : (JSON.parse(out) as Signature));
  }
  return signatures.get(fn) ?? null;
}

const calls = new Set<string>();

/** מדמה את rpc של supabase-js: מחזיר { data, error } ולא זורק. */
function rpc(fn: string, args: Record<string, unknown> = {}): { data: unknown; error: { message: string } | null } {
  calls.add(fn);
  const signature = signatureOf(fn);
  const sent = Object.keys(args).sort().join(", ");
  // PostgREST מוצא פונקציה לפי שמות הפרמטרים שנשלחו; שם שגוי או חסר = הפונקציה לא נמצאה.
  if (!signature || [...signature.names].sort().join(", ") !== sent) {
    return { data: null, error: { message: `Could not find the function ingest.${fn}(${sent}) in the schema cache` } };
  }
  const json = JSON.stringify(args);
  const tag = "$ingest_test_payload$";
  if (json.includes(tag)) throw new Error("payload contains the quoting tag");
  const columns = signature.names.map((name, i) => `${name} ${signature.types[i]}`).join(", ");
  const named = signature.names.map((name) => `${name} => a.${name}`).join(", ");
  const invoke = `ingest.${fn}(${named})`;
  const from = signature.names.length > 0 ? ` from json_to_record(${tag}${json}${tag}::json) as a(${columns})` : "";
  const select =
    signature.returns === "void" ? `select ${invoke}${from};` : `select coalesce(to_json(${invoke})::text, 'null')${from};`;
  try {
    const out = psql(`set role service_role;\n${select}`);
    return { data: signature.returns === "void" || out === "" ? null : JSON.parse(out), error: null };
  } catch (error) {
    const stderr = String((error as { stderr?: unknown }).stderr ?? error);
    return { data: null, error: { message: /ERROR:\s+(.*)/.exec(stderr)?.[1] ?? stderr } };
  }
}

const client = {
  schema(name: string) {
    if (name !== "ingest") throw new Error(`unexpected schema ${name}`);
    return { rpc: async (fn: string, args?: Record<string, unknown>) => rpc(fn, args) };
  },
} as unknown as SupabaseClient;

const TODAY = israelDate(new Date());
const D = toComaxFileDate(TODAY);
const HASH = (c: string) => c.repeat(64);

const MASTERS = {
  "Departments.txt": file([9102, "מחלקה לבדיקה א"], [9103, "מחלקה לבדיקה ב"]),
  "PrtGroups.txt": file([9147, 9201, "קבוצה לבדיקה א"], [9161, 9215, "קבוצה לבדיקה ב"]),
  "Prt.txt": file(
    prtRow(91001, "9990000000011", "מוצר לבדיקה 1", 9102, 9147),
    prtRow(91002, "9990000000028", "מוצר לבדיקה 2", 9103, 9161),
    prtRow(91003, "777777777", "פריט חשבונאי לבדיקה", 0, 0),
    prtRow("12x", "bad", "שורה פגומה", 0, 0),
  ),
  "Store.txt": file([9303, 9301, "סניף לבדיקה א"], [9312, 9305, "סניף לבדיקה ב"]),
  "Sochen.txt": file([9501, "9545", "עובד לבדיקה 1"], [9502, "9526", "עובד לבדיקה 2"]),
};
const HEADERS = file(headerRow(970001, 9303, TODAY, "320.00", 9501), headerRow(970002, 9312, TODAY, "70.00", 9502));

function dayFiles(sales: string, lines: string): Record<string, string> {
  return {
    ...MASTERS,
    [`DailySales_${D}.txt`]: sales,
    [`KupaDoc_Header_${D}.txt`]: HEADERS,
    [`KupaDoc_Lines_${D}.txt`]: lines,
    [`Header_270Doc_${D}.txt`]: file([1, 2, "כותרת"]),
    [`Header_470Doc_${D}.txt`]: file([1, 2]),
    [`Header_HechzerSpk_${D}.txt`]: file([1, 2]),
    [`Lines_HechzerSpk_${D}.txt`]: file([1, 2, 3]),
  };
}

const testSales = `
  from core.sales_daily s
  join core.stores st on st.id = s.store_id
  join core.products p on p.id = s.product_id
  where s.sale_date = date '${TODAY}' and st.comax_code in (9301, 9305)`;
const testLines = `from core.sale_lines l where l.comax_doc_id in (970001, 970002)`;

// כל קריאה כאן היא תהליך psql, וריצה שלמה היא עשרות קריאות: יותר מברירת המחדל של vitest.
describe.skipIf(!PORT)("db/supabase.ts מול הפונקציות האמיתיות בסכמה ingest", { timeout: 60_000 }, () => {
  it("ריצה שלמה פעמיים: היום מוחלף, ושורה שנעלמה מהקובץ נעלמת מהמסד", async () => {
    const db = createSupabaseIngestDb(client);
    const run = (files: Record<string, string>) =>
      runIngest({ db, connectFtp: async () => new MemoryFtp(files) }, { trigger: "manual", today: TODAY, lookbackDays: 0 });

    const first = await run(
      dayFiles(
        file(
          salesRow(9303, TODAY, 91001, "1.00", "180.00"),
          salesRow(9303, TODAY, 91002, "2.00", "140.00"),
          salesRow(9312, TODAY, 91002, "1.00", "70.00"),
          salesRow(9312, TODAY, 91999, "1.00", "15.50"), // פריט שאינו ב-Prt: נוצר לו מוצר זמני
        ),
        file(
          lineRow(1, 970001, 91001, "1.00", "180.00"),
          lineRow(2, 970001, 91002, "2.00", "140.00", "12.50", "160.00"),
          lineRow(1, 970002, 91002, "1.00", "70.00"),
        ),
      ),
    );
    expect(first.error).toBeNull();
    expect(first).toMatchObject({ status: "success", failedStep: null, filesExpected: 12, rowsFailed: 1 });
    const runId = first.runId;
    expect(runId).toEqual(expect.any(Number));

    expect(psql(`select count(*), sum(s.qty)::float, sum(s.revenue)::float, bool_and(s.origin = 'sftp' and s.ingest_run_id = ${runId}) ${testSales}`)).toBe(
      "4|5|405.5|t",
    );
    expect(psql(`select count(*), count(l.employee_id), max(l.discount_pct)::float, max(l.list_price)::float ${testLines}`)).toBe("3|3|12.5|180");
    expect(psql(`select is_pseudo from core.products where comax_item_id = 91003`)).toBe("t");
    expect(psql(`select name from core.products where comax_item_id = 91999`)).toContain("91999");
    expect(psql(`select kind, counts_in_inventory from core.stores where comax_code = 9301`)).toBe("unclassified|f");
    expect(psql(`select status, finished_at is not null, files_pulled > 0, rows_raw > 0, jsonb_array_length(steps) > 3 from raw.ingest_runs where id = ${runId}`)).toBe(
      "success|t|t|t|t",
    );
    expect(
      psql(`select string_agg(f.kind || ':' || f.parse_status, ',' order by f.kind) from raw.files f
            where f.business_date = date '${TODAY}' and f.kind in ('daily_sales','kupa_doc_lines','doc270_header','doc470_header','hechzer_spk_header','hechzer_spk_lines')`),
    ).toBe("daily_sales:parsed,doc270_header:landed,doc470_header:landed,hechzer_spk_header:landed,hechzer_spk_lines:landed,kupa_doc_lines:parsed");
    // השורות ב-raw כפי שהגיעו, כולל עברית
    expect(
      psql(`select l.fields[3] from raw.file_lines l join raw.files f on f.id = l.file_id
            where f.kind = 'doc270_header' and f.business_date = date '${TODAY}' and l.line_no = 1`),
    ).toBe("כותרת");
    // השורה הפגומה ב-Prt נרשמה כשגיאת פענוח (אם הקובץ לא דולג כזהה לקובץ של ריצה קודמת)
    expect(
      Number(psql(`select count(*) from raw.parse_errors e join raw.files f on f.id = e.file_id where f.kind = 'prt' and f.business_date = date '${TODAY}'`)),
    ).toBeGreaterThan(0);

    // ריצה שנייה: קומקס שכתב את היום. שורת מכר אחת ושורת קופה אחת כבר אינן בקובץ.
    const second = await run(
      dayFiles(
        file(
          salesRow(9303, TODAY, 91001, "1.00", "180.00"),
          salesRow(9303, TODAY, 91002, "3.00", "210.00"),
          salesRow(9312, TODAY, 91002, "1.00", "70.00"),
        ),
        file(lineRow(1, 970001, 91001, "1.00", "180.00"), lineRow(1, 970002, 91002, "1.00", "70.00")),
      ),
    );
    expect(second.error).toBeNull();
    expect(second.status).toBe("success");
    expect(second.runId).not.toBe(runId);
    expect(psql(`select count(*), sum(s.qty)::float, sum(s.revenue)::float, bool_and(s.ingest_run_id = ${second.runId}) ${testSales}`)).toBe("3|5|460|t");
    expect(psql(`select count(*) ${testSales} and p.comax_item_id = 91999`)).toBe("0");
    expect(psql(`select count(*), bool_or(l.comax_line_id = 2) ${testLines}`)).toBe("2|f");
    expect(psql(`select last_run_status from mart.data_status`)).toBe("success");
    expect(psql(`select count(*) from raw.ingest_runs where status = 'running'`)).toBe("0");
  });

  it("ספקים, קישור פריט-ספק ותמונת מלאי: ריצה שלמה פעמיים", async () => {
    const db = createSupabaseIngestDb(client);
    const month = `${TODAY.slice(0, 7)}-01`;
    const stockFile = `Prt_ItrotStore_${toComaxFileDate(month)}.txt`;
    const run = (suppliers: string, links: string, stock: string) => {
      const ftp = new MemoryFtp({ ...MASTERS, "Suppliers.txt": suppliers, "Prt_Spk.txt": links });
      ftp.put(stockFile, stock, new Date()); // נכתב "עכשיו": התמונה שייכת להיום
      return runIngest({ db, connectFtp: async () => ftp }, { trigger: "manual", today: TODAY, lookbackDays: 0 });
    };
    const ym = TODAY.slice(0, 7);
    const testSuppliers = `from core.suppliers s where s.comax_code in (9601, 9602)`;
    const testLinks = `
      from core.product_suppliers ps
      join core.products p on p.id = ps.product_id
      join core.suppliers s on s.id = ps.supplier_id
      where p.comax_item_id in (91001, 91002)`;
    const testStock = `
      from core.stock_daily sd
      join core.stores st on st.id = sd.store_id
      join core.products p on p.id = sd.product_id
      where sd.stock_date = date '${TODAY}' and st.comax_code in (9301, 9305)`;

    const first = await run(
      file(supplierRow(96010, 9601, "ספק לבדיקה א"), supplierRow(96020, 9602, "ספק לבדיקה ב")),
      file(prtSpkRow(91001, 96010, true), prtSpkRow(91001, 96020, false), prtSpkRow(91002, 96020, true), prtSpkRow(91002, 96999, false)),
      file(
        stockRow(91001, 9303, ym, "4.0", "-512.8200", "4.0"),
        stockRow(91002, 9303, ym, "0.0", "48747.5200", "-120.0"),
        stockRow(91002, 9312, ym, "-2.0"),
      ),
    );
    expect(first.error).toBeNull();
    expect(first.status).toBe("success");
    expect(psql(`select string_agg(s.comax_code || ':' || s.comax_supplier_id || ':' || s.name, ',' order by s.comax_code) ${testSuppliers}`)).toBe(
      "9601:96010:ספק לבדיקה א,9602:96020:ספק לבדיקה ב",
    );
    expect(psql(`select string_agg(p.comax_item_id || '>' || s.comax_code || ':' || ps.is_primary, ',' order by p.comax_item_id, s.comax_code) ${testLinks}`)).toBe(
      "91001>9601:true,91001>9602:false,91002>9602:true",
    );
    expect(psql(`select count(*), sum(sd.qty)::float, bool_and(sd.unit_cost is null and sd.stock_value is null), bool_and(sd.ingest_run_id = ${first.runId}) ${testStock}`)).toBe(
      "2|2|t|t",
    );
    expect(
      psql(`select string_agg(f.kind || ':' || f.parse_status || ':' || coalesce(f.rows_failed, 0), ',' order by f.kind) from raw.files f
            where (f.kind in ('suppliers', 'prt_spk') and f.business_date = date '${TODAY}')
               or (f.kind = 'prt_itrot_store' and f.business_date = date '${month}')`),
    ).toBe("prt_itrot_store:parsed:0,prt_spk:parsed:1,suppliers:parsed:0");
    // mart קורא את תמונת המלאי האחרונה; מחסן שלא סווג אינו נספר במלאי הרשת.
    expect(psql(`select stock_through from mart.data_status`)).toBe(TODAY);
    expect(
      psql(`select t.stock_qty::float from mart.product_store_stats t join core.products p on p.id = t.product_id join core.stores st on st.id = t.store_id
            where p.comax_item_id = 91001 and st.comax_code = 9301`),
    ).toBe("4");
    expect(psql(`select t.stock_qty::float, t.stock_qty_all::float from mart.product_stats t join core.products p on p.id = t.product_id where p.comax_item_id = 91001`)).toBe(
      "0|4",
    );

    // מה שהצינור לא כותב: סימון "ספק כללי" ועלות אחרונה בקישור.
    psql(`update core.suppliers set is_placeholder = true where comax_code = 9601;
          update core.product_suppliers ps set last_cost = 12.5, supplier_item_code = 'abc'
          from core.products p where p.id = ps.product_id and p.comax_item_id = 91002;`);

    // ריצה שנייה: שם ספק השתנה, הספק הראשי של פריט עבר, והמלאי נכתב מחדש עם שורה אחת פחות.
    const second = await run(
      file(supplierRow(96010, 9601, "ספק לבדיקה א (שם חדש)"), supplierRow(96020, 9602, "ספק לבדיקה ב")),
      file(prtSpkRow(91001, 96010, false), prtSpkRow(91001, 96020, true), prtSpkRow(91002, 96020, true)),
      file(stockRow(91001, 9303, ym, "3.0")),
    );
    expect(second.error).toBeNull();
    expect(second.status).toBe("success");
    expect(psql(`select count(*), bool_or(s.is_placeholder), max(s.name) filter (where s.comax_code = 9601) ${testSuppliers}`)).toBe("2|t|ספק לבדיקה א (שם חדש)");
    expect(psql(`select string_agg(p.comax_item_id || '>' || s.comax_code || ':' || ps.is_primary, ',' order by p.comax_item_id, s.comax_code) ${testLinks}`)).toBe(
      "91001>9601:false,91001>9602:true,91002>9602:true",
    );
    expect(psql(`select max(ps.last_cost)::float, max(ps.supplier_item_code) ${testLinks} and p.comax_item_id = 91002`)).toBe("12.5|abc");
    expect(psql(`select count(*), sum(sd.qty)::float, bool_and(sd.ingest_run_id = ${second.runId}) ${testStock}`)).toBe("1|3|t");
    expect(psql(`select count(*) from raw.files f where f.kind = 'prt_itrot_store' and f.business_date = date '${month}'`)).toBe("1");
  });

  it("כל פעולה של IngestDb מול הפונקציה שלה: שמות פרמטרים, צורת jsonb וערכים חוזרים", async () => {
    const db = createSupabaseIngestDb(client);
    const day = addDays(TODAY, -400); // יום רחוק, כדי לא לגעת בנתוני הבדיקה האחרת

    const runId = await db.startRun({ trigger: "backfill", from: day, to: day, staleAfterMinutes: 20 });
    expect(runId).toEqual(expect.any(Number));
    if (runId === null) return;
    try {
      // ריצה אחרת פעילה: null ולא שגיאה
      expect(await db.startRun({ trigger: "cron", from: day, to: day, staleAfterMinutes: 20 })).toBeNull();

      const begun = await db.beginFile({ runId, kind: "htnu", fileName: "Htnu_test.txt", businessDate: day, sha256: HASH("d"), sizeBytes: 42 });
      expect(begun).toEqual({ fileId: expect.any(Number), storeLines: true });
      const lines = [
        { lineNo: 1, fields: ["א", 'מרכאות "כפולות"', "back\\slash", ""] },
        { lineNo: 2, fields: [] },
      ];
      await db.insertFileLines(begun.fileId, lines);
      await db.insertParseErrors(begun.fileId, [
        { lineNo: 2, severity: "rejected", reason: "שורה ריקה" },
        { lineNo: null, severity: "warning", reason: "הערה כללית" },
      ]);
      await db.finishFile(begun.fileId, { lineCount: 2, parseStatus: "failed", rowsParsed: 0, rowsFailed: 1, errorMessage: "בדיקה" });
      expect(psql(`select fields[2] || '|' || fields[3] || '|' || array_length(fields, 1) from raw.file_lines where file_id = ${begun.fileId} and line_no = 1`)).toBe(
        'מרכאות "כפולות"|back\\slash|4',
      );
      expect(psql(`select string_agg(coalesce(line_no::text, '-') || ':' || reason, ';' order by id) from raw.parse_errors where file_id = ${begun.fileId}`)).toBe(
        "2:שורה ריקה;-:אזהרה: הערה כללית",
      );
      const landed = (await db.listLandedFiles(day)).find((f) => f.kind === "htnu" && f.businessDate === day);
      expect(landed).toEqual({ kind: "htnu", businessDate: day, sha256: HASH("d"), sizeBytes: 42, parseStatus: "failed", rowsFailed: 1 });
      await expect(
        db.beginFile({ runId, kind: "customers", fileName: "Customers.txt", businessDate: day, sha256: HASH("e"), sizeBytes: 1 }),
      ).rejects.toThrow(/ingest\.begin_file.*disabled/);

      expect(await db.upsertDepartments([{ lineNo: 1, comaxId: 9801, name: "מחלקה" }])).toBe(1);
      expect(await db.upsertProductGroups([{ lineNo: 1, comaxId: 9802, displayCode: null, name: "קבוצה" }])).toBe(1);
      expect((await db.loadDepartmentIds()).has(9801)).toBe(true);
      expect((await db.loadProductGroupIds()).has(9802)).toBe(true);
      expect(
        await db.upsertProducts(
          [{ comax_item_id: 98001, item_code: "c1", name: "מוצר", department_id: 9801, group_id: 9802 }],
          [{ comax_item_id: 98002, item_code: "777777777", name: "חשבונאי", department_id: null, group_id: null }],
        ),
      ).toBe(2);
      await db.ensureProducts([
        { comax_item_id: 98001, name: "לא אמור להחליף" },
        { comax_item_id: 98003, name: "מוצר זמני" },
      ]);
      expect(psql(`select string_agg(name || ':' || is_pseudo, ',' order by comax_item_id) from core.products where comax_item_id between 98001 and 98003`)).toBe(
        "מוצר:false,חשבונאי:true,מוצר זמני:false",
      );
      expect(await db.upsertStores([{ comax_code: 9811, comax_store_id: 9812, name: "מחסן" }])).toBe(1);

      psql(`delete from core.employees where comax_agent_code in ('9821', '9822');
            insert into core.employees (full_name, comax_agent_code, job_role, origin) values ('עובד קיים', '9821', 'manager', 'manual');`);
      const existing = (await db.loadEmployees()).find((e) => e.comaxAgentCode === "9821");
      expect(existing).toEqual({ id: expect.any(Number), comaxAgentId: null, comaxAgentCode: "9821" });
      expect(
        await db.upsertEmployees(
          [{ id: existing?.id ?? 0, comax_agent_id: 98210, comax_agent_code: "9821" }],
          [{ comax_agent_id: 98220, comax_agent_code: "9822", full_name: "עובד חדש" }],
        ),
      ).toBe(2);
      expect(psql(`select comax_agent_id, job_role, origin from core.employees where comax_agent_code = '9821'`)).toBe("98210|manager|manual");

      const store = (await db.loadStores()).find((s) => s.comaxCode === 9811);
      expect(store).toEqual({ id: expect.any(Number), comaxCode: 9811, comaxStoreId: 9812 });
      const products = await db.loadProductIds();
      const p1 = products.get(98001) ?? 0;
      const p3 = products.get(98003) ?? 0;
      const storeId = store?.id ?? 0;
      const employeeId = (await db.loadEmployees()).find((e) => e.comaxAgentId === 98220)?.id ?? 0;
      expect(p1 * p3 * storeId * employeeId).toBeGreaterThan(0);

      psql(`insert into core.product_costs (product_id, cost_kind, valid_from, unit_cost) values
              (${p1}, 'moving_avg', date '${day}' - 10, 12.3456), (${p1}, 'last_purchase', date '${day}' + 10, 99)
            on conflict do nothing;`);
      expect(await db.loadProductCosts([p1, p3], day)).toEqual([
        { productId: p1, kind: "moving_avg", validFrom: addDays(day, -10), unitCost: 12.3456 },
      ]);
      expect(await db.loadProductCosts([], day)).toEqual([]);

      const sale = { sale_date: day, store_id: storeId, qty: 1, revenue: 10.5, cost: null, cost_kind: null };
      expect(
        await db.replaceSalesDay(day, [{ ...sale, product_id: p1, cost: 12.35, cost_kind: "moving_avg" }, { ...sale, product_id: p3 }], runId),
      ).toEqual({ written: 2, removed: 0 });
      expect(await db.replaceSalesDay(day, [{ ...sale, product_id: p1, qty: -2 }], runId)).toEqual({ written: 1, removed: 1 });
      expect(psql(`select count(*), sum(qty)::float, bool_and(cost is null) from core.sales_daily where sale_date = date '${day}'`)).toBe("1|-2|t");
      await expect(db.replaceSalesDay(day, [], runId)).rejects.toThrow(/no rows/);
      await expect(db.replaceSalesDay(day, [{ ...sale, sale_date: addDays(day, 1), product_id: p1 }], runId)).rejects.toThrow(/every row must have sale_date/);
      expect(psql(`select count(*) from core.sales_daily where sale_date = date '${day}'`)).toBe("1");

      const line = { comax_doc_id: 980001, sale_date: day, store_id: storeId, product_id: p1, qty: 1, revenue: 10.5 };
      const blank = { employee_id: null, list_price: null, discount_pct: null, cost: null };
      expect(
        await db.replaceSaleLinesDay(
          day,
          [
            { ...line, comax_line_id: 1, employee_id: employeeId, list_price: 12, discount_pct: 12.5, cost: 6.17 },
            { ...line, comax_line_id: 2, ...blank },
          ],
          runId,
        ),
      ).toEqual({ written: 2, removed: 0 });
      expect(await db.replaceSaleLinesDay(day, [{ ...line, comax_line_id: 2, ...blank }], runId)).toEqual({ written: 1, removed: 1 });
      expect(psql(`select count(*), min(comax_line_id) from core.sale_lines where sale_date = date '${day}'`)).toBe("1|2");

      // ספקים וקישור פריט-ספק
      psql(`delete from core.product_suppliers ps using core.suppliers s where s.id = ps.supplier_id and s.comax_code in (9831, 9832);
            delete from core.suppliers where comax_code in (9831, 9832);`);
      const supplierRows = [
        { comax_code: 9831, comax_supplier_id: 98310, name: "ספק" },
        { comax_code: 9832, comax_supplier_id: 98320, name: "ספק נוסף" },
      ];
      expect(await db.upsertSuppliers(supplierRows)).toBe(2);
      expect(await db.upsertSuppliers(supplierRows)).toBe(0); // שורה שלא השתנתה לא נכתבת שוב
      expect(await db.upsertSuppliers([{ comax_code: 9831, comax_supplier_id: 98310, name: "ספק בשם אחר" }])).toBe(1);
      await expect(db.upsertSuppliers([{ comax_code: 9833, comax_supplier_id: 98330, name: "  " }])).rejects.toThrow(/every row needs/);
      const suppliers = await db.loadSuppliers();
      const s1 = suppliers.find((s) => s.comaxCode === 9831);
      const s2 = suppliers.find((s) => s.comaxCode === 9832);
      expect(s1).toEqual({ id: expect.any(Number), comaxCode: 9831, comaxSupplierId: 98310 });
      const [sid1, sid2] = [s1?.id ?? 0, s2?.id ?? 0];
      expect(
        await db.upsertProductSuppliers([
          { product_id: p1, supplier_id: sid1, is_primary: true },
          { product_id: p1, supplier_id: sid2, is_primary: false },
        ]),
      ).toBe(2);
      // אצווה שיש בה רק הספק הלא-ראשי אינה מבטלת את הספק הראשי שנקבע באצווה אחרת
      expect(await db.upsertProductSuppliers([{ product_id: p1, supplier_id: sid2, is_primary: false }])).toBe(0);
      expect(psql(`select count(*) filter (where is_primary) from core.product_suppliers where product_id = ${p1}`)).toBe("1");
      // הספק הראשי עובר: הקודם יורד והחדש עולה, באותה קריאה
      expect(await db.upsertProductSuppliers([{ product_id: p1, supplier_id: sid2, is_primary: true }])).toBe(2);
      expect(psql(`select string_agg(supplier_id || ':' || is_primary, ',' order by supplier_id) from core.product_suppliers where product_id = ${p1}`)).toBe(
        `${sid1}:false,${sid2}:true`,
      );

      // תמונת מלאי: החלפת יום שלם
      const stockRowOf = (productId: number, qty: number) => ({
        stock_date: day,
        store_id: storeId,
        product_id: productId,
        qty,
        unit_cost: null,
        stock_value: null,
      });
      expect(await db.replaceStockDay(day, [stockRowOf(p1, 4), stockRowOf(p3, -1.5)], runId)).toEqual({ written: 2, removed: 0 });
      expect(await db.replaceStockDay(day, [{ ...stockRowOf(p1, 3), unit_cost: 12.3456, stock_value: 37.04 }], runId)).toEqual({ written: 1, removed: 1 });
      expect(psql(`select count(*), sum(qty)::float, max(unit_cost)::float, max(stock_value)::float from core.stock_daily where stock_date = date '${day}'`)).toBe(
        "1|3|12.3456|37.04",
      );
      await expect(db.replaceStockDay(day, [], runId)).rejects.toThrow(/no rows/);
      await expect(db.replaceStockDay(day, [stockRowOf(p1, 0)], runId)).rejects.toThrow(/non-zero qty/);
      await expect(db.replaceStockDay(day, [{ ...stockRowOf(p1, 1), stock_date: addDays(day, 1) }], runId)).rejects.toThrow(/every row must have stock_date/);
      await expect(db.replaceStockDay(addDays(TODAY, 5), [{ ...stockRowOf(p1, 1), stock_date: addDays(TODAY, 5) }], runId)).rejects.toThrow(/invalid date/);
      expect(psql(`select count(*) from core.stock_daily where stock_date = date '${day}'`)).toBe("1");

      const martSteps = await db.refreshMart(day);
      expect(Array.isArray(martSteps) && (martSteps as { step: string }[])[0]?.step).toBe("sales");
      expect(await db.purgeExpired()).toEqual(expect.any(Number));
    } finally {
      await db.finishRun(runId, {
        status: "partial",
        filesExpected: 1,
        filesPulled: 1,
        rowsRaw: 2,
        rowsCore: 9,
        rowsFailed: 1,
        failedStep: null,
        errorMessage: null,
        steps: [{ step: "contract-test", note: "בדיקה" }],
      });
    }
    await db.refreshDataStatus();
    expect(psql(`select status, rows_core, steps -> 0 ->> 'note' from raw.ingest_runs where id = ${runId}`)).toBe("partial|9|בדיקה");

    // כל הפונקציות שבסכמה נקראו לפחות פעם אחת דרך db/supabase.ts.
    const all = psql(`select string_agg(p.proname, ',' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'ingest'`);
    expect([...calls].sort().join(",")).toBe(all);
  });

  it("שם פרמטר שגוי נדחה על ידי המתאם, כמו ב-PostgREST", async () => {
    const { data, error } = rpc("landed_files", { from: TODAY });
    expect(data).toBeNull();
    expect(error?.message).toContain("Could not find the function");
  });
});

describe("rawLineBatches", () => {
  it("מחלק לפי מספר שורות ולפי גודל, שומר על הסדר ולא מאבד שורה", () => {
    const small = Array.from({ length: 4500 }, (_, i) => ({ lineNo: i + 1, fields: ["a", "b"] }));
    expect(rawLineBatches(small).map((b) => b.length)).toEqual([2000, 2000, 500]);
    const big = Array.from({ length: 5 }, (_, i) => ({ lineNo: i + 1, fields: ["x".repeat(400_000)] }));
    const batches = rawLineBatches(big);
    expect(batches.map((b) => b.length)).toEqual([2, 2, 1]);
    expect(batches.flat().map((l) => l.lineNo)).toEqual([1, 2, 3, 4, 5]);
    expect(rawLineBatches([])).toEqual([]);
  });
});
