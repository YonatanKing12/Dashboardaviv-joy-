/**
 * בדיקת השקילות של תרגום ה-SQL (sql/01 עד 04) מול הכלי ב-Node.
 *
 * החלק הראשון (בדיקות על הטקסט של הקבצים) רץ תמיד. החלק השני רץ רק מול Postgres מקומי, כמו
 * migrate.pg.test.mjs, ומדלג על עצמו אם LEGACY_MIGRATION_TEST_PGPORT לא מוגדר:
 *   LEGACY_MIGRATION_TEST_PGPORT=54329 npx vitest run scripts/migrate-legacy
 *
 * לכל תרחיש נבנים שלושה מסדים זמניים עם נתונים מומצאים (pg-fixture.mjs):
 *   "ישן"   סכמת public בצורת המסד הישן.
 *   "A"     Compass חדש. הכלי ב-Node רץ מולו (dry-run ואז --apply), והתוצאה היא נקודת ההשוואה.
 *   "B"     Compass חדש עם אותו מצב התחלתי, ובו אותן טבלאות ישנות בסכמה legacy_archive.
 *           קובצי ה-SQL רצים מולו, והטבלאות חייבות לצאת זהות ל-A.
 * שני תרחישים: הנתונים של migrate.pg.test.mjs כמו שהם (הטיפוסים של המסד הישן), והנתונים
 * המורחבים שמפעילים כל סיבת דילוג וכל כלל הכרעה ב-mapping.mjs.
 */
import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SKIP_REASONS, SOURCE_PRIORITY } from "../mapping.mjs";
import { runMigration } from "../migrate.mjs";
import { LEGACY_EXTENSION, LEGACY_SCHEMA, TARGET_EXTENSION, TARGET_SEED } from "../pg-fixture.mjs";

const FILES = ["01_dry_run.sql", "02_apply.sql", "03_refresh_mart.sql", "04_verify.sql"];
const SQL = Object.fromEntries(FILES.map((name) => [name, readFileSync(new URL(`./${name}`, import.meta.url), "utf8")]));
const RUN_MARK = "-- ═════════════════════════ RUN ═════════════════════════";

/** הטקסט בלי הערות ובלי תוכן של מחרוזות, לבדיקות על מילים. */
const codeOf = (sql) => sql.replace(/--[^\n]*/g, "").replace(/'(?:[^']|'')*'/g, "''");

