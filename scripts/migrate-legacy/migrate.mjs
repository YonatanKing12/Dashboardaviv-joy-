/**
 * העברת ההיסטוריה: הריצה עצמה. מקבל שני חיבורי pg פתוחים ומחזיר את נתוני הדוח.
 *
 * המסד הישן: רק דרך createLegacyReader (קריאה בלבד, שאילתות קבועות).
 * המסד החדש: כל שלב בטרנזקציה אחת. ב-dry-run הטרנזקציה היא READ ONLY, כך שגם באג לא
 * יכול לכתוב. ב-apply נכתבות רק הטבלאות של השלב:
 *   stores     core.stores           רק הוספה של מחסן שקוד הקומקס שלו לא רשום
 *   employees  core.employees        רק הוספה של עובד שמספר הסוכן שלו לא רשום
 *   products   core.products         רק הוספה של מוצר שחסר לשורת מכירה
 *   sales      core.sales_daily      רק שורות origin = 'legacy'
 *   reported   core.sales_day_reported  רק שורות origin = 'legacy'
 * שורה קיימת בטבלאות האב לא מתעדכנת אף פעם. ריצה חוזרת משווה ומשנה רק את מה שהשתנה.
 */
import { STAGES } from "./config.mjs";
import { LEGACY_SQL, createLegacyReader } from "./legacy-sql.mjs";
import {
  buildProductIndex,
  buildStoreIndex,
  monthlyVsReported,
  planEmployees,
  planProducts,
  planReported,
  planSales,
  planStores,
  summarizeTargetRows,
} from "./mapping.mjs";
import { fmtInt, fmtMoney, fmtPct, salesMonthlyTable, salesStoreTable } from "./report.mjs";

const BATCH = 5000;

