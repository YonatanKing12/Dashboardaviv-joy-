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
import { LEGACY_SCHEMA, TARGET_SEED } from "./pg-fixture.mjs";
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
    expect(line(dryReport, "sales", "שורות יעד שייכתבו")).toBe("10");
    expect(line(dryReport, "reported", "שורות שייכתבו")).toBe("3");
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
      // מקור אחד ליום (7.1 סעיף 5): מכל יום במרץ עברה רק האצווה של המקור העדיף.
      { d: "2026-03-02", store: 1, product: "A100", qty: 1, revenue: 100, cost: null, cost_kind: null, ingest_run_id: null }, // SFTP ולא komax
      { d: "2026-03-03", store: 1, product: "A100", qty: 2, revenue: 220, cost: null, cost_kind: null, ingest_run_id: null }, // 29sep ולא 6jun / 10627
      { d: "2026-03-04", store: 3, product: "B200", qty: 1, revenue: 21, cost: null, cost_kind: null, ingest_run_id: null }, // 6jun ולא 10627
      // 2026-03-05: האצווה העדיפה כולה במחסן לא מזוהה. היום נשאר ריק ולא התמלא מהאצווה שנדחתה.
      { d: "2026-03-06", store: 1, product: "B200", qty: 1, revenue: 20, cost: null, cost_kind: null, ingest_run_id: null }, // רשום ולא לא-רשום
      { d: "2026-03-07", store: 1, product: "B200", qty: 1, revenue: 12, cost: null, cost_kind: null, ingest_run_id: null }, // Zbatch ולא abatch
      { d: "2026-06-10", store: 1, product: "A100", qty: 2, revenue: 200, cost: null, cost_kind: null, ingest_run_id: null },
      { d: "2026-06-11", store: 3, product: "ZZZ9", qty: 1, revenue: 50.5, cost: null, cost_kind: null, ingest_run_id: null },
      { d: "2026-07-01", store: 9, product: "A100", qty: 1, revenue: 110, cost: null, cost_kind: null, ingest_run_id: null },
      // שורת ה-SFTP (מחסן פנימי 3 = קוד 1) נשארה; שורת ה-komax של אותו יום לא חוברה אליה.
      { d: "2026-09-20", store: 1, product: "A100", qty: 1, revenue: 100, cost: null, cost_kind: null, ingest_run_id: null },
      { d: "2026-09-21", store: 3, product: "5555", qty: -1, revenue: -30, cost: null, cost_kind: null, ingest_run_id: null },
    ]);
    expect(skips(applyReport, "sales")).toEqual({
      unknown_store_code: 2,
      unknown_store_internal: 1,
      ambiguous_item_code: 1,
      date_out_of_range: 2,
      day_owned_by_pipeline: 1,
      no_store: 1,
      superseded_by_better_source: 9,
    });
    expect(line(applyReport, "sales", "שורות במסד הישן")).toBe("27");
    expect(line(applyReport, "sales", "שורות מקור שעברו")).toBe("10");
    expect(line(applyReport, "sales", "נוספו בריצה הזו")).toBe("10");
    expect(line(applyReport, "sales", "חודשים עם הפרש לא מוסבר")).toBe("0");
  });

  it("מקור אחד ליום: הדוח סופר ימים עם כמה מקורות, ולכל מקור בכמה ימים עבר ובכמה נדחה", async () => {
    const expected = {
      days_multi_source: 7,
      source_days: [
        { source: "(ריק: SFTP)", days_won: 4, days_lost: 0 },
        { source: "komax-29sep2026", days_won: 8, days_lost: 2 },
        { source: "komax-6jun2026", days_won: 1, days_lost: 2 },
        { source: "komax-10627-2026-09-17", days_won: 2, days_lost: 2 },
        { source: "Zbatch", days_won: 1, days_lost: 0 },
        { source: "abatch", days_won: 0, days_lost: 1 },
        { source: "komax-2jun2026", days_won: 0, days_lost: 1 },
      ],
      monthly_vs_reported: [
        { month: "2026-03", new_revenue: 373, reported_revenue: 220, diff: 153, diff_pct: 69.55 },
        { month: "2026-06", new_revenue: 250.5, reported_revenue: 1000, diff: -749.5, diff_pct: -74.95 },
        { month: "2026-07", new_revenue: 110, reported_revenue: null, diff: null, diff_pct: null },
        { month: "2026-09", new_revenue: 70, reported_revenue: 500, diff: -430, diff_pct: -86 },
        { month: "2026-10", new_revenue: 0, reported_revenue: 700, diff: -700, diff_pct: -100 },
      ],
    };
    expect(dryReport.stages.find((s) => s.name === "sales").data).toEqual(expected);
    expect(applyReport.stages.find((s) => s.name === "sales").data).toEqual(expected);
    expect(line(applyReport, "sales", "ימים עם יותר ממקור אחד (עבר מקור אחד לכל יום)")).toBe("7");
    // מוצר שרק האצווה שנדחתה צריכה לא נוצר.
    expect((await one(newDb, "select count(*)::integer as n from core.products where item_code = 'LOSER1'")).n).toBe(0);
    expect((await one(newDb, "select count(*)::integer as n from core.sales_daily where sale_date = '2026-03-05'")).n).toBe(0);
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
      { d: "2026-03-03", revenue: 220, profit: 60, origin: "legacy", source_ref: "excel-upload" },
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
    expect(applyReport.refresh.since).toBe("2026-03-02");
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
    expect(text).toContain("מקור אחד ליום (7.1 סעיף 5)");
    expect(text).toContain("69.55%");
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
    expect(line(again, "sales", "שורות 'legacy' במסד החדש עכשיו")).toBe("10");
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