describe("קובצי ה-SQL של ההעברה: מבנה", () => {
  it("הפונקציות וטבלאות העבודה זהות תו לתו ב-dry-run וב-apply", () => {
    const [dry, apply] = ["01_dry_run.sql", "02_apply.sql"].map((name) => {
      const text = SQL[name];
      return text.slice(text.indexOf("-- ═════════════════════════ טבלאות עבודה"), text.indexOf(RUN_MARK));
    });
    expect(dry.length).toBeGreaterThan(20_000);
    expect(dry).toBe(apply);
  });

  it("dry-run רץ בטרנזקציה READ ONLY ולא מבקש כתיבה; apply כותב בטרנזקציה אחת עם מגבלת זמן מקומית", () => {
    const dry = codeOf(SQL["01_dry_run.sql"].slice(SQL["01_dry_run.sql"].indexOf(RUN_MARK)));
    const apply = codeOf(SQL["02_apply.sql"].slice(SQL["02_apply.sql"].indexOf(RUN_MARK)));
    expect(dry).toMatch(/begin transaction read only;\s*set local statement_timeout = '';\s*select [^;]*lm_migrate_round1\(false\)[^;]*;\s*commit;/);
    expect(dry).not.toContain("lm_migrate_round1(true)");
    expect(apply).toMatch(/begin;\s*set local statement_timeout = '';\s*select [^;]*lm_migrate_round1\(true\)[^;]*;\s*commit;/);
    expect(SQL["02_apply.sql"]).toContain("set local statement_timeout = '15min'");
    for (const text of [dry, apply]) expect(text.trim()).toMatch(/select current_setting\(''\)::jsonb as report;$/);
  });

  it("כל קובץ הוא SQL רגיל: בלי פקודות psql, בלי סכמות אחרות, בלי אובייקטים קבועים", () => {
    for (const name of FILES) {
      const code = codeOf(SQL[name]);
      expect(SQL[name], name).not.toMatch(/^\s*\\/m);
      expect(code, name).not.toMatch(/\b(public|auth|storage|extensions|vault|graphql|graphql_public|realtime|net|cron|supabase_functions)\./);
      for (const [, schema] of code.matchAll(/\bcreate\s+(?:or\s+replace\s+)?function\s+(\w+)\./g)) expect(schema, name).toBe("pg_temp");
      for (const [statement] of code.matchAll(/\bcreate\s+(?!temp\b|or\b|index\b)\w+/g)) throw new Error(`${name}: ${statement}`);
      for (const [, target] of code.matchAll(/\bcreate\s+index\s+\w+\s+on\s+([\w.]+)/g)) expect(target, name).toMatch(/^pg_temp\./);
      expect(code.trim(), name).toMatch(/select [^;]* as (report|result);$/);
    }
  });

  it("כותבים רק לטבלאות של השלבים; 03 ו-04 לא כותבים לטבלאות בעצמם", () => {
    const written = (code) =>
      [...code.matchAll(/\b(?:insert\s+into|update|delete\s+from)\s+((?:core|app|mart|raw|ingest|legacy_archive)\.\w+)/g)].map((m) => m[1]);
    const stageTables = ["core.employees", "core.products", "core.sales_daily", "core.sales_day_reported", "core.stores"];
    expect([...new Set(written(codeOf(SQL["02_apply.sql"])))].sort()).toEqual(stageTables);
    expect(written(codeOf(SQL["03_refresh_mart.sql"]))).toEqual([]);
    expect(written(codeOf(SQL["04_verify.sql"]))).toEqual([]);
    expect(codeOf(SQL["03_refresh_mart.sql"])).toContain("mart.refresh_all(");
    expect(codeOf(SQL["04_verify.sql"])).toContain("app.assert_locked_down()");
  });

  it("אין DELETE או UPDATE בלי WHERE (במסד האמיתי safeupdate דוחה אותם)", () => {
    for (const name of FILES) {
      for (const statement of codeOf(SQL[name]).split(";")) {
        if (/\b(delete\s+from|update)\s/.test(statement)) expect(statement, name).toMatch(/\bwhere\b/);
      }
    }
  });

  it("סדר העדיפות בין המקורות (מקור אחד ליום) זהה ל-SOURCE_PRIORITY של mapping.mjs", () => {
    const list = `array[${SOURCE_PRIORITY.map((source) => `'${source}'`).join(", ")}]`;
    for (const name of ["01_dry_run.sql", "02_apply.sql"]) {
      expect(SQL[name], name).toContain(`select coalesce(array_position(${list}, src), ${SOURCE_PRIORITY.length + 1})`);
      expect(SQL[name], name).toContain("when x.src <> x.win then 'superseded_by_better_source'");
    }
  });

  it("כל סיבת דילוג של mapping.mjs קיימת גם ב-SQL", () => {
    for (const reason of Object.keys(SKIP_REASONS)) expect(SQL["02_apply.sql"], reason).toContain(`'${reason}'`);
  });
});

// ───────────────────────── מול Postgres ─────────────────────────

const PORT = process.env.LEGACY_MIGRATION_TEST_PGPORT;
const HOST = process.env.LEGACY_MIGRATION_TEST_PGHOST ?? "/tmp";
const TEMPLATE = process.env.LEGACY_MIGRATION_TEST_PGTEMPLATE ?? "compass";
const ALL = ["stores", "employees", "products", "sales", "reported"];

const connect = async (database) => {
  const client = new pg.Client({ connectionString: `postgresql://postgres@localhost/${database}?host=${encodeURIComponent(HOST)}&port=${PORT}` });
  await client.connect();
  return client;
};
const all = async (client, sql) => (await client.query(sql)).rows;

/** מריץ קובץ שלם בקריאה אחת, כמו מסוף ה-SQL, ומחזיר את השורות של הפקודה האחרונה. */
const runFile = async (client, name) => {
  const results = await client.query(SQL[name]);
  const list = Array.isArray(results) ? results : [results];
  return list[list.length - 1].rows;
};