function chunks(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

const column = (rows, name) => rows.map((r) => r[name]);

// ───────────────────────── בדיקות לפני הריצה ─────────────────────────

/** עוצר אם אחד המסדים אינו מה שהוא אמור להיות. */
export async function preflight(legacy, target) {
  const old = (await legacy.read("identity"))[0];
  if (old.has_core_sales_daily || old.has_lock_guard) {
    throw new Error("LEGACY_DATABASE_URL מצביע על מסד עם הסכמות של Compass החדש. זה לא המסד הישן; הכלי לא רץ.");
  }
  if (!old.has_item_daily_sales) {
    throw new Error("במסד שב-LEGACY_DATABASE_URL אין public.item_daily_sales. זה לא המסד הישן; הכלי לא רץ.");
  }
  const fresh = (await target.query(LEGACY_SQL.identity)).rows[0];
  if (!fresh.has_core_sales_daily || !fresh.has_lock_guard) {
    throw new Error(
      "במסד שב-COMPASS_DATABASE_URL אין core.sales_daily ו-app.assert_locked_down. ההגירות של Compass לא הורצו בו; הכלי לא רץ.",
    );
  }
  // בלי עקיפת RLS הקריאות היו חוזרות ריקות בלי שגיאה, והתוכנית הייתה שגויה.
  const access = (
    await target.query(`
      select coalesce((select r.rolsuper or r.rolbypassrls from pg_catalog.pg_roles r where r.rolname = current_user), false)
             or coalesce((select t.tableowner = current_user from pg_catalog.pg_tables t
                          where t.schemaname = 'core' and t.tablename = 'sales_daily'), false) as full_access`)
  ).rows[0];
  if (!access.full_access) {
    throw new Error("המשתמש שב-COMPASS_DATABASE_URL אינו בעל הטבלאות ואינו עוקף RLS. להתחבר כמשתמש postgres של הפרויקט.");
  }
}

// ───────────────────────── מצב המסד החדש ─────────────────────────

async function loadStores(target, virtual) {
  const { rows } = await target.query("select id, comax_code, comax_store_id, name from core.stores");
  return [...rows, ...virtual.stores];
}

async function loadProducts(target, virtual) {
  const { rows } = await target.query("select id, comax_item_id, item_code from core.products");
  return [...rows, ...virtual.products];
}

async function assertPrtLoaded(target) {
  const { rows } = await target.query(
    "select count(*)::integer as n from core.products where comax_item_id is not null",
  );
  if (rows[0].n === 0) {
    throw new Error(
      "במסד החדש אין אף מוצר מ-Prt.txt. המיפוי של מזהי המוצרים נשען על Prt (DATA_MODEL 7.1 סעיף 2): " +
        "להריץ קודם את הצינור של קומקס פעם אחת, ואז להריץ שוב.",
    );
  }
}

// ───────────────────────── השלבים ─────────────────────────

async function stageStores({ legacy, target, apply, virtual }) {
  const warehouses = await legacy.read("warehouses");
  const plan = planStores(warehouses, await loadStores(target, virtual));
  let written = plan.inserts.length;
  if (apply && plan.inserts.length > 0) {
    const res = await target.query(
      `insert into core.stores (comax_code, name)
       select * from unnest($1::integer[], $2::text[])
       on conflict (comax_code) do nothing`,
      [column(plan.inserts, "comax_code"), column(plan.inserts, "name")],
    );
    written = res.rowCount;
  } else if (!apply) {
    for (const s of plan.inserts) {
      virtual.stores.push({ id: -(virtual.stores.length + 1), comax_code: s.comax_code, comax_store_id: null, name: s.name });
    }
  }
  return {
    title: "מחסנים: warehouses_config → core.stores",
    lines: [
      ["שורות במסד הישן", fmtInt(warehouses.length)],
      [apply ? "מחסנים שנוצרו" : "מחסנים שייווצרו", fmtInt(written)],
      ["כבר רשומים במסד החדש (לא שונו)", fmtInt(plan.alreadyThere)],
      ["דולגו", fmtInt(plan.skipped.total())],
    ],
    skipped: plan.skipped.list(),
    notes: [
      "מחסן חדש נוצר לא מסווג ואינו נספר במלאי. הסיווג נשאר להחלטת בעל המערכת במסך ההגדרות; המספר הפנימי יושלם מ-Store.txt.",
    ],
  };
}

async function stageEmployees({ legacy, target, apply }) {
  const agents = await legacy.read("agents");
  const existing = (await target.query("select comax_agent_code from core.employees")).rows;
  const plan = planEmployees(agents, existing);
  let written = plan.inserts.length;
  if (apply && plan.inserts.length > 0) {
    const res = await target.query(
      `insert into core.employees (comax_agent_code, full_name, is_active, hired_on)
       select * from unnest($1::text[], $2::text[], $3::boolean[], $4::date[])
       on conflict (comax_agent_code) do nothing`,
      [
        column(plan.inserts, "comax_agent_code"),
        column(plan.inserts, "full_name"),
        column(plan.inserts, "is_active"),
        column(plan.inserts, "hired_on"),
      ],
    );
    written = res.rowCount;
  }
  return {
    title: "עובדים: agents → core.employees",
    lines: [
      ["שורות במסד הישן", fmtInt(agents.length)],
      [apply ? "עובדים שנוצרו" : "עובדים שייווצרו", fmtInt(written)],
      ["כבר רשומים במסד החדש לפי מספר סוכן (לא שונו)", fmtInt(plan.alreadyThere)],
      ["דולגו", fmtInt(plan.skipped.total())],
    ],
    skipped: plan.skipped.list(),
    notes: ["עוברת זהות בלבד. תפקיד, סניף ונתוני שכר לא עוברים בסבב הזה."],
  };
}

async function stageProducts({ legacy, target, apply, virtual }) {
  await assertPrtLoaded(target);
  const sales = await legacy.read("sales");
  const legacyProducts = await legacy.read("products");
  const storeIndex = buildStoreIndex(await loadStores(target, virtual));
  const productIndex = buildProductIndex(await loadProducts(target, virtual));
  const plan = planProducts(sales, legacyProducts, storeIndex, productIndex);
  let written = plan.inserts.length;
  if (apply) {
    written = 0;
    for (const batch of chunks(plan.inserts, BATCH)) {
      const res = await target.query(
        `insert into core.products (comax_item_id, item_code, name)
         select * from unnest($1::integer[], $2::text[], $3::text[])
         on conflict do nothing`,
        [column(batch, "comax_item_id"), column(batch, "item_code"), column(batch, "name")],
      );
      written += res.rowCount;
    }
  } else {
    for (const p of plan.inserts) {
      virtual.products.push({ id: -(virtual.products.length + 1), comax_item_id: p.comax_item_id, item_code: p.item_code });
    }
  }
  const byCode = plan.inserts.filter((p) => p.comax_item_id === null).length;
  return {
    title: "מוצרים: products → core.products",
    lines: [
      ["שורות ב-products הישנה", fmtInt(legacyProducts.length)],
      ["מתוכן: כבר במסד החדש לפי קוד מוצג", fmtInt(plan.classification.matchedByCode)],
      ["מתוכן: כבר במסד החדש לפי מזהה פנימי", fmtInt(plan.classification.matchedByInternalId)],
      ["מתוכן: נוצרו כי יש להן שורות מכירה", fmtInt(plan.classification.createdFromSales)],
      ["מתוכן: לא עברו", fmtInt(plan.skipped.total())],
      [apply ? "מוצרים שנוצרו" : "מוצרים שייווצרו", fmtInt(written)],
      ["  לפי קוד מוצג בלבד (שורות komax)", fmtInt(byCode)],
      ["  לפי מזהה פנימי (שורות SFTP)", fmtInt(plan.inserts.length - byCode)],
    ],
    skipped: plan.skipped.list(),
    notes: ["מוצר קיים לא מתעדכן. עוברת זהות בלבד (קוד ושם); עלות ושדות מחושבים לא עוברים."],
  };
}

async function nonLegacyFingerprint(target, table) {
  const { rows } = await target.query(
    `select count(*)::text || '|' || coalesce(sum(revenue), 0)::text || '|' || coalesce(max(updated_at)::text, '') as fp
     from ${table} where origin <> 'legacy'`,
  );
  return rows[0].fp;
}

async function stageSales({ legacy, target, apply, virtual }) {
  await assertPrtLoaded(target);
  const sales = await legacy.read("sales");
  const legacyMonthly = await legacy.read("salesMonthly");
  const dailySales = await legacy.read("dailySales");
  const stores = await loadStores(target, virtual);
  const storeIndex = buildStoreIndex(stores);
  const productIndex = buildProductIndex(await loadProducts(target, virtual));
  const pipelineDays = new Set(
    (await target.query("select distinct sale_date::text as d from core.sales_daily where origin <> 'legacy'")).rows.map((r) => r.d),
  );
  const plan = planSales(sales, { storeIndex, productIndex, pipelineDays });

  let summary = summarizeTargetRows(plan.rows);
  const change = { inserted: plan.rows.length, updated: 0, deleted: 0, total: plan.rows.length };
  if (apply) {
    const before = await nonLegacyFingerprint(target, "core.sales_daily");
    await target.query(
      `create temp table legacy_sales_plan (
         sale_date date not null, store_id integer not null, product_id integer not null,
         qty numeric(14,3) not null, revenue numeric(14,2) not null,
         primary key (sale_date, store_id, product_id)
       ) on commit drop`,
    );
    for (const batch of chunks(plan.rows, BATCH)) {
      await target.query(
        `insert into legacy_sales_plan
         select * from unnest($1::date[], $2::integer[], $3::integer[], $4::numeric[], $5::numeric[])`,
        [column(batch, "sale_date"), column(batch, "store_id"), column(batch, "product_id"), column(batch, "qty"), column(batch, "revenue")],
      );
    }
    change.deleted = (
      await target.query(
        `delete from core.sales_daily s
         where s.origin = 'legacy'
           and not exists (select 1 from legacy_sales_plan p
                           where p.sale_date = s.sale_date and p.store_id = s.store_id and p.product_id = s.product_id)`,
      )
    ).rowCount;
    change.updated = (
      await target.query(
        `update core.sales_daily s
         set qty = p.qty, revenue = p.revenue, cost = null, cost_kind = null, ingest_run_id = null, updated_at = now()
         from legacy_sales_plan p
         where p.sale_date = s.sale_date and p.store_id = s.store_id and p.product_id = s.product_id
           and s.origin = 'legacy'
           and (s.qty, s.revenue, s.cost) is distinct from (p.qty, p.revenue, null::numeric)`,
      )
    ).rowCount;
    change.inserted = (
      await target.query(
        `insert into core.sales_daily (sale_date, store_id, product_id, qty, revenue, origin)
         select p.sale_date, p.store_id, p.product_id, p.qty, p.revenue, 'legacy'
         from legacy_sales_plan p
         where not exists (select 1 from core.sales_daily s
                           where s.sale_date = p.sale_date and s.store_id = p.store_id and s.product_id = p.product_id)`,
      )
    ).rowCount;
    if ((await nonLegacyFingerprint(target, "core.sales_daily")) !== before) {
      throw new Error("שורות שאינן 'legacy' ב-core.sales_daily השתנו במהלך השלב. השלב בוטל ולא נכתב דבר.");
    }
    // הדוח נבנה ממה שנמצא עכשיו במסד, ולא מהתוכנית.
    const now = (
      await target.query(
        `select sale_date::text as sale_date, store_id, sum(qty)::float8 as qty, sum(revenue)::float8 as revenue, count(*)::integer as n
         from core.sales_daily where origin = 'legacy' group by 1, 2`,
      )
    ).rows;
    summary = summarizeTargetRows(now);
    change.total = now.reduce((sum, r) => sum + r.n, 0);
  }

  const monthly = salesMonthlyTable(legacyMonthly, summary.byMonth, plan.skippedByMonth);
  const perStore = salesStoreTable(plan.legacyByStoreMonth, summary.byStoreMonth, storeIndex.names);

  // 7.1 סעיפים 3 ו-5: אימות הסכום החודשי מול daily_sales של המסד הישן. לעיון בלבד.
  const versusReported = monthlyVsReported(summary.byMonth, dailySales);
  const crossRows = versusReported.map((m) => [
    m.month,
    fmtMoney(m.new_revenue),
    m.reported_revenue === null ? "אין" : fmtMoney(m.reported_revenue),
    m.diff === null ? "" : fmtMoney(m.diff),
    m.diff_pct === null ? "" : fmtPct(m.diff_pct),
  ]);

  const notes = [];
  if (plan.overlapDays > 0) {
    notes.push(
      `ב-${fmtInt(plan.overlapDays)} ימים יש גם שורות SFTP וגם שורות komax. כשאותו מוצר זוהה בשתיהן נשארה שורת ה-SFTP; ` +
        "מוצר שלא זוהה כאותו מוצר בשני המרחבים נספר פעמיים. לבדוק את החודשים האלה בטבלת האימות מול daily_sales.",
    );
  }
  if (plan.skipped.list().some((s) => s.reason === "unknown_store_internal")) {
    notes.push("יש שורות SFTP שהמחסן שלהן לא זוהה. אחרי שהצינור טוען את Store.txt, ריצה חוזרת תעביר אותן.");
  }
  if (monthly.unexplained > 0) notes.push(`⚠ ב-${monthly.unexplained} חודשים יש הפרש שהדילוגים לא מסבירים. לא לאשר את ההעברה לפני בירור.`);

  return {
    title: "מכירות יומיות: item_daily_sales → core.sales_daily (origin = 'legacy')",
    lines: [
      ["שורות במסד הישן", fmtInt(plan.legacyRows)],
      ["שורות מקור שעברו", fmtInt(plan.migratedSourceRows)],
      ["שורות מקור שדולגו", fmtInt(plan.skipped.total())],
      ["שורות מקור שסוכמו לתוך שורת יעד קיימת", fmtInt(plan.mergedRows)],
      ["ימים עם יותר ממקור אחד (עבר מקור אחד לכל יום)", fmtInt(plan.daysMultiSource)],
      [apply ? "שורות 'legacy' במסד החדש עכשיו" : "שורות יעד שייכתבו", fmtInt(change.total)],
      ...(apply
        ? [
            ["  נוספו בריצה הזו", fmtInt(change.inserted)],
            ["  עודכנו בריצה הזו", fmtInt(change.updated)],
            ["  נמחקו בריצה הזו (כבר לא בתוכנית)", fmtInt(change.deleted)],
          ]
        : []),
      ["חודשים עם הפרש בין הישן לחדש", fmtInt(monthly.flagged)],
      ["חודשים עם הפרש לא מוסבר", fmtInt(monthly.unexplained)],
      ["שורות מחסן × חודש עם הפרש (12 חודשים)", fmtInt(perStore.flagged)],
    ],
    skipped: plan.skipped.list(),
    skippedWithAmounts: true,
    tables: [
      {
        title: "לפי חודש: המסד הישן מול החדש",
        note: "\"מתוכו דולג\" הוא סכום השורות שדולגו באותו חודש. \"לא מוסבר\" אמור להיות אפס, עד כדי עיגול.",
        headers: monthly.headers,
        rows: monthly.rows,
      },
      { title: "לפי מחסן, 12 החודשים האחרונים", headers: perStore.headers, rows: perStore.rows },
      {
        title: "לפי מקור (עמודת source)",
        headers: ["מקור", "שורות בישן", "עברו", "דולגו"],
        rows: plan.bySource.map((s) => [s.source, fmtInt(s.rows), fmtInt(s.migrated), fmtInt(s.skipped)]),
      },
      {
        title: "מקור אחד ליום (7.1 סעיף 5)",
        note: "לכל מקור: בכמה ימים הוא המקור שעבר, ובכמה ימים הוא נדחה מפני מקור עדיף. המקורות בסדר העדיפות.",
        headers: ["מקור", "ימים שבהם עבר", "ימים שבהם נדחה"],
        rows: plan.sourceDays.map((s) => [s.source, fmtInt(s.days_won), fmtInt(s.days_lost)]),
      },
      {
        title: "אימות מול daily_sales של המסד הישן (7.1 סעיפים 3 ו-5)",
        note: "המחזור שעבר לכל חודש מול סכום daily_sales לאותו חודש. לעיון: שני המקורות לא חייבים להיות זהים.",
        headers: ["חודש", "מחזור שעבר", "daily_sales בישן", "הפרש", "הפרש באחוזים"],
        rows: crossRows,
      },
    ],
    notes,
    // אותם מפתחות ואותו מבנה של stages.sales בדוח של קובצי ה-SQL.
    data: {
      days_multi_source: plan.daysMultiSource,
      source_days: plan.sourceDays,
      monthly_vs_reported: versusReported,
    },
  };
}

async function stageReported({ legacy, target, apply }) {
  const daily = await legacy.read("dailySales");
  const taken = new Set(
    (await target.query("select sale_date::text as d from core.sales_day_reported where origin <> 'legacy'")).rows.map((r) => r.d),
  );
  const plan = planReported(daily, taken);
  const change = { inserted: plan.rows.length, updated: 0, deleted: 0, total: plan.rows.length };
  let revenue = plan.rows.reduce((sum, r) => sum + r.revenue, 0);
  if (apply) {
    const before = await nonLegacyFingerprint(target, "core.sales_day_reported");
    await target.query(
      `create temp table legacy_reported_plan (
         sale_date date primary key, revenue numeric(14,2) not null, profit numeric(14,2), qty numeric(14,3), source_ref text
       ) on commit drop`,
    );
    for (const batch of chunks(plan.rows, BATCH)) {
      await target.query(
        `insert into legacy_reported_plan
         select * from unnest($1::date[], $2::numeric[], $3::numeric[], $4::numeric[], $5::text[])`,
        [column(batch, "sale_date"), column(batch, "revenue"), column(batch, "profit"), column(batch, "qty"), column(batch, "source_ref")],
      );
    }
    change.deleted = (
      await target.query(
        `delete from core.sales_day_reported r
         where r.origin = 'legacy' and not exists (select 1 from legacy_reported_plan p where p.sale_date = r.sale_date)`,
      )
    ).rowCount;
    change.updated = (
      await target.query(
        `update core.sales_day_reported r
         set revenue = p.revenue, profit = p.profit, qty = p.qty, source_ref = p.source_ref, updated_at = now()
         from legacy_reported_plan p
         where p.sale_date = r.sale_date and r.origin = 'legacy'
           and (r.revenue, r.profit, r.qty, r.source_ref) is distinct from (p.revenue, p.profit, p.qty, p.source_ref)`,
      )
    ).rowCount;
    change.inserted = (
      await target.query(
        `insert into core.sales_day_reported (sale_date, revenue, profit, qty, origin, source_ref)
         select p.sale_date, p.revenue, p.profit, p.qty, 'legacy', p.source_ref
         from legacy_reported_plan p
         where not exists (select 1 from core.sales_day_reported r where r.sale_date = p.sale_date)`,
      )
    ).rowCount;
    if ((await nonLegacyFingerprint(target, "core.sales_day_reported")) !== before) {
      throw new Error("שורות שאינן 'legacy' ב-core.sales_day_reported השתנו במהלך השלב. השלב בוטל ולא נכתב דבר.");
    }
    const now = (
      await target.query(
        "select count(*)::integer as n, coalesce(sum(revenue), 0)::float8 as revenue from core.sales_day_reported where origin = 'legacy'",
      )
    ).rows[0];
    change.total = now.n;
    revenue = now.revenue;
  }
  const legacyRevenue = daily.reduce((sum, d) => sum + Number(d.total_revenue ?? 0), 0);
  return {
    title: "סיכום יומי: daily_sales → core.sales_day_reported (origin = 'legacy')",
    lines: [
      ["שורות במסד הישן", fmtInt(plan.legacyRows)],
      [apply ? "שורות 'legacy' במסד החדש עכשיו" : "שורות שייכתבו", fmtInt(change.total)],
      ...(apply
        ? [
            ["  נוספו בריצה הזו", fmtInt(change.inserted)],
            ["  עודכנו בריצה הזו", fmtInt(change.updated)],
            ["  נמחקו בריצה הזו", fmtInt(change.deleted)],
          ]
        : []),
      ["מתוכן עם רווח (דוח קומקס)", fmtInt(plan.withProfit)],
      ["מתוכן בלי רווח (מקור SFTP)", fmtInt(plan.withoutProfit)],
      ["דולגו", fmtInt(plan.skipped.total())],
      ["מחזור בישן (כל השורות)", fmtMoney(legacyRevenue)],
      ["מחזור בחדש", fmtMoney(revenue)],
    ],
    skipped: plan.skipped.list(),
    skippedWithAmounts: true,
  };
}

const RUNNERS = {
  stores: stageStores,
  employees: stageEmployees,
  products: stageProducts,
  sales: stageSales,
  reported: stageReported,
};

// ───────────────────────── ריענון mart ─────────────────────────

async function earliestLegacyDate(target) {
  const { rows } = await target.query(
    `select least((select min(sale_date) from core.sales_daily where origin = 'legacy'),
                  (select min(sale_date) from core.sales_day_reported where origin = 'legacy'))::text as d`,
  );
  return rows[0].d;
}

/**
 * אותה פונקציה שהצינור הלילי מריץ (ingest.refresh_mart → mart.refresh_all), בקריאה אחת
 * מהתאריך המוקדם ביותר שנגעה בו ההעברה. אי אפשר לחלק אותה למקטעים (יש לה רק "מתאריך"),
 * ולכן מגבלת הזמן של החיבור מוסרת לקריאה הזו בלבד.
 */
async function refreshMart(target, since) {
  try {
    await target.query("set statement_timeout = 0");
    const { rows } = await target.query("select mart.refresh_all($1::date) as steps", [since]);
    return { since, steps: rows[0].steps };
  } catch (error) {
    return { since, error: error instanceof Error ? error.message : String(error) };
  } finally {
    await target.query("reset statement_timeout").catch(() => {});
  }
}

// ───────────────────────── הריצה ─────────────────────────

/**
 * @param {{ legacyClient: import("pg").Client, targetClient: import("pg").Client,
 *           mode: "dry-run" | "apply", stages: string[], log?: (line: string) => void }} options
 */
export async function runMigration({ legacyClient, targetClient, mode, stages, log = () => {} }) {
  const apply = mode === "apply";
  const legacy = await createLegacyReader(legacyClient);
  const report = { mode, generatedAt: new Date().toISOString(), stages: [], refresh: null };
  try {
    await preflight(legacy, targetClient);
    const virtual = { stores: [], products: [] };
    const touchesSales = stages.includes("sales") || stages.includes("reported");
    const earliestBefore = apply && touchesSales ? await earliestLegacyDate(targetClient) : null;

    for (const name of STAGES.filter((s) => stages.includes(s))) {
      log(`שלב ${name}...`);
      await targetClient.query(apply ? "begin" : "begin transaction read only");
      try {
        const result = await RUNNERS[name]({ legacy, target: targetClient, apply, virtual });
        await targetClient.query(apply ? "commit" : "rollback");
        report.stages.push({ name, tables: [], notes: [], ...result });
      } catch (error) {
        await targetClient.query("rollback").catch(() => {});
        throw error;
      }
    }

    if (apply && touchesSales) {
      const earliestAfter = await earliestLegacyDate(targetClient);
      const since = [earliestBefore, earliestAfter].filter(Boolean).sort()[0];
      if (since) {
        log("ריענון mart...");
        report.refresh = await refreshMart(targetClient, since);
      }
    }
    return report;
  } finally {
    await legacy.close();
  }
}
