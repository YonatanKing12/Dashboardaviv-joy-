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
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { addDays, israelDate, toComaxFileDate } from "../dates";
import { MemoryFtp } from "../ftp/client";
import { runIngest } from "../run";
import {
  dailyBuyRow,
  file,
  headerRow,
  lineRow,
  priceRow,
  prtRow,
  prtSpkRow,
  receiptLineRow,
  returnHeaderRow,
  returnLineRow,
  salesRow,
  stockRow,
  supplierRow,
  transferHeaderRow,
  transferLineRow,
} from "../test-fixtures";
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
    expect(first).toMatchObject({ status: "success", failedStep: null, filesExpected: 9, rowsFailed: 1 });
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
            where f.business_date = date '${TODAY}' and f.kind in ('daily_sales','kupa_doc_lines','doc270_header')`),
    ).toBe("daily_sales:parsed,doc270_header:landed,kupa_doc_lines:parsed");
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

  it("תעודות כניסה, החזרות לספק והעברות: ריצה שלמה פעמיים, ו-mart ומסך התעודות מתמלאים", async () => {
    const db = createSupabaseIngestDb(client);
    // פריטים, מחסנים וספקים משלה (94xxx), כדי שמלאי ומכר של הבדיקות האחרות לא ישפיעו על החשבון.
    const masters = {
      ...MASTERS,
      "Prt.txt": file(prtRow(94001, "9940000000011", "מוצר תעודות 1", 9102, 9147), prtRow(94002, "9940000000028", "מוצר תעודות 2", 9103, 9161)),
      "Store.txt": file([9403, 9401, "סניף תעודות א"], [9412, 9405, "סניף תעודות ב"], [9406, 9490, "מחסן איזון לבדיקה"]),
      "Suppliers.txt": file(supplierRow(94010, 9461, "ספק תעודות א"), supplierRow(94020, 9462, "ספק תעודות ב")),
    };
    const run = (files: Record<string, string>) =>
      runIngest({ db, connectFtp: async () => new MemoryFtp({ ...masters, ...files }) }, { trigger: "manual", today: TODAY, lookbackDays: 0 });
    const sales = file(salesRow(9403, TODAY, 94001, "2.00", "5000.00"), salesRow(9412, TODAY, 94001, "1.00", "2500.00"));
    const kupa = {
      [`KupaDoc_Header_${D}.txt`]: file(headerRow(974001, 9403, TODAY, "5000.00", 9501)),
      [`KupaDoc_Lines_${D}.txt`]: file(lineRow(1, 974001, 94001, "2.00", "5000.00")),
    };
    const testReceipts = `
      from core.receipts r
      join core.suppliers su on su.id = r.supplier_id
      join core.stores st on st.id = r.store_id
      where r.comax_doc_id in (9415001, 9415002, 2794001)`;
    const testTransfers = `from core.transfers t where t.comax_doc_id in (9416001, 9416002, 9416003)`;

    // מחסן איזון הספירות מסומן במסד. הסימון נעשה לפני הריצה, ולכן המחסן נוצר כאן ולא מהקובץ.
    psql(`insert into core.stores (comax_code, comax_store_id, name, is_stock_adjustment) values (9490, 9406, 'מחסן איזון לבדיקה', true)
          on conflict (comax_code) do update set is_stock_adjustment = true`);

    const first = await run({
      [`DailySales_${D}.txt`]: sales,
      ...kupa,
      // תעודה 2794101 (מזהה 9415001): 5 יחידות של 94001 ב-2,000 ו-2 של 94002, למחסן 9403 מספק 94010.
      // תעודה 2794102 (9415002): יחידה אחת של 94002 למחסן 9412 מספק 94020, עם מע"מ בשורה.
      [`Doc270_Lines_${D}.txt`]: file(
        receiptLineRow(2794101, 1, 94001, "5.0", "2000.0000", "10000.0000", 9415001),
        receiptLineRow(2794101, 2, 94002, "2.0", "150.0000", "300.0000", 9415001),
        receiptLineRow(2794102, 1, 94002, "1.0", "118.0000", "100.0000", 9415002, "18.0000"),
      ),
      [`DailyBuy_${D}.txt`]: file(
        dailyBuyRow(9403, TODAY, 94001, "5.0", "10000.0000", 94010),
        dailyBuyRow(9403, TODAY, 94002, "2.0", "300.0000", 94010),
        dailyBuyRow(9412, TODAY, 94002, "0.0", "-50.0000", 94020),
        dailyBuyRow(9412, TODAY, 94001, "7.0", ".0000", 0),
      ),
      [`HechzerSpk_Header_${D}.txt`]: file(returnHeaderRow(2794001, TODAY, 94020, 9412, "150.0000")),
      [`HechzerSpk_Lines_${D}.txt`]: file(returnLineRow(2794001, 1, 94002, "-1.0", "150.0000", "-150.0000")),
      [`Doc470_Header_${D}.txt`]: file(
        transferHeaderRow(4794001, TODAY, 9403, 9412, 9416001),
        transferHeaderRow(4794002, TODAY, 9412, 9403, 9416002),
        transferHeaderRow(4794003, TODAY, 9403, 9406, 9416003),
      ),
      [`Doc470_Lines_${D}.txt`]: file(
        transferLineRow(4794001, 1, 94001, "2.0", 9416001),
        transferLineRow(4794001, 2, 94002, "1.0", 9416001),
        transferLineRow(4794002, 1, 94002, "1.0", 9416002),
        transferLineRow(4794003, 1, 94001, "-3.0", 9416003),
      ),
    });
    expect(first.error).toBeNull();
    expect(first.notes.filter((n) => !n.includes("Prt.txt") && !n.includes("אין מחירון"))).toEqual([]);
    expect(first.status).toBe("success");

    expect(
      psql(`select string_agg(r.comax_doc_type || ':' || r.doc_number || ':' || r.kind || ':' || st.comax_code || ':' || su.comax_code || ':' || r.received_on || ':' || r.total_cost::float,
                              ',' order by r.comax_doc_id) ${testReceipts}`),
    ).toBe(
      `hechzer_spk:2794001:supplier_return:9405:9462:${TODAY}:150,270:2794101:receipt:9401:9461:${TODAY}:10300,270:2794102:receipt:9405:9462:${TODAY}:100`,
    );
    expect(
      psql(`select string_agg(r.doc_number || '/' || l.line_no || ':' || l.qty::float || 'x' || l.unit_cost::float || '=' || l.line_total::float, ',' order by r.comax_doc_id, l.line_no)
            from core.receipt_lines l join core.receipts r on r.id = l.receipt_id where r.comax_doc_id in (9415001, 9415002, 2794001)`),
    ).toBe("2794001/1:1x150=150,2794101/1:5x2000=10000,2794101/2:2x150=300,2794102/1:1x100=100");
    // העברות: שתי תעודות רגילות; התעודה מול מחסן איזון הספירות אינה נכתבת.
    expect(psql(`select count(*), sum(t.qty)::float, count(distinct t.comax_doc_id), bool_and(t.transfer_date = date '${TODAY}' and t.unit_cost is null) ${testTransfers}`)).toBe(
      "3|4|2|t",
    );
    expect(
      psql(`select string_agg(f.kind || ':' || f.parse_status || ':' || coalesce(f.rows_parsed, -1) || ':' || coalesce(f.rows_failed, 0), ',' order by f.kind)
            from raw.files f where f.business_date = date '${TODAY}'
              and f.kind in ('doc270_lines','daily_buy','hechzer_spk_header','hechzer_spk_lines','doc470_header','doc470_lines')`),
    ).toBe("daily_buy:parsed:4:0,doc270_lines:parsed:3:0,doc470_header:parsed:3:0,doc470_lines:parsed:3:0,hechzer_spk_header:parsed:1:0,hechzer_spk_lines:parsed:1:0");
    expect(
      psql(`select count(*) from raw.parse_errors e join raw.files f on f.id = e.file_id
            where f.business_date = date '${TODAY}' and f.kind in ('doc270_lines','daily_buy','hechzer_spk_header','hechzer_spk_lines','doc470_header','doc470_lines')`),
    ).toBe("0");
    expect(psql(`select count(*) from raw.ingest_runs r, jsonb_array_elements(r.steps) e where r.id = ${first.runId} and e ->> 'step' in ('receipts', 'transfers')`)).toBe("2");

    // mart: הפונקציות הקיימות מתמלאות מהתעודות, בלי שינוי.
    expect(
      psql(`select t.last_unit_cost::float, su.comax_code, t.first_receipt_date, t.last_receipt_date
            from mart.product_stats t join core.products p on p.id = t.product_id left join core.suppliers su on su.id = t.last_supplier_id
            where p.comax_item_id = 94001`),
    ).toBe(`2000|9461|${TODAY}|${TODAY}`);
    // FIFO ברמת הרשת: נכנסו 5 יחידות של 94001 ונמכרו 3 (בשני מחסנים) באותו יום.
    expect(
      psql(`select string_agg(s.doc_number || ':' || p.comax_item_id || ':' || s.qty_received::float || ':' || s.qty_sold::float || ':' || s.qty_remaining::float || ':' || s.remaining_value::float,
                              ',' order by s.doc_number, p.comax_item_id)
            from mart.receipt_line_status s join core.products p on p.id = s.product_id where p.comax_item_id in (94001, 94002)`),
    ).toBe("2794101:94001:5:3:2:4000,2794101:94002:2:0:2:300,2794102:94002:1:0:1:100");
    // ההחזרה לספק אינה שורת קליטה, ונספרת בנפרד בקניות מהספק.
    expect(
      psql(`select string_agg(su.comax_code || ':' || m.receipts_total::float || ':' || m.returns_total::float || ':' || m.receipts_count, ',' order by su.comax_code)
            from mart.supplier_purchases_monthly m join core.suppliers su on su.id = m.supplier_id
            where su.comax_code in (9461, 9462) and m.month = date_trunc('month', date '${TODAY}')::date`),
    ).toBe("9461:10300:0:1,9462:100:150:1");
    // ה-view שמסך התעודות קורא: השורה היקרה מסומנת מעל הסף, עם ספק, מחסן וחלון החזרה.
    expect(
      psql(`select a.supplier_name, a.store_name, a.above_cost_threshold, a.return_deadline - a.received_on, a.qty_remaining::float
            from app.receipt_alerts a join core.products p on p.id = a.product_id where p.comax_item_id = 94001`),
    ).toBe("ספק תעודות א|סניף תעודות א|t|14|2");
    expect(psql(`select bool_or(a.above_cost_threshold) from app.receipt_alerts a join core.products p on p.id = a.product_id where p.comax_item_id = 94002`)).toBe("f");

    // החלטה על שורה 2 של התעודה הראשונה: היא לא תימחק גם כשקומקס ישלח את התעודה בלעדיה.
    psql(`insert into app.receipt_decisions (receipt_line_id, action)
          select l.id, 'keep' from core.receipt_lines l join core.receipts r on r.id = l.receipt_id
          where r.comax_doc_id = 9415001 and l.line_no = 2`);
    const receiptIds = psql(`select string_agg(r.id::text, ',' order by r.comax_doc_id) ${testReceipts}`);

    // ריצה שנייה על אותם קבצים: הכול מדולג, ושום דבר לא מוכפל.
    const same = await run({
      [`DailySales_${D}.txt`]: sales,
      ...kupa,
      [`Doc270_Lines_${D}.txt`]: file(
        receiptLineRow(2794101, 1, 94001, "5.0", "2000.0000", "10000.0000", 9415001),
        receiptLineRow(2794101, 2, 94002, "2.0", "150.0000", "300.0000", 9415001),
        receiptLineRow(2794102, 1, 94002, "1.0", "118.0000", "100.0000", 9415002, "18.0000"),
      ),
      [`DailyBuy_${D}.txt`]: file(
        dailyBuyRow(9403, TODAY, 94001, "5.0", "10000.0000", 94010),
        dailyBuyRow(9403, TODAY, 94002, "2.0", "300.0000", 94010),
        dailyBuyRow(9412, TODAY, 94002, "0.0", "-50.0000", 94020),
        dailyBuyRow(9412, TODAY, 94001, "7.0", ".0000", 0),
      ),
      [`HechzerSpk_Header_${D}.txt`]: file(returnHeaderRow(2794001, TODAY, 94020, 9412, "150.0000")),
      [`HechzerSpk_Lines_${D}.txt`]: file(returnLineRow(2794001, 1, 94002, "-1.0", "150.0000", "-150.0000")),
    });
    expect(same.error).toBeNull();
    expect(same.status).toBe("success");
    expect(same.filesUnchanged).toBeGreaterThanOrEqual(4);
    expect(psql(`select count(*), bool_and(r.ingest_run_id = ${first.runId}) ${testReceipts}`)).toBe("3|t");

    // ריצה שלישית: קומקס שלח את התעודה הראשונה מחדש, בכמות אחרת ובלי שורה 2, וההחזרה כבר אינה בקבצים.
    const third = await run({
      [`DailySales_${D}.txt`]: sales,
      ...kupa,
      [`Doc270_Lines_${D}.txt`]: file(
        receiptLineRow(2794101, 1, 94001, "4.0", "2000.0000", "8000.0000", 9415001),
        receiptLineRow(2794102, 1, 94002, "1.0", "118.0000", "100.0000", 9415002, "18.0000"),
      ),
      [`DailyBuy_${D}.txt`]: file(dailyBuyRow(9403, TODAY, 94001, "4.0", "8000.0000", 94010), dailyBuyRow(9412, TODAY, 94002, "1.0", "100.0000", 94020)),
      [`Doc470_Header_${D}.txt`]: file(transferHeaderRow(4794001, TODAY, 9403, 9412, 9416001)),
      [`Doc470_Lines_${D}.txt`]: file(transferLineRow(4794001, 1, 94001, "6.0", 9416001)),
    });
    expect(third.error).toBeNull();
    expect(third.status).toBe("success");
    // אותן תעודות (אותם מזהים במסד), לא תעודות חדשות; התעודה שלא נשלחה שוב נשארת.
    expect(psql(`select string_agg(r.id::text, ',' order by r.comax_doc_id) ${testReceipts}`)).toBe(receiptIds);
    expect(
      psql(`select string_agg(l.line_no || ':' || l.qty::float, ',' order by l.line_no), max(r.total_cost)::float
            from core.receipt_lines l join core.receipts r on r.id = l.receipt_id where r.comax_doc_id = 9415001`),
    ).toBe("1:4,2:2|8000");
    expect(psql(`select count(*), sum(t.qty)::float ${testTransfers}`)).toBe("1|6");
    expect(psql(`select count(*) from raw.ingest_runs r, jsonb_array_elements(r.steps) e where r.id = ${third.runId} and e ->> 'step' = 'receipts' and (e ->> 'keptLines')::int = 1`)).toBe("1");
    expect(psql(`select s.qty_received::float, s.qty_sold::float from mart.receipt_line_status s join core.products p on p.id = s.product_id where p.comax_item_id = 94001`)).toBe(
      "4|3",
    );
    expect(psql(`select count(*) from raw.ingest_runs where status = 'running'`)).toBe("0");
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

      const begun = await db.beginFile({ runId, kind: "doc270_header", fileName: "Doc270_Header_test.txt", businessDate: day, sha256: HASH("d"), sizeBytes: 42 });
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
      const landed = (await db.listLandedFiles(day)).find((f) => f.kind === "doc270_header" && f.businessDate === day);
      expect(landed).toEqual({ kind: "doc270_header", businessDate: day, sha256: HASH("d"), sizeBytes: 42, parseStatus: "failed", rowsFailed: 1 });
      // Htnu (יומן הנהלת החשבונות, עם שמות לקוחות) מכובה במרשם כמו Customers: גם קוד ישן שינסה להנחית אותו יידחה
      await expect(
        db.beginFile({ runId, kind: "htnu", fileName: "Htnu_test.txt", businessDate: day, sha256: HASH("f"), sizeBytes: 1 }),
      ).rejects.toThrow(/ingest\.begin_file.*htnu is disabled/);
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
      expect(store).toEqual({ id: expect.any(Number), comaxCode: 9811, comaxStoreId: 9812, isStockAdjustment: false });
      expect(await db.upsertStores([{ comax_code: 9813, comax_store_id: 9814, name: "מחסן שני" }])).toBe(1);
      const storeId2 = (await db.loadStores()).find((s) => s.comaxCode === 9813)?.id ?? 0;
      expect(storeId2).toBeGreaterThan(0);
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

      // תעודות כניסה והחזרות: upsert לפי תעודה
      const receiptDoc = (docId: number, lines: { line_no: number; product_id: number; qty: number; unit_cost: number }[]) => ({
        comax_doc_type: "270",
        comax_doc_id: docId,
        doc_number: `27${docId}`,
        kind: "receipt" as const,
        supplier_id: sid1,
        store_id: storeId,
        received_on: day,
        total_cost: 100,
        lines,
      });
      expect(
        await db.upsertReceipts(
          [
            receiptDoc(98501, [
              { line_no: 1, product_id: p1, qty: 2, unit_cost: 10.1234 },
              { line_no: 2, product_id: p3, qty: 1, unit_cost: 0 },
            ]),
            { ...receiptDoc(2798502, [{ line_no: 1, product_id: p1, qty: 1, unit_cost: 5 }]), comax_doc_type: "hechzer_spk", kind: "supplier_return" as const },
          ],
          runId,
        ),
      ).toEqual({ documents: 2, lines: 3, removedLines: 0, keptLines: 0, conflictDocs: [] });
      const testReceipts = `from core.receipts r where (r.comax_doc_type, r.comax_doc_id) in (('270', 98501), ('hechzer_spk', 2798502))`;
      expect(psql(`select string_agg(r.kind || ':' || r.doc_number || ':' || r.received_on || ':' || r.ingest_run_id, ',' order by r.comax_doc_id) ${testReceipts}`)).toBe(
        `receipt:2798501:${day}:${runId},supplier_return:272798502:${day}:${runId}`,
      );
      // תעודה שנשלחה שוב ביום מאוחר יותר ובלי שורה 2: היא מחליפה את עצמה, ויום הכניסה לא זז קדימה
      expect(
        await db.upsertReceipts([{ ...receiptDoc(98501, [{ line_no: 1, product_id: p1, qty: 3, unit_cost: 11 }]), received_on: addDays(day, 1), supplier_id: sid2 }], runId),
      ).toEqual({ documents: 1, lines: 1, removedLines: 1, keptLines: 0, conflictDocs: [] });
      expect(
        psql(`select r.received_on, r.supplier_id, count(l.id), sum(l.qty)::float, sum(l.line_total)::float
              from core.receipts r join core.receipt_lines l on l.receipt_id = r.id
              where r.comax_doc_type = '270' and r.comax_doc_id = 98501 group by 1, 2`),
      ).toBe(`${day}|${sid2}|1|3|33`);
      // שורה שהחלטה מצביעה עליה נשארת גם כשאינה בגרסה החדשה של התעודה
      psql(`insert into app.receipt_decisions (receipt_line_id, action)
            select l.id, 'keep' from core.receipt_lines l join core.receipts r on r.id = l.receipt_id
            where r.comax_doc_type = '270' and r.comax_doc_id = 98501 and l.line_no = 1`);
      expect(await db.upsertReceipts([receiptDoc(98501, [{ line_no: 5, product_id: p1, qty: 1, unit_cost: 1 }])], runId)).toEqual({
        documents: 1,
        lines: 1,
        removedLines: 0,
        keptLines: 1,
        conflictDocs: [],
      });
      const linesOf98501 = `select string_agg(l.line_no || ':' || l.product_id || ':' || l.qty::float, ',' order by l.line_no) from core.receipt_lines l join core.receipts r on r.id = l.receipt_id where r.comax_doc_id = 98501 and r.comax_doc_type = '270'`;
      expect(psql(linesOf98501)).toBe(`1:${p1}:3,5:${p1}:1`);
      // השורות מוספרו מחדש: בשורה 1, שיש עליה החלטה, נמצא עכשיו פריט אחר. התעודה אינה מתעדכנת
      // (ההחלטה הייתה עוברת לפריט האחר), והתעודה האחרת באותה קריאה נכתבת כרגיל.
      expect(
        await db.upsertReceipts(
          [
            receiptDoc(98501, [{ line_no: 1, product_id: p3, qty: 9, unit_cost: 2 }]),
            receiptDoc(98504, [{ line_no: 1, product_id: p3, qty: 1, unit_cost: 2 }]),
          ],
          runId,
        ),
      ).toEqual({ documents: 1, lines: 1, removedLines: 0, keptLines: 0, conflictDocs: ["2798501"] });
      expect(psql(linesOf98501)).toBe(`1:${p1}:3,5:${p1}:1`);
      expect(psql(`select count(*) from core.receipts where comax_doc_id = 98504 and comax_doc_type = '270'`)).toBe("1");
      // אותו פריט באותה שורה: עדכון רגיל, גם כשיש עליה החלטה.
      expect(
        (await db.upsertReceipts([receiptDoc(98501, [{ line_no: 1, product_id: p1, qty: 4, unit_cost: 11 }, { line_no: 5, product_id: p1, qty: 1, unit_cost: 1 }])], runId)).conflictDocs,
      ).toEqual([]);
      expect(psql(linesOf98501)).toBe(`1:${p1}:4,5:${p1}:1`);
      expect(await db.upsertReceipts([], runId)).toEqual({ documents: 0, lines: 0, removedLines: 0, keptLines: 0, conflictDocs: [] });
      await expect(db.upsertReceipts([receiptDoc(98503, [])], runId)).rejects.toThrow(/at least one line/);
      await expect(db.upsertReceipts([receiptDoc(98503, [{ line_no: 1, product_id: p1, qty: 0, unit_cost: 1 }])], runId)).rejects.toThrow(/qty > 0/);
      await expect(
        db.upsertReceipts([receiptDoc(98503, [{ line_no: 1, product_id: p1, qty: 1, unit_cost: 1 }, { line_no: 1, product_id: p3, qty: 1, unit_cost: 1 }])], runId),
      ).rejects.toThrow(/line number appears twice/);
      const twice = receiptDoc(98503, [{ line_no: 1, product_id: p1, qty: 1, unit_cost: 1 }]);
      await expect(db.upsertReceipts([twice, twice], runId)).rejects.toThrow(/appears twice in p_docs/);
      await expect(db.upsertReceipts([{ ...twice, received_on: addDays(TODAY, 5) }], runId)).rejects.toThrow(/valid received_on/);
      await expect(db.upsertReceipts([twice], runId + 100000)).rejects.toThrow(/is not running/);
      expect(psql(`select count(*) from core.receipts where comax_doc_id = 98503`)).toBe("0");

      // העברות: החלפת יום שלם
      const transferRowOf = (docId: number, lineNo: number, qty: number) => ({
        comax_doc_id: docId,
        line_no: lineNo,
        transfer_date: day,
        from_store_id: storeId,
        to_store_id: storeId2,
        product_id: p1,
        qty,
      });
      expect(await db.replaceTransfersDay(day, [transferRowOf(98601, 1, 2), transferRowOf(98601, 2, 1), transferRowOf(98602, 1, 4)], runId)).toEqual({
        written: 3,
        removed: 0,
      });
      expect(await db.replaceTransfersDay(day, [transferRowOf(98601, 1, 5)], runId)).toEqual({ written: 1, removed: 2 });
      expect(psql(`select count(*), sum(qty)::float, bool_and(unit_cost is null and ingest_run_id = ${runId}) from core.transfers where transfer_date = date '${day}'`)).toBe(
        "1|5|t",
      );
      // תעודה שרשומה תחת יום אחר עוברת ליום החדש ואינה מוכפלת
      const nextDay = addDays(day, 1);
      expect(await db.replaceTransfersDay(nextDay, [{ ...transferRowOf(98601, 1, 6), transfer_date: nextDay }], runId)).toEqual({ written: 1, removed: 0 });
      expect(psql(`select string_agg(transfer_date::text || ':' || qty::float, ',') from core.transfers where comax_doc_id = 98601`)).toBe(`${nextDay}:6`);
      await expect(db.replaceTransfersDay(day, [], runId)).rejects.toThrow(/no rows/);
      await expect(db.replaceTransfersDay(day, [{ ...transferRowOf(98603, 1, 1), transfer_date: nextDay }], runId)).rejects.toThrow(/every row must have transfer_date/);
      await expect(db.replaceTransfersDay(addDays(TODAY, 5), [{ ...transferRowOf(98603, 1, 1), transfer_date: addDays(TODAY, 5) }], runId)).rejects.toThrow(/invalid date/);
      // המחסנים מוחזרים עם הדגל של מחסן איזון הספירות
      expect((await db.loadStores()).find((st) => st.id === storeId)).toMatchObject({ isStockAdjustment: false });

      // ── עלות: core.product_costs ──
      psql(`delete from core.product_costs c where c.product_id in (${p1}, ${p3}) and c.cost_kind = 'last_purchase' and c.valid_from <= date '${day}' + 5`);
      const next = addDays(day, 1);
      expect(
        await db.upsertProductCosts(day, "price_list", [{ product_id: p3, unit_cost: 50 }, { product_id: p1, unit_cost: 20.12345 }], runId),
      ).toEqual({ written: 2, unchanged: 0 });
      // אותן שורות שוב: שום דבר לא נכתב
      expect(
        await db.upsertProductCosts(day, "price_list", [{ product_id: p3, unit_cost: 50 }, { product_id: p1, unit_cost: 20.12345 }], runId),
      ).toEqual({ written: 0, unchanged: 2 });
      // למחרת: רק המחיר שהשתנה נכתב כשורה חדשה
      expect(await db.upsertProductCosts(next, "price_list", [{ product_id: p3, unit_cost: 50 }, { product_id: p1, unit_cost: 22 }], runId)).toEqual({
        written: 1,
        unchanged: 1,
      });
      // תעודת כניסה באותו יום גוברת על המחירון, והמחירון אינו דורס אותה; מחירון שנשלח שוב מחליף את עצמו
      expect(await db.upsertProductCosts(day, "receipt", [{ product_id: p3, unit_cost: 55 }], runId)).toEqual({ written: 1, unchanged: 0 });
      expect(await db.upsertProductCosts(day, "price_list", [{ product_id: p3, unit_cost: 51 }, { product_id: p1, unit_cost: 21 }], runId)).toEqual({
        written: 1,
        unchanged: 1,
      });
      const costRows = (productId: number) =>
        psql(`select string_agg((c.valid_from - date '${day}') || ':' || c.unit_cost::float || ':' || coalesce(c.source, '-'), ',' order by c.valid_from)
              from core.product_costs c where c.product_id = ${productId} and c.cost_kind = 'last_purchase'`);
      expect(costRows(p3)).toBe("0:55:receipt");
      // השורה של יום מאוחר יותר (שהוכנסה למעלה, בלי מקור) לא נגעה
      expect(costRows(p1)).toBe("0:21:price_list,1:22:price_list,10:99:-");
      await expect(db.upsertProductCosts(day, "price_list", [], runId)).rejects.toThrow(/no rows/);
      await expect(db.upsertProductCosts(day, "price_list", [{ product_id: p3, unit_cost: 0 }], runId)).rejects.toThrow(/positive unit_cost/);
      // עלות שמתעגלת לאפס בארבע ספרות נדחית, ולא נשמרת כעלות 0 (רווח של 100%).
      await expect(db.upsertProductCosts(day, "price_list", [{ product_id: p3, unit_cost: 0.00004 }], runId)).rejects.toThrow(/positive unit_cost/);
      await expect(
        db.upsertProductCosts(day, "price_list", [{ product_id: p3, unit_cost: 5 }, { product_id: p3, unit_cost: 6 }], runId),
      ).rejects.toThrow(/appears twice/);
      await expect(db.upsertProductCosts(addDays(TODAY, 5), "price_list", [{ product_id: p3, unit_cost: 5 }], runId)).rejects.toThrow(/invalid date/);
      await expect(db.upsertProductCosts(day, "price_list", [{ product_id: p3, unit_cost: 5 }], runId + 100000)).rejects.toThrow(/not running/);
      expect(rpc("upsert_product_costs", { p_run_id: runId, p_date: day, p_kind: "moving_avg", p_source: "price_list", p_rows: [{ product_id: p3, unit_cost: 5 }] }).error?.message).toContain(
        "not fed by the pipeline",
      );
      expect(rpc("upsert_product_costs", { p_run_id: runId, p_date: day, p_kind: "last_purchase", p_source: "manual", p_rows: [{ product_id: p3, unit_cost: 5 }] }).error?.message).toContain(
        "unknown source",
      );

      // ── השלמת עלות למכירות שנטענו בלי עלות ──
      const before = addDays(day, -1);
      const costDay = addDays(day, 2);
      const bare = { store_id: storeId, qty: 2, revenue: 200, cost: null, cost_kind: null };
      // שורות שנשארו מהשלבים הקודמים של הבדיקה (ומבדיקות אחרות) מתמלאות קודם, כדי שהספירה למטה תהיה רק של השורות שכאן.
      await db.fillSalesCosts(before, runId);
      await db.replaceSalesDay(before, [{ ...bare, sale_date: before, product_id: p3 }], runId);
      await db.replaceSalesDay(
        costDay,
        [
          { ...bare, sale_date: costDay, product_id: p3 },
          { ...bare, sale_date: costDay, product_id: p1, qty: -1 },
          { ...bare, sale_date: costDay, store_id: storeId2, product_id: p3, cost: 1, cost_kind: "supplier_list" },
        ],
        runId,
      );
      psql(`insert into core.sales_daily (sale_date, store_id, product_id, qty, revenue, origin)
            values (date '${costDay}', ${storeId2}, ${p1}, 4, 400, 'legacy')`);
      await db.replaceSaleLinesDay(
        costDay,
        [
          { comax_doc_id: 980011, comax_line_id: 1, sale_date: costDay, store_id: storeId, product_id: p3, qty: 3, revenue: 300, ...blank },
          { comax_doc_id: 980011, comax_line_id: 2, sale_date: costDay, store_id: storeId, product_id: p3, qty: 1, revenue: 100, ...blank, cost: 7 },
        ],
        runId,
      );
      expect(await db.fillSalesCosts(before, runId)).toEqual({ salesDaily: 2, saleLines: 1, firstDate: costDay });
      // לפני שהעלות נכנסה לתוקף: נשאר ריק. עלות רשומה: לא השתנתה. היסטוריה ישנה: לא נגעה.
      // p3: קנייה אחרונה 55. p1: יש לו ממוצע נע (12.3456), והוא גובר על הקנייה האחרונה.
      expect(
        psql(`select string_agg((s.sale_date - date '${day}') || ':' || (s.store_id = ${storeId}) || ':' || (s.product_id = ${p3}) || ':' || coalesce(s.cost::float::text, '-') || ':' || coalesce(s.cost_kind, '-'), ','
                order by s.sale_date, s.store_id = ${storeId} desc, s.product_id = ${p3} desc)
              from core.sales_daily s where s.sale_date in (date '${before}', date '${costDay}') and s.product_id in (${p1}, ${p3})`),
      ).toBe("-1:true:true:-:-,2:true:true:110:last_purchase,2:true:false:-12.35:moving_avg,2:false:true:1:supplier_list,2:false:false:-:-");
      expect(psql(`select string_agg(l.comax_line_id || ':' || l.cost::float, ',' order by l.comax_line_id) from core.sale_lines l where l.comax_doc_id = 980011`)).toBe("1:165,2:7");
      // הרצה חוזרת: אין מה להשלים
      expect(await db.fillSalesCosts(before, runId)).toEqual({ salesDaily: 0, saleLines: 0, firstDate: null });
      await expect(db.fillSalesCosts(before, runId + 100000)).rejects.toThrow(/not running/);
      // ניקוי, כדי שהבדיקה תרוץ שוב על אותו מסד
      psql(`delete from core.sales_daily s where s.sale_date = date '${costDay}' and s.origin = 'legacy' and s.product_id = ${p1};
            delete from core.product_costs c where c.product_id in (${p1}, ${p3}) and c.cost_kind = 'last_purchase' and c.valid_from <= date '${day}' + 5;`);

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

  it("עלות: המחירון והתעודה נכתבים ל-core.product_costs, המכירות מקבלות עלות, ו-mart מציג רווח", async () => {
    const db = createSupabaseIngestDb(client);
    // פריטים ומחסן משלה (95xxx).
    const masters = {
      ...MASTERS,
      "Prt.txt": file(prtRow(95001, "9950000000011", "מוצר עלות 1", 9102, 9147), prtRow(95002, "9950000000028", "מוצר עלות 2", 9103, 9161)),
      "Store.txt": file([9503, 9591, "סניף עלות"]),
      "Suppliers.txt": file(supplierRow(95010, 9561, "ספק עלות")),
    };
    const run = (files: Record<string, string>) =>
      runIngest({ db, connectFtp: async () => new MemoryFtp({ ...masters, ...files }) }, { trigger: "manual", today: TODAY, lookbackDays: 0 });
    // הרצה חוזרת על אותו מסד: מוחקים את מה שהבדיקה כתבה בפעם הקודמת, כולל הקבצים שנחתו (אחרת הם מדולגים כ"לא השתנו").
    psql(`delete from core.product_costs c using core.products p where p.id = c.product_id and p.comax_item_id in (95001, 95002);
          delete from raw.files f where f.business_date = date '${TODAY}' and f.kind in ('price_lists_items', 'doc270_lines', 'daily_buy');`);
    const costs = () =>
      psql(`select string_agg(p.comax_item_id || ':' || c.cost_kind || ':' || c.valid_from || ':' || c.unit_cost::float || ':' || c.source, ',' order by p.comax_item_id, c.valid_from)
            from core.product_costs c join core.products p on p.id = c.product_id where p.comax_item_id in (95001, 95002)`);
    const salesCost = () =>
      psql(`select string_agg(p.comax_item_id || ':' || coalesce(s.cost::float::text, '-') || ':' || coalesce(s.cost_kind, '-'), ',' order by p.comax_item_id)
            from core.sales_daily s join core.products p on p.id = s.product_id
            where s.sale_date = date '${TODAY}' and p.comax_item_id in (95001, 95002)`);
    const sales = { [`DailySales_${D}.txt`]: file(salesRow(9503, TODAY, 95001, "2.00", "5000.00"), salesRow(9503, TODAY, 95002, "1.00", "300.00")) };
    const kupa = {
      [`KupaDoc_Header_${D}.txt`]: file(headerRow(975001, 9503, TODAY, "5300.00", 9501)),
      [`KupaDoc_Lines_${D}.txt`]: file(lineRow(1, 975001, 95001, "2.00", "5000.00"), lineRow(2, 975001, 95002, "1.00", "300.00")),
    };

    // ריצה 1: מכירות בלי שום עלות.
    const first = await run({ ...sales, ...kupa });
    expect(first.error).toBeNull();
    expect(salesCost()).toBe("95001:-:-,95002:-:-");

    // ריצה 2: המחירון של היום הגיע. קובצי המכירות לא השתנו ואינם נטענים שוב, והעלות מושלמת.
    const prices = file(
      priceRow(4, 95001, TODAY, "2990.0000"),
      priceRow(5, 95001, TODAY, "2000.0000"),
      priceRow(5, 95002, TODAY, "180.5000"),
      priceRow(5, 95999, TODAY, "9.0000"),
    );
    const second = await run({ ...sales, ...kupa, [`PriceListsItems_${D}.txt`]: prices });
    expect(second.error).toBeNull();
    expect(second.status).toBe("success");
    expect(costs()).toBe(`95001:last_purchase:${TODAY}:2000:price_list,95002:last_purchase:${TODAY}:180.5:price_list`);
    expect(salesCost()).toBe("95001:4000:last_purchase,95002:180.5:last_purchase");
    expect(
      psql(`select string_agg(l.comax_line_id || ':' || l.cost::float, ',' order by l.comax_line_id) from core.sale_lines l where l.comax_doc_id = 975001`),
    ).toBe("1:4000,2:180.5");
    expect(psql(`select parse_status, rows_parsed, line_count from raw.files where kind = 'price_lists_items' and business_date = date '${TODAY}'`)).toBe("parsed|2|4");
    expect(
      psql(`select d.revenue::float, d.revenue_costed::float, d.gross_profit::float from mart.sales_daily_store d
            join core.stores st on st.id = d.store_id where st.comax_code = 9591 and d.sale_date = date '${TODAY}'`),
    ).toBe("5300|5300|1119.5");

    // ריצה 3: תעודת כניסה של היום, במחיר אחר. היא גוברת על המחירון מיום הכניסה. עלות שכבר רשומה במכירות אינה משתנה.
    const third = await run({
      ...sales,
      ...kupa,
      [`PriceListsItems_${D}.txt`]: prices,
      [`Doc270_Lines_${D}.txt`]: file(receiptLineRow(2795101, 1, 95001, "5.0", "2100.0000", "10500.0000", 9515001)),
      [`DailyBuy_${D}.txt`]: file(dailyBuyRow(9503, TODAY, 95001, "5.0", "10500.0000", 95010)),
    });
    expect(third.error).toBeNull();
    expect(costs()).toBe(`95001:last_purchase:${TODAY}:2100:receipt,95002:last_purchase:${TODAY}:180.5:price_list`);
    expect(salesCost()).toBe("95001:4000:last_purchase,95002:180.5:last_purchase");

    // ריצה 4: קומקס שכתב את קובץ המכירות. היום נטען מחדש, עם העלות שבתוקף ביום המכירה (זו שבתעודה).
    const fourth = await run({
      ...kupa,
      [`DailySales_${D}.txt`]: file(salesRow(9503, TODAY, 95001, "3.00", "7500.00"), salesRow(9503, TODAY, 95002, "1.00", "300.00")),
    });
    expect(fourth.error).toBeNull();
    expect(salesCost()).toBe("95001:6300:last_purchase,95002:180.5:last_purchase");
    expect(psql(`select count(*) from raw.ingest_runs where status = 'running'`)).toBe("0");
  });

  it("הגירה 0036 מוחקת מ-raw רק את קובצי Htnu, עם השורות ובעיות הפענוח שלהם", () => {
    // ingest.begin_file דוחה את הסוג, ולכן קובץ "שנחת בעבר" נוצר כאן ישירות.
    const day = addDays(TODAY, -410);
    psql(`
      delete from raw.files where business_date = date '${day}' and kind in ('htnu', 'doc270_header');
      insert into raw.ingest_runs (trigger_source, business_date_from, business_date_to, status, finished_at)
        values ('manual', date '${day}', date '${day}', 'success', now());
      with r as (select max(id) as id from raw.ingest_runs),
      f as (
        insert into raw.files (run_id, kind, file_name, business_date, sha256, size_bytes, line_count)
        select r.id, k.kind, k.kind || '_test.txt', date '${day}', repeat('a', 64), 10, 2
        from r, (values ('htnu'), ('doc270_header')) as k(kind)
        returning id
      ),
      l as (insert into raw.file_lines (file_id, line_no, fields) select f.id, n, array['שורה', n::text] from f, generate_series(1, 2) n returning 1)
      insert into raw.parse_errors (file_id, line_no, reason) select f.id, 1, 'בדיקה' from f;`);
    const counts = () =>
      psql(`select string_agg(k.kind || ':' || (select count(*) from raw.files f where f.kind = k.kind and f.business_date = date '${day}')
                     || ':' || (select count(*) from raw.file_lines l join raw.files f on f.id = l.file_id where f.kind = k.kind and f.business_date = date '${day}')
                     || ':' || (select count(*) from raw.parse_errors e join raw.files f on f.id = e.file_id where f.kind = k.kind and f.business_date = date '${day}'), ',' order by k.kind)
            from (values ('htnu'), ('doc270_header')) as k(kind)`);
    expect(counts()).toBe("doc270_header:1:2:1,htnu:1:2:1");
    const others = () => psql(`select count(*) from raw.files where kind <> 'htnu'`);
    const before = others();

    psql(readFileSync(join(process.cwd(), "supabase/migrations/20261209000036_purge_htnu.sql"), "utf8"));
    expect(counts()).toBe("doc270_header:1:2:1,htnu:0:0:0");
    expect(psql(`select count(*) from raw.files where kind = 'htnu'`)).toBe("0");
    expect(others()).toBe(before);
    expect(psql(`select is_enabled::text || ':' || (retention_days is null) from raw.file_kinds where kind = 'htnu'`)).toBe("false:true");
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