/** כל מה שבטבלאות היעד, כולל מזהים וחותמות זמן, ומצב המונים של המזהים. */
const fullSnapshot = (client) =>
  all(
    client,
    `select 'sales' as t, to_jsonb(s) as row from core.sales_daily s
     union all select 'reported', to_jsonb(r) from core.sales_day_reported r
     union all select 'stores', to_jsonb(st) from core.stores st
     union all select 'products', to_jsonb(p) from core.products p
     union all select 'employees', to_jsonb(e) from core.employees e
     union all select 'sequence', jsonb_build_object('name', c.relname, 'state', (select to_jsonb(x) from pg_sequences x
                                                                                where x.schemaname = 'core' and x.sequencename = c.relname))
               from pg_class c join pg_namespace n on n.oid = c.relnamespace
               where n.nspname = 'core' and c.relkind = 'S' and c.relname in ('stores_id_seq', 'products_id_seq', 'employees_id_seq')
     union all select 'mart', jsonb_build_object('rows', (select count(*) from mart.sales_daily_store) + (select count(*) from mart.sales_daily_network))
     order by 1, 2`,
  );

/**
 * טבלאות היעד לפי מפתחות טבעיים: בלי מזהים שנוצרו ובלי חותמות זמן. במקום מזהה מחסן: קוד
 * קומקס; במקום מזהה מוצר: המזהה הפנימי והקוד המוצג. "seeded" אומר שהשורה לא נגעו בה מאז הזריעה.
 */
const SEEDED = "timestamptz '2026-01-01 00:00:00+00'";
const naturalSnapshot = (client) =>
  all(
    client,
    `select 'sales' as t, jsonb_build_object('date', s.sale_date, 'store', st.comax_code, 'item_id', p.comax_item_id, 'item_code', p.item_code,
              'qty', s.qty::text, 'revenue', s.revenue::text, 'cost', s.cost::text, 'cost_kind', s.cost_kind, 'origin', s.origin,
              'ingest_run_id', s.ingest_run_id, 'seeded', s.updated_at = ${SEEDED}) as row
       from core.sales_daily s join core.stores st on st.id = s.store_id join core.products p on p.id = s.product_id
     union all select 'reported', jsonb_build_object('date', r.sale_date, 'revenue', r.revenue::text, 'profit', r.profit::text, 'qty', r.qty::text,
              'origin', r.origin, 'source_ref', r.source_ref, 'seeded', r.updated_at = ${SEEDED}) from core.sales_day_reported r
     union all select 'stores', to_jsonb(st) - 'id' - 'created_at' - 'updated_at' from core.stores st
     union all select 'products', to_jsonb(p) - 'id' - 'first_seen_at' - 'updated_at' from core.products p
     union all select 'employees', (to_jsonb(e) - 'id' - 'created_at' - 'updated_at' - 'store_id')
              || jsonb_build_object('store', (select st.comax_code from core.stores st where st.id = e.store_id)) from core.employees e
     order by 1, 2`,
  );

const martSnapshot = (client) =>
  all(
    client,
    `select 'daily_store' as t, (to_jsonb(d) - 'store_id') || jsonb_build_object('store', st.comax_code) as row
       from mart.sales_daily_store d join core.stores st on st.id = d.store_id
     union all select 'daily_network', to_jsonb(n) from mart.sales_daily_network n
     union all select 'monthly_store', (to_jsonb(m) - 'store_id') || jsonb_build_object('store', st.comax_code)
       from mart.sales_monthly_store m join core.stores st on st.id = m.store_id
     union all select 'monthly_network', to_jsonb(n) from mart.sales_monthly_network n
     order by 1, 2`,
  );

// ── קריאת הדוח של הכלי ב-Node (מחרוזות מעוצבות) כמספרים ──
const num = (text) => {
  const n = Number(String(text).replaceAll(",", ""));
  return Number.isFinite(n) ? n + 0 : null; // "NaN" ו-"∞" בדוח של Node הם null בדוח של ה-SQL
};
const stageOf = (report, name) => report.stages.find((s) => s.name === name);
const lineOf = (report, stage, label) => {
  const found = stageOf(report, stage).lines.find(([l]) => l.trim() === label);
  if (!found) throw new Error(`אין שורה "${label}" בשלב ${stage}`);
  return num(found[1]);
};
const skipsOf = (report, stage) => Object.fromEntries(stageOf(report, stage).skipped.map((s) => [s.reason, s.rows]));
const FLAGS = { "": "", "≠ דילוגים": "skips", "⚠ לא מוסבר": "unexplained" };

