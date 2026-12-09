/**
 * בדיקה מקצה לקצה של ההעברה מול Postgres אמיתי.
 *
 * מדלגת על עצמה אם LEGACY_MIGRATION_TEST_PGPORT לא מוגדר, ולכן ב-CI וב-`npm test` רגיל
 * היא לא רצה. הרצה מקומית, מול אשכול שבמסד `compass` שלו הורצו כל ההגירות:
 *   LEGACY_MIGRATION_TEST_PGPORT=54329 npx vitest run scripts/migrate-legacy/migrate.pg.test.mjs
 * (רשות: LEGACY_MIGRATION_TEST_PGHOST, ברירת מחדל ‎/tmp; LEGACY_MIGRATION_TEST_PGTEMPLATE,
 * ברירת מחדל compass; המשתמש postgres. LEGACY_MIGRATION_TEST_KEEP=1 משאיר את שני המסדים
 * הזמניים אחרי הבדיקה, למי שרוצה להריץ מולם את הפקודה ביד.)
 *
 * הבדיקה יוצרת שני מסדים זמניים ומוחקת אותם בסוף: "חדש" (העתק של התבנית) ו"ישן" (סכמת
 * public קטנה בצורת המסד הישן). כל הנתונים מומצאים.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createLegacyReader } from "./legacy-sql.mjs";
import { runMigration } from "./migrate.mjs";
import { renderReport } from "./report.mjs";

const PORT = process.env.LEGACY_MIGRATION_TEST_PGPORT;
const HOST = process.env.LEGACY_MIGRATION_TEST_PGHOST ?? "/tmp";
const TEMPLATE = process.env.LEGACY_MIGRATION_TEST_PGTEMPLATE ?? "compass";
const suffix = `${process.pid}_${Date.now()}`;
const OLD_DB = `legacy_mig_old_${suffix}`;
const NEW_DB = `legacy_mig_new_${suffix}`;
const ALL = ["stores", "employees", "products", "sales", "reported"];

const urlOf = (database) => `postgresql://postgres@localhost/${database}?host=${encodeURIComponent(HOST)}&port=${PORT}`;
const connect = async (database) => {
  const client = new pg.Client({ connectionString: urlOf(database) });
  await client.connect();
  return client;
};
const one = async (client, sql, params) => (await client.query(sql, params)).rows[0];
const all = async (client, sql, params) => (await client.query(sql, params)).rows;

const LEGACY_SCHEMA = `
  create table public.warehouses_config (id integer primary key, name text not null, type text not null default 'physical',
    status text not null default 'active', inventory_type text not null default 'main');
  create table public.agents (id serial primary key, comax_id text not null, full_name text not null, branch_id integer,
    is_active boolean, hire_date date, role text not null default 'agent', hourly_rate numeric, payroll_base numeric);
  create table public.products (id serial primary key, comax_id text not null, name text not null, current_cost numeric);
  create table public.item_daily_sales (id bigserial primary key, product_comax_id text not null, product_name text,
    warehouse_id integer, warehouse_name text, sale_date date not null, qty numeric not null, avg_price numeric,
    total_amount numeric not null, source text, unique (product_comax_id, warehouse_id, sale_date));
  create table public.daily_sales (sale_date date primary key, total_revenue numeric not null, total_profit numeric not null,
    qty numeric, source text);

  insert into public.warehouses_config (id, name) values (1, 'שם ישן א'), (3, 'שם ישן ב'), (9, 'אונליין ישן');
  insert into public.agents (comax_id, full_name, is_active, hire_date, role, hourly_rate) values
    ('11', 'עובד בדיקה קיים', true, null, 'agent', 40),
    ('12', 'עובד בדיקה חדש', false, '2025-03-01', 'manager', 45),
    ('12', 'עובד בדיקה כפול', true, null, 'agent', null);
  insert into public.products (comax_id, name, current_cost) values
    ('A100', 'פריט א', 10), ('1002', 'פריט ב', 20), ('ZZZ9', 'פריט היסטורי', 5), ('NOSALE', 'פריט בלי מכירות', 1);
  insert into public.item_daily_sales (product_comax_id, product_name, warehouse_id, sale_date, qty, total_amount, source) values
    ('A100', 'פריט א',          1,         '2026-06-10', 2,  200.00, 'komax-29sep2026'),
    ('ZZZ9', 'פריט היסטורי',    3,         '2026-06-11', 1,   50.50, 'komax-29sep2026'),
    ('X1',   'זבל',             347540008, '2026-06-12', 4,  999.00, 'komax-10627-2026-09-17'),
    ('1001', 'פריט א',          3,         '2026-09-20', 1,  100.00, null),
    ('A100', 'פריט א',          1,         '2026-09-20', 1,  100.00, 'komax-29sep2026'),
    ('5555', 'פריט לא ב-Prt',   7,         '2026-09-21', -1, -30.00, null),
    ('1002', 'פריט ב',          12,        '2026-09-22', 1,   20.00, null),
    ('DUP',  'קוד כפול',        1,         '2026-06-13', 1,   10.00, 'komax-29sep2026'),
    ('A100', 'פריט א',          1,         '1899-12-30', 1,    5.00, 'komax-29sep2026'),
    ('A100', 'פריט א',          1,         '2026-10-05', 3,  300.00, 'komax-29sep2026'),
    ('A100', 'פריט א',          9,         '2026-07-01', 1,  110.00, 'komax-29sep2026'),
    ('B200', 'פריט ב',          null,      '2026-07-02', 1,   25.00, 'komax-29sep2026');
  insert into public.daily_sales (sale_date, total_revenue, total_profit, qty, source) values
    ('2026-06-10', 1000.00, 300.00, 5, 'excel-upload'),
    ('2026-09-20',  500.00,   0.00, 2, 'sftp:comax-dailysales'),
    ('1899-12-30',    9.00,   1.00, 1, 'excel-upload'),
    ('2026-10-05',  700.00,  70.00, 3, 'excel-upload');
`;

// המצב של המסד החדש אחרי שהצינור של קומקס כבר רץ ובעל המערכת כבר סיווג.
const TARGET_SEED = `
  insert into core.stores (id, comax_code, comax_store_id, name, kind, counts_in_inventory)
    values (901, 1, 3, 'סניף א', 'branch', true), (902, 3, 7, 'סניף ב', 'unclassified', false);
  insert into core.products (id, comax_item_id, item_code, name) values
    (9001, 1001, 'A100', 'פריט א מקומקס'), (9002, 1002, 'B200', 'פריט ב מקומקס'),
    (9003, 1003, 'DUP', 'כפול 1'), (9004, 1004, 'DUP', 'כפול 2');
  insert into core.employees (id, comax_agent_id, comax_agent_code, full_name, job_role, store_id)
    values (801, 77, '11', 'שם שבעל המערכת קבע', 'manager', 901);
  insert into core.sales_daily (sale_date, store_id, product_id, qty, revenue, cost, cost_kind, origin)
    values ('2026-10-05', 901, 9001, 3, 310.00, 150.00, 'moving_avg', 'sftp');
  insert into core.sales_day_reported (sale_date, revenue, profit, qty, origin) values ('2026-10-05', 705.00, 71.00, 3, 'comax_report');
`;

const snapshot = (client) =>
  all(
    client,
    `select 'sales' as t, to_jsonb(s) as row from core.sales_daily s
     union all select 'reported', to_jsonb(r) from core.sales_day_reported r
     union all select 'stores', to_jsonb(st) from core.stores st
     union all select 'products', to_jsonb(p) from core.products p
     union all select 'employees', to_jsonb(e) from core.employees e
     order by 1, 2`,
  );

const line = (report, stage, label) => report.stages.find((s) => s.name === stage).lines.find(([l]) => l.trim() === label)?.[1];
const skips = (report, stage) => Object.fromEntries(report.stages.find((s) => s.name === stage).skipped.map((s) => [s.reason, s.rows]));

describe.skipIf(!PORT)("העברת ההיסטוריה מול Postgres", () => {
  let admin;
  let oldDb;
  let newDb;
  let dryReport;
  let applyReport;
  let pristine;

  const run = async (mode, stages = ALL) => {
    const legacyClient = await connect(OLD_DB);
    const targetClient = await connect(NEW_DB);
    try {
      return await runMigration({ legacyClient, targetClient, mode, stages });
    } finally {
      await legacyClient.end();
      await targetClient.end();
    }
  };

  beforeAll(async () => {
    admin = await connect("postgres");
    await admin.query(`create database ${OLD_DB}`);
    await admin.query(`create database ${NEW_DB} template ${TEMPLATE}`);
    oldDb = await connect(OLD_DB);
    newDb = await connect(NEW_DB);
    await oldDb.query(LEGACY_SCHEMA);
    await newDb.query(TARGET_SEED);
    pristine = await snapshot(newDb);
    dryReport = await run("dry-run");
  }, 120_000);

  afterAll(async () => {
    await oldDb?.end();
    await newDb?.end();
    if (admin && process.env.LEGACY_MIGRATION_TEST_KEEP === "1") await admin.end();
    else if (admin) {
      await admin.query(`drop database if exists ${OLD_DB} with (force)`);
      await admin.query(`drop database if exists ${NEW_DB} with (force)`);
      await admin.end();
    }
  });

  it("dry-run לא כותב דבר, ומדווח מה היה נכתב", async () => {
    expect(await snapshot(newDb)).toEqual(pristine);
    expect(line(dryReport, "stores", "מחסנים שייווצרו")).toBe("1");
    expect(line(dryReport, "employees", "עובדים שייווצרו")).toBe("1");
    expect(line(dryReport, "products", "מוצרים שייווצרו")).toBe("2");
    expect(line(dryReport, "sales", "שורות יעד שייכתבו")).toBe("5");
    expect(line(dryReport, "reported", "שורות שייכתבו")).toBe("2");
    expect(dryReport.refresh).toBeNull();
  });

  it("apply כותב את השורות הנכונות עם origin = 'legacy' ובלי עלות", async () => {
    applyReport = await run("apply");
    const sales = await all(
      newDb,
      `select s.sale_date::text as d, st.comax_code as store, coalesce(p.item_code, p.comax_item_id::text) as product,
              s.qty::float8 as qty, s.revenue::float8 as revenue, s.cost, s.cost_kind, s.ingest_run_id
       from core.sales_daily s join core.stores st on st.id = s.store_id join core.products p on p.id = s.product_id
       where s.origin = 'legacy' order by 1, 2`,
    );
    expect(sales).toEqual([
      { d: "2026-06-10", store: 1, product: "A100", qty: 2, revenue: 200, cost: null, cost_kind: null, ingest_run_id: null },
      { d: "2026-06-11", store: 3, product: "ZZZ9", qty: 1, revenue: 50.5, cost: null, cost_kind: null, ingest_run_id: null },
      { d: "2026-07-01", store: 9, product: "A100", qty: 1, revenue: 110, cost: null, cost_kind: null, ingest_run_id: null },
      // שורת ה-SFTP (מחסן פנימי 3 = קוד 1) נשארה; שורת ה-komax לאותו מפתח לא חוברה אליה.
      { d: "2026-09-20", store: 1, product: "A100", qty: 1, revenue: 100, cost: null, cost_kind: null, ingest_run_id: null },
      { d: "2026-09-21", store: 3, product: "5555", qty: -1, revenue: -30, cost: null, cost_kind: null, ingest_run_id: null },
    ]);
    expect(skips(applyReport, "sales")).toEqual({
      unknown_store_code: 1,
      unknown_store_internal: 1,
      ambiguous_item_code: 1,
      date_out_of_range: 1,
      day_owned_by_pipeline: 1,
      no_store: 1,
      superseded_by_sftp_row: 1,
    });
    expect(line(applyReport, "sales", "שורות במסד הישן")).toBe("12");
    expect(line(applyReport, "sales", "שורות מקור שעברו")).toBe("5");
    expect(line(applyReport, "sales", "נוספו בריצה הזו")).toBe("5");
    expect(line(applyReport, "sales", "חודשים עם הפרש לא מוסבר")).toBe("0");
  });

  it("מוצרים: לפי item_code בלבד לשורת komax, לפי comax_item_id לשורת SFTP; קיימים לא שונו", async () => {
    const created = await all(newDb, "select comax_item_id, item_code, name from core.products where id < 9000 order by name");
    expect(created).toEqual([
      { comax_item_id: null, item_code: "ZZZ9", name: "פריט היסטורי" },
      { comax_item_id: 5555, item_code: null, name: "פריט לא ב-Prt" },
    ]);
    expect((await one(newDb, "select name from core.products where id = 9001")).name).toBe("פריט א מקומקס");
    expect(skips(applyReport, "products")).toEqual({ product_no_sales_unknown_space: 1 });
  });

  it("מחסנים ועובדים: מה שבעל המערכת קבע לא נדרס; חדשים נוצרים עם זהות בלבד", async () => {
    expect(await all(newDb, "select comax_code, comax_store_id, name, kind, counts_in_inventory from core.stores order by comax_code")).toEqual([
      { comax_code: 1, comax_store_id: 3, name: "סניף א", kind: "branch", counts_in_inventory: true },
      { comax_code: 3, comax_store_id: 7, name: "סניף ב", kind: "unclassified", counts_in_inventory: false },
      { comax_code: 9, comax_store_id: null, name: "אונליין ישן", kind: "unclassified", counts_in_inventory: false },
    ]);
    expect(
      await all(newDb, "select comax_agent_id, comax_agent_code, full_name, job_role, store_id, is_active, hired_on::text from core.employees order by comax_agent_code"),
    ).toEqual([
      { comax_agent_id: 77, comax_agent_code: "11", full_name: "שם שבעל המערכת קבע", job_role: "manager", store_id: 901, is_active: true, hired_on: null },
      { comax_agent_id: null, comax_agent_code: "12", full_name: "עובד בדיקה חדש", job_role: "agent", store_id: null, is_active: false, hired_on: "2025-03-01" },
    ]);
    expect((await one(newDb, "select count(*)::integer as n from app.employee_pay")).n).toBe(0);
    expect((await one(newDb, "select count(*)::integer as n from app.app_users")).n).toBe(0);
  });

  it("סיכום יומי: דוח קומקס עם רווח, SFTP בלי רווח, דוח קיים לא נדרס", async () => {
    expect(
      await all(newDb, "select sale_date::text as d, revenue::float8 as revenue, profit::float8 as profit, origin, source_ref from core.sales_day_reported order by 1"),
    ).toEqual([
      { d: "2026-06-10", revenue: 1000, profit: 300, origin: "legacy", source_ref: "excel-upload" },
      { d: "2026-09-20", revenue: 500, profit: null, origin: "legacy", source_ref: "sftp:comax-dailysales" },
      { d: "2026-10-05", revenue: 705, profit: 71, origin: "comax_report", source_ref: null },
    ]);
    expect(skips(applyReport, "reported")).toEqual({ date_out_of_range: 1, day_has_comax_report: 1 });
  });

  it("שורות שאינן 'legacy' לא השתנו", async () => {
    const before = pristine.filter((r) => r.t === "sales" || r.t === "reported");
    const now = (await snapshot(newDb)).filter((r) => (r.t === "sales" || r.t === "reported") && r.row.origin !== "legacy");
    expect(now).toEqual(before);
  });

  it("mart רוענן מהתאריך המוקדם ביותר, וההיסטוריה נראית בסיכום החודשי", async () => {
    expect(applyReport.refresh.error).toBeUndefined();
    expect(applyReport.refresh.since).toBe("2026-06-10");
    expect(applyReport.refresh.steps.map((s) => s.step)).toContain("sales");
    const june = await one(newDb, "select revenue::float8 as revenue, gross_profit::float8 as profit from mart.sales_monthly_network where month = '2026-06-01'");
    // 10/6 מדוח קומקס (1000, רווח 300); 11/6 מסכום השורות (50.5, בלי עלות ולכן בלי רווח).
    expect(june).toEqual({ revenue: 1050.5, profit: 300 });
    expect((await one(newDb, "select revenue::float8 as r from mart.sales_monthly_store where month = '2026-07-01'")).r).toBe(110);
  });

  it("הדוח: סכומים חודשיים, לפי מחסן, ובלי נתונים אישיים", async () => {
    const text = renderReport(applyReport);
    expect(text).toContain("לפי חודש: המסד הישן מול החדש");
    expect(text).toContain("לפי מחסן, 12 החודשים האחרונים");
    expect(text).toContain("אונליין ישן");
    expect(text).toContain("komax-10627-2026-09-17");
    expect(text).toContain("≠ דילוגים");
    expect(text).not.toContain("⚠ לא מוסבר");
    for (const personal of ["עובד בדיקה", "שם שבעל המערכת קבע", "פריט היסטורי", "postgresql://", "localhost"]) {
      expect(text).not.toContain(personal);
    }
    const monthly = applyReport.stages.find((s) => s.name === "sales").tables[0];
    const june = monthly.rows.find((r) => r[0] === "2026-06");
    expect([june[5], june[6], june[7], june[8], june[9]]).toEqual(["1,259.50", "250.50", "1,009.00", "1,009.00", "0.00"]);
  });

  it("ריצה שנייה של apply לא משנה שום דבר", async () => {
    const before = await snapshot(newDb);
    const again = await run("apply");
    expect(await snapshot(newDb)).toEqual(before);
    for (const stage of ["sales", "reported"]) {
      expect(line(again, stage, "נוספו בריצה הזו")).toBe("0");
      expect(line(again, stage, "עודכנו בריצה הזו")).toBe("0");
    }
    expect(line(again, "sales", "נמחקו בריצה הזו (כבר לא בתוכנית)")).toBe("0");
    expect(line(again, "stores", "מחסנים שנוצרו")).toBe("0");
    expect(line(again, "employees", "עובדים שנוצרו")).toBe("0");
    expect(line(again, "products", "מוצרים שנוצרו")).toBe("0");
    expect(line(again, "sales", "שורות 'legacy' במסד החדש עכשיו")).toBe("5");
  });

  it("ריצה חוזרת מחליפה רק שורות 'legacy': יום שהצינור לקח לעצמו יוצא, ושורה שתוקנה מתעדכנת", async () => {
    await newDb.query(
      "insert into core.sales_daily (sale_date, store_id, product_id, qty, revenue, origin) values ('2026-06-11', 901, 9002, 1, 40.00, 'sftp')",
    );
    await oldDb.query("update public.item_daily_sales set total_amount = 210 where sale_date = '2026-06-10'");
    const again = await run("apply", ["sales"]);
    expect(line(again, "sales", "עודכנו בריצה הזו")).toBe("1");
    expect(line(again, "sales", "נמחקו בריצה הזו (כבר לא בתוכנית)")).toBe("1");
    expect(skips(again, "sales").day_owned_by_pipeline).toBe(2);
    expect(await all(newDb, "select origin, revenue::float8 as revenue from core.sales_daily where sale_date in ('2026-06-10', '2026-06-11') order by sale_date")).toEqual([
      { origin: "legacy", revenue: 210 },
      { origin: "sftp", revenue: 40 },
    ]);
  });

  it("חיבור המסד הישן חוסם כתיבה באמת, גם אחרי שהטרנזקציה נסגרה", async () => {
    const client = await connect(OLD_DB);
    try {
      const reader = await createLegacyReader(client);
      const write = "insert into public.warehouses_config (id, name) values (99, 'x')";
      await expect(client.query(write)).rejects.toThrow(/read-only transaction/);
      await reader.close();
      await expect(client.query(write)).rejects.toThrow(/read-only transaction/);
      await expect(client.query("create table public.should_not_exist (a integer)")).rejects.toThrow(/read-only transaction/);
    } finally {
      await client.end();
    }
    expect((await one(oldDb, "select count(*)::integer as n from public.warehouses_config")).n).toBe(3);
    expect((await one(oldDb, "select to_regclass('public.should_not_exist') as t")).t).toBeNull();
  });

  it("מסרב לרוץ כשהמסדים הפוכים או כשהחדש אינו Compass", async () => {
    const asLegacy = await connect(NEW_DB);
    const asTarget = await connect(OLD_DB);
    try {
      await expect(runMigration({ legacyClient: asLegacy, targetClient: asTarget, mode: "dry-run", stages: ALL })).rejects.toThrow(/לא המסד הישן/);
    } finally {
      await asLegacy.end();
      await asTarget.end();
    }
    const bothOld = [await connect(OLD_DB), await connect(OLD_DB)];
    try {
      await expect(runMigration({ legacyClient: bothOld[0], targetClient: bothOld[1], mode: "dry-run", stages: ALL })).rejects.toThrow(/ההגירות של Compass לא הורצו/);
    } finally {
      await Promise.all(bothOld.map((c) => c.end()));
    }
  });

  it("מסרב להעביר מוצרים ומכירות לפני ש-Prt.txt נטען", async () => {
    const empty = `legacy_mig_empty_${suffix}`;
    await admin.query(`create database ${empty} template ${TEMPLATE}`);
    const legacyClient = await connect(OLD_DB);
    const targetClient = await connect(empty);
    try {
      await expect(runMigration({ legacyClient, targetClient, mode: "apply", stages: ["sales"] })).rejects.toThrow(/Prt\.txt/);
      expect((await one(targetClient, "select count(*)::integer as n from core.sales_daily")).n).toBe(0);
    } finally {
      await legacyClient.end();
      await targetClient.end();
      await admin.query(`drop database if exists ${empty} with (force)`);
    }
  });

  it("הפקודה עצמה: dry-run כותב דוח לקובץ ולא מדפיס את מחרוזות החיבור", () => {
    const reportPath = join(mkdtempSync(join(tmpdir(), "legacy-mig-")), "report.md");
    const script = fileURLToPath(new URL("./run.mjs", import.meta.url));
    const env = { ...process.env, LEGACY_DATABASE_URL: urlOf(OLD_DB), COMPASS_DATABASE_URL: urlOf(NEW_DB) };
    const out = execFileSync(process.execPath, [script, "--stage", "reported", "--report", reportPath], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
    const file = readFileSync(reportPath, "utf8");
    expect(file).toBe(`${out.trimEnd()}\n`.replace(/\n+$/, "\n"));
    expect(file).toContain("dry-run");
    expect(file).not.toContain("postgresql://");
  });
});