/** הדוח של Node (dry-run או apply) באותו מבנה של הדוח שה-SQL מחזיר, למספרים שאפשר להשוות. */
function nodeNumbers(report) {
  const apply = report.mode === "apply";
  const sales = stageOf(report, "sales");
  const [monthlyTable, storeTable, sourceTable] = sales.tables;
  const overlap = (sales.notes ?? []).map((note) => /^ב-([\d,]+) ימים יש גם שורות SFTP/.exec(note)).find(Boolean);
  const byStore = new Map();
  for (const [store, , lQty, nQty, , lRev, nRev] of storeTable.rows) {
    const entry = byStore.get(store) ?? { store, months: 0, lQty: 0, nQty: 0, lRev: 0, nRev: 0 };
    entry.months += 1;
    entry.lQty += num(lQty) ?? Number.NaN;
    entry.nQty += num(nQty);
    entry.lRev += num(lRev) ?? Number.NaN;
    entry.nRev += num(nRev);
    byStore.set(store, entry);
  }
  return {
    stores: {
      legacy_rows: lineOf(report, "stores", "שורות במסד הישן"),
      to_write: lineOf(report, "stores", apply ? "מחסנים שנוצרו" : "מחסנים שייווצרו"),
      already_there: lineOf(report, "stores", "כבר רשומים במסד החדש (לא שונו)"),
      skipped: lineOf(report, "stores", "דולגו"),
      skipped_by_reason: skipsOf(report, "stores"),
    },
    employees: {
      legacy_rows: lineOf(report, "employees", "שורות במסד הישן"),
      to_write: lineOf(report, "employees", apply ? "עובדים שנוצרו" : "עובדים שייווצרו"),
      already_there: lineOf(report, "employees", "כבר רשומים במסד החדש לפי מספר סוכן (לא שונו)"),
      skipped: lineOf(report, "employees", "דולגו"),
      skipped_by_reason: skipsOf(report, "employees"),
    },
    products: {
      legacy_rows: lineOf(report, "products", "שורות ב-products הישנה"),
      classification: {
        matched_by_code: lineOf(report, "products", "מתוכן: כבר במסד החדש לפי קוד מוצג"),
        matched_by_internal_id: lineOf(report, "products", "מתוכן: כבר במסד החדש לפי מזהה פנימי"),
        created_from_sales: lineOf(report, "products", "מתוכן: נוצרו כי יש להן שורות מכירה"),
      },
      skipped: lineOf(report, "products", "מתוכן: לא עברו"),
      skipped_by_reason: skipsOf(report, "products"),
      to_write: lineOf(report, "products", apply ? "מוצרים שנוצרו" : "מוצרים שייווצרו"),
      by_item_code: lineOf(report, "products", "לפי קוד מוצג בלבד (שורות komax)"),
      by_internal_id: lineOf(report, "products", "לפי מזהה פנימי (שורות SFTP)"),
    },
    sales: {
      legacy_rows: lineOf(report, "sales", "שורות במסד הישן"),
      source_rows_migrated: lineOf(report, "sales", "שורות מקור שעברו"),
      source_rows_skipped: lineOf(report, "sales", "שורות מקור שדולגו"),
      merged_rows: lineOf(report, "sales", "שורות מקור שסוכמו לתוך שורת יעד קיימת"),
      to_write: lineOf(report, "sales", apply ? "שורות 'legacy' במסד החדש עכשיו" : "שורות יעד שייכתבו"),
      changes: apply
        ? {
            inserted: lineOf(report, "sales", "נוספו בריצה הזו"),
            updated: lineOf(report, "sales", "עודכנו בריצה הזו"),
            deleted: lineOf(report, "sales", "נמחקו בריצה הזו (כבר לא בתוכנית)"),
          }
        : { inserted: null, updated: null, deleted: null },
      skipped_by_reason: skipsOf(report, "sales"),
      skipped_amounts_by_reason: Object.fromEntries(sales.skipped.map((s) => [s.reason, { qty: s.qty + 0, revenue: s.revenue + 0 }])),
      overlap_days: overlap ? num(overlap[1]) : 0,
      // מקור אחד ליום (7.1 סעיף 5): Node מחזיק את שלושת אלה באותו מבנה של הדוח של ה-SQL.
      days_multi_source: sales.data.days_multi_source,
      source_days: sales.data.source_days,
      monthly_vs_reported: sales.data.monthly_vs_reported,
      months_flagged: lineOf(report, "sales", "חודשים עם הפרש בין הישן לחדש"),
      months_unexplained: lineOf(report, "sales", "חודשים עם הפרש לא מוסבר"),
      store_months_with_diff: lineOf(report, "sales", "שורות מחסן × חודש עם הפרש (12 חודשים)"),
      monthly: monthlyTable.rows
        .filter((r) => r[0] !== "סך הכול")
        .map((r) => ({
          month: r[0],
          legacy_rows: num(r[1]),
          legacy_qty: num(r[2]),
          new_qty: num(r[3]),
          diff_qty: num(r[4]),
          legacy_revenue: num(r[5]),
          new_revenue: num(r[6]),
          diff_revenue: num(r[7]),
          skipped_revenue: num(r[8]),
          unexplained_revenue: num(r[9]),
          flag: FLAGS[r[10]],
        })),
      by_source: Object.fromEntries(sourceTable.rows.map(([source, rows, migrated, skipped]) => [source, { rows: num(rows), migrated: num(migrated), skipped: num(skipped) }])),
      by_store: [...byStore.values()].sort((a, b) => (a.store < b.store ? -1 : a.store > b.store ? 1 : 0)),
    },
    reported: {
      legacy_rows: lineOf(report, "reported", "שורות במסד הישן"),
      to_write: lineOf(report, "reported", apply ? "שורות 'legacy' במסד החדש עכשיו" : "שורות שייכתבו"),
      changes: apply
        ? {
            inserted: lineOf(report, "reported", "נוספו בריצה הזו"),
            updated: lineOf(report, "reported", "עודכנו בריצה הזו"),
            deleted: lineOf(report, "reported", "נמחקו בריצה הזו"),
          }
        : { inserted: null, updated: null, deleted: null },
      with_profit: lineOf(report, "reported", "מתוכן עם רווח (דוח קומקס)"),
      without_profit: lineOf(report, "reported", "מתוכן בלי רווח (מקור SFTP)"),
      skipped: lineOf(report, "reported", "דולגו"),
      skipped_by_reason: skipsOf(report, "reported"),
      legacy_revenue: lineOf(report, "reported", "מחזור בישן (כל השורות)"),
      new_revenue: lineOf(report, "reported", "מחזור בחדש"),
    },
  };
}

/** משווה את הדוח של ה-SQL למספרים של Node. */
function expectSameNumbers(sqlReport, node) {
  const s = sqlReport.stages;
  expect(s.stores).toEqual(node.stores);
  expect(s.employees).toEqual(node.employees);
  expect(s.products).toEqual(node.products);

  const { monthly, by_source: bySource, by_store_last_12_months: byStore, ...salesRest } = s.sales;
  const { monthly: nodeMonthly, by_source: nodeBySource, by_store: nodeByStore, ...nodeSalesRest } = node.sales;
  expect(salesRest).toEqual(nodeSalesRest);
  expect(
    monthly.map((m) => ({
      month: m.month,
      legacy_rows: m.legacy.rows,
      legacy_qty: m.legacy.qty,
      new_qty: m.new.qty,
      diff_qty: m.diff.qty,
      legacy_revenue: m.legacy.revenue,
      new_revenue: m.new.revenue,
      diff_revenue: m.diff.revenue,
      skipped_revenue: m.skipped.revenue,
      unexplained_revenue: m.unexplained_revenue,
      flag: m.flag,
    })),
  ).toEqual(nodeMonthly);
  expect(Object.fromEntries(bySource.map((b) => [b.source, { rows: b.rows, migrated: b.migrated, skipped: b.skipped }]))).toEqual(nodeBySource);

  // לפי מחסן: Node מציג שורה לכל מחסן וחודש, מעוגלת; ה-SQL מסכם למחסן. הסטייה המותרת: עיגול לכל חודש.
  const sorted = [...byStore].sort((a, b) => (a.store < b.store ? -1 : a.store > b.store ? 1 : 0));
  expect(sorted.map((b) => b.store)).toEqual(nodeByStore.map((b) => b.store));
  sorted.forEach((b, i) => {
    const n = nodeByStore[i];
    const close = (actual, expected, unit) => {
      if (Number.isNaN(expected)) expect(actual, b.store).toBeNull();
      else expect(Math.abs(actual - expected), b.store).toBeLessThanOrEqual((unit / 2) * n.months + 1e-9);
    };
    close(b.legacy.qty, n.lQty, 0.001);
    close(b.new.qty, n.nQty, 0.001);
    close(b.legacy.revenue, n.lRev, 0.01);
    close(b.new.revenue, n.nRev, 0.01);
  });

  expect(s.reported).toEqual(node.reported);
}

const SCENARIOS = [
  { name: "הנתונים הבסיסיים (הטיפוסים של המסד הישן)", legacy: LEGACY_SCHEMA, target: TARGET_SEED },
  { name: "הנתונים המורחבים (כל סיבת דילוג וכל כלל הכרעה)", legacy: LEGACY_SCHEMA + LEGACY_EXTENSION, target: TARGET_SEED + TARGET_EXTENSION, extended: true },
];

describe.skipIf(!PORT).each(SCENARIOS)("תרגום ה-SQL מול הכלי ב-Node: $name", ({ legacy, target, extended }) => {
  const suffix = `${process.pid}_${Date.now()}_${extended ? "x" : "b"}`;
  const OLD_DB = `legacy_sql_old_${suffix}`;
  const A_DB = `legacy_sql_a_${suffix}`;
  const B_DB = `legacy_sql_b_${suffix}`;
  let admin;
  let a;
  let b;
  let node; // { dry, apply, natural, mart }
  let pristine;
  let sqlDry;
  let sqlApply;

  const runNode = async (mode) => {
    const legacyClient = await connect(OLD_DB);
    const targetClient = await connect(A_DB);
    try {
      return await runMigration({ legacyClient, targetClient, mode, stages: ALL });
    } finally {
      await legacyClient.end();
      await targetClient.end();
    }
  };

  beforeAll(async () => {
    admin = await connect("postgres");
    await admin.query(`create database ${OLD_DB}`);
    await admin.query(`create database ${A_DB} template ${TEMPLATE}`);
    await admin.query(`create database ${B_DB} template ${TEMPLATE}`);
    const old = await connect(OLD_DB);
    await old.query(legacy);
    await old.end();
    a = await connect(A_DB);
    b = await connect(B_DB);
    await a.query(target);
    await b.query(target);
    // העתק של הטבלאות הישנות, באותו סדר שורות, לסכמה legacy_archive של B.
    await b.query(`create schema legacy_archive; ${legacy.replaceAll("public.", "legacy_archive.")}`);

    const dry = await runNode("dry-run");
    const apply = await runNode("apply");
    node = { dry, apply, natural: await naturalSnapshot(a), mart: await martSnapshot(a) };
    pristine = await fullSnapshot(b);
  }, 180_000);

  afterAll(async () => {
    await a?.end();
    await b?.end();
    if (admin && process.env.LEGACY_MIGRATION_TEST_KEEP === "1") await admin.end();
    else if (admin) {
      for (const database of [OLD_DB, A_DB, B_DB]) await admin.query(`drop database if exists ${database} with (force)`);
      await admin.end();
    }
  });

  // product_missing קיימת רק בהרצת שלב בודד. superseded_by_sftp_row נשארה בקוד כרשת ביטחון, אבל מאז
  // הכלל של מקור אחד ליום (7.1 סעיף 5) אין יום עם שורות משני מרחבים, ולכן אין נתונים שמגיעים אליה.
  it("הנתונים המומצאים מפעילים כל סיבת דילוג שאפשר להגיע אליה", () => {
    if (!extended) return;
    const unreachable = ["product_missing", "superseded_by_sftp_row"];
    const seen = new Set(ALL.flatMap((stage) => Object.keys(skipsOf(node.apply, stage))));
    expect([...seen].sort()).toEqual(Object.keys(SKIP_REASONS).filter((r) => !unreachable.includes(r)).sort());
    expect(node.apply.refresh.error).toBeUndefined();
  });

  it("01_dry_run: לא משנה דבר, והמספרים שווים ל-dry-run של Node", async () => {
    const rows = await runFile(b, "01_dry_run.sql");
    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0])).toEqual(["report"]);
    sqlDry = rows[0].report;
    expect(await fullSnapshot(b)).toEqual(pristine);
    expect(sqlDry.mode).toBe("dry-run");
    expect(sqlDry.refresh_since).toBeNull();
    expectSameNumbers(sqlDry, nodeNumbers(node.dry));
    expect(await all(b, "select 1 from pg_class where relname like 'lm\\_%' and relkind = 'r'")).toEqual([]);
  });

  it("01_dry_run: הדוח קומפקטי ואין בו שמות של עובדים או מוצרים", () => {
    const text = JSON.stringify(sqlDry);
    expect(text.length).toBeLessThan(12_000);
    for (const personal of ["עובד בדיקה", "שם שבעל המערכת קבע", "פריט", "שם אחרון", "היסטורי"]) expect(text).not.toContain(personal);
  });

  it("02_apply: הטבלאות זהות למה שהכלי ב-Node כתב, והדוח שווה לדוח של Node", async () => {
    const rows = await runFile(b, "02_apply.sql");
    expect(rows).toHaveLength(1);
    sqlApply = rows[0].report;
    expect(await naturalSnapshot(b)).toEqual(node.natural);
    expect(sqlApply.mode).toBe("apply");
    expectSameNumbers(sqlApply, nodeNumbers(node.apply));
    expect(sqlApply.refresh_since).toBe(node.apply.refresh.since);
  });

  it("מקור אחד ליום: מכל יום עברה אצווה אחת, יום שהאצווה העדיפה שלו נפסלה נשאר ריק, ומוצר של אצווה שנדחתה לא נוצר", async () => {
    const s = sqlApply.stages.sales;
    expect(s.skipped_by_reason.superseded_by_better_source).toBe(extended ? 11 : 9);
    expect(s.skipped_by_reason.superseded_by_sftp_row).toBeUndefined();
    expect(s.overlap_days).toBe(0);
    expect(s.days_multi_source).toBe(extended ? 8 : 7);
    expect(s.source_days.map((d) => d.source)).toEqual([
      "(ריק: SFTP)", "komax-29sep2026", "komax-6jun2026", "komax-10627-2026-09-17", "Zbatch", "abatch", "komax-2jun2026",
      ...(extended ? ["komax-other"] : []),
    ]);
    expect(s.source_days.find((d) => d.source === "komax-6jun2026")).toEqual({ source: "komax-6jun2026", days_won: 1, days_lost: 2 });
    expect(s.source_days.find((d) => d.source === "abatch")).toEqual({ source: "abatch", days_won: 0, days_lost: 1 });
    for (const m of s.monthly_vs_reported) {
      expect(m.new_revenue, m.month).toBe(s.monthly.find((x) => x.month === m.month)?.new.revenue ?? 0);
    }
    expect(s.monthly_vs_reported.find((m) => m.month === "2026-03")).toEqual({ month: "2026-03", new_revenue: 373, reported_revenue: 220, diff: 153, diff_pct: 69.55 });
    expect(s.monthly_vs_reported.find((m) => m.month === "2026-07")).toEqual({ month: "2026-07", new_revenue: 110, reported_revenue: null, diff: null, diff_pct: null });
    for (const db of [a, b]) {
      const march = await all(
        db,
        `select s.sale_date::text as d, st.comax_code as store, p.item_code as product, s.revenue::float8 as revenue
         from core.sales_daily s join core.stores st on st.id = s.store_id join core.products p on p.id = s.product_id
         where s.origin = 'legacy' and s.sale_date between '2026-03-01' and '2026-03-31' order by 1`,
      );
      expect(march).toEqual([
        { d: "2026-03-02", store: 1, product: "A100", revenue: 100 },
        { d: "2026-03-03", store: 1, product: "A100", revenue: 220 },
        { d: "2026-03-04", store: 3, product: "B200", revenue: 21 },
        { d: "2026-03-06", store: 1, product: "B200", revenue: 20 },
        { d: "2026-03-07", store: 1, product: "B200", revenue: 12 },
      ]);
      expect(await all(db, "select count(*)::integer as n from core.products where item_code = 'LOSER1'")).toEqual([{ n: 0 }]);
    }
  });

  it("02_apply: הדוח שאחרי הכתיבה שווה לדוח של ה-dry-run", () => {
    const strip = (report) => ({ ...report.stages, sales: { ...report.stages.sales, changes: null }, reported: { ...report.stages.reported, changes: null } });
    // מוצר שהיה מתנגש עם עצמו (מזהה פנימי עם אפס מוביל) נספר ב-dry-run ולא נכתב; כך גם ב-Node.
    const dry = strip(sqlDry);
    const applied = strip(sqlApply);
    expect(dry.products.to_write - applied.products.to_write).toBe(extended ? 1 : 0);
    dry.products.to_write = applied.products.to_write;
    expect(applied).toEqual(dry);
  });

  it("02_apply פעם שנייה לא משנה דבר", async () => {
    const before = await fullSnapshot(b);
    const again = (await runFile(b, "02_apply.sql"))[0].report;
    expect(await fullSnapshot(b)).toEqual(before);
    expect(again.stages.sales.changes).toEqual({ inserted: 0, updated: 0, deleted: 0 });
    expect(again.stages.reported.changes).toEqual({ inserted: 0, updated: 0, deleted: 0 });
    for (const stage of ["stores", "employees", "products"]) expect(again.stages[stage].to_write).toBe(0);
    expect(again.stages.sales.to_write).toBe(sqlApply.stages.sales.to_write);
    expect(again.stages.sales.skipped_by_reason).toEqual(sqlApply.stages.sales.skipped_by_reason);
  });

  it("03_refresh_mart: אותה פונקציה, ו-mart זהה למה שהכלי ב-Node השאיר", async () => {
    const rows = await runFile(b, "03_refresh_mart.sql");
    expect(rows).toHaveLength(1);
    const { since, steps } = rows[0].result;
    const earliest = (await all(b, `select least((select min(sale_date) from core.sales_daily where origin = 'legacy'),
                                               (select min(sale_date) from core.sales_day_reported where origin = 'legacy'))::text as d`))[0].d;
    expect(since).toBe(earliest);
    expect(steps.map((s) => s.step)).toEqual(node.apply.refresh.steps.map((s) => s.step));
    expect(steps.map((s) => s.rows)).toEqual(node.apply.refresh.steps.map((s) => s.rows));
    const mart = await martSnapshot(b);
    expect(mart.length).toBeGreaterThan(0);
    expect(mart).toEqual(node.mart);
  });

  it("04_verify: קורא בלבד, הסגירה תקינה, והספירות לפי origin נכונות", async () => {
    const before = await fullSnapshot(b);
    const rows = await runFile(b, "04_verify.sql");
    expect(rows).toHaveLength(1);
    const { report } = rows[0];
    expect(report.assert_locked_down).toEqual({ ok: true });
    expect(report.sales_daily_by_origin.legacy.rows).toBe(sqlApply.stages.sales.to_write);
    expect(report.sales_daily_by_origin.sftp.rows).toBe(1);
    expect(report.sales_day_reported_by_origin.legacy.rows).toBe(sqlApply.stages.reported.to_write);
    expect(report.sales_day_reported_by_origin.comax_report.rows).toBe(1);
    expect(report.reported.new.with_profit).toBe(sqlApply.stages.reported.with_profit);
    expect(report.mart.sales_daily_store_revenue).toBe(report.mart.core_sales_daily_revenue);
    expect(report.monthly.map((m) => [m.month, m.legacy.rows, m.new.rows, m.new.revenue])).toEqual(
      sqlApply.stages.sales.monthly.map((m) => [m.month, m.legacy.rows, m.new.rows, m.new.revenue]),
    );
    expect(await fullSnapshot(b)).toEqual(before);
  });

  it("02_apply אחרי שהצינור לקח יום לעצמו: שורות ה-'legacy' של היום יוצאות, ושורות הצינור לא משתנות", async () => {
    await b.query(
      `insert into core.sales_daily (sale_date, store_id, product_id, qty, revenue, origin)
       select '2026-06-11', 901, 9002, 1, 40.00, 'sftp'`,
    );
    const pipeline = await all(b, "select to_jsonb(s) as row from core.sales_daily s where s.origin <> 'legacy' order by 1");
    const again = (await runFile(b, "02_apply.sql"))[0].report;
    expect(again.stages.sales.changes.deleted).toBeGreaterThan(0);
    expect(again.stages.sales.changes.inserted).toBe(0);
    expect(await all(b, "select count(*)::integer as n from core.sales_daily where origin = 'legacy' and sale_date = '2026-06-11'")).toEqual([{ n: 0 }]);
    expect(await all(b, "select to_jsonb(s) as row from core.sales_daily s where s.origin <> 'legacy' order by 1")).toEqual(pipeline);
  });

  it("בלי אף מוצר מ-Prt שום דבר לא נכתב", async () => {
    const empty = `legacy_sql_empty_${suffix}`;
    await admin.query(`create database ${empty} template ${TEMPLATE}`);
    const client = await connect(empty);
    try {
      await client.query(`create schema legacy_archive; ${legacy.replaceAll("public.", "legacy_archive.")}`);
      await expect(client.query(SQL["02_apply.sql"])).rejects.toThrow(/Prt\.txt/);
      await client.query("rollback");
      expect(await all(client, "select (select count(*) from core.stores) + (select count(*) from core.employees) + (select count(*) from core.sales_daily) as n")).toEqual([{ n: "0" }]);
    } finally {
      await client.end();
      await admin.query(`drop database if exists ${empty} with (force)`);
    }
  });
});
