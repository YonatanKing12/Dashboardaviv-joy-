/**
 * כל מה שנשלח למסד הישן נמצא בקובץ הזה, ורק כאן.
 *
 * המסד הישן הוא מערכת חיה. ההגנה עליו בשלוש שכבות:
 *   1. החיבור: default_transaction_read_only = on, וכל הקריאות בתוך טרנזקציה READ ONLY.
 *      לפני הקריאה הראשונה הכלי מוודא מול המסד ששני המצבים באמת פעילים, ואחרת עוצר.
 *   2. הקוד: אין דרך לשלוח למסד הישן טקסט חופשי. createLegacyReader חושף רק read(name),
 *      ו-name חייב להיות מפתח ב-LEGACY_SQL.
 *   3. בדיקה (legacy-sql.test.mjs): כל המחרוזות כאן הן SELECT, ואין בהן פקודת כתיבה או DDL.
 */

/** פקודות ההכנה של החיבור. אינן נוגעות בנתונים. */
export const LEGACY_SESSION_SQL = {
  readOnlyDefault: "set default_transaction_read_only = on",
  begin: "begin transaction isolation level repeatable read read only",
  end: "rollback",
};

/** הקריאות. עמודות תאריך ומספר מומרות לטקסט כדי שלא יעברו המרת אזור זמן או עיגול בדרך. */
export const LEGACY_SQL = {
  readOnlyState: `
    select current_setting('transaction_read_only') as tx_read_only,
           current_setting('default_transaction_read_only') as default_read_only`,

  identity: `
    select to_regclass('public.item_daily_sales') is not null as has_item_daily_sales,
           to_regclass('core.sales_daily') is not null as has_core_sales_daily,
           to_regprocedure('app.assert_locked_down()') is not null as has_lock_guard`,

  warehouses: `
    select id, name
    from public.warehouses_config
    order by id`,

  agents: `
    select comax_id, full_name, is_active, hire_date::text as hire_date
    from public.agents
    order by id`,

  products: `
    select comax_id, name
    from public.products
    order by id`,

  sales: `
    select sale_date::text as sale_date, warehouse_id, product_comax_id, product_name,
           qty::text as qty, total_amount::text as total_amount, source
    from public.item_daily_sales`,

  salesMonthly: `
    select coalesce(to_char(sale_date, 'YYYY-MM'), '(בלי תאריך)') as month,
           count(*)::integer as rows,
           coalesce(sum(qty), 0)::text as qty,
           coalesce(sum(total_amount), 0)::text as revenue
    from public.item_daily_sales
    group by 1
    order by 1`,

  dailySales: `
    select sale_date::text as sale_date, total_revenue::text as total_revenue,
           total_profit::text as total_profit, qty::text as qty, source
    from public.daily_sales
    order by sale_date`,
};

/** מילים שאסור שיופיעו בשום דבר שנשלח למסד הישן. */
export const FORBIDDEN_LEGACY_WORDS = [
  "insert",
  "update",
  "delete",
  "truncate",
  "alter",
  "drop",
  "create",
  "grant",
  "revoke",
  "merge",
  "copy",
  "call",
  "do",
  "into",
  "nextval",
  "setval",
];

/** מחזיר את המילים האסורות שנמצאו בטקסט (כמילים שלמות, בלי תלות ברישיות). */
export function forbiddenWordsIn(sql) {
  const words = new Set(sql.toLowerCase().match(/[a-z_]+/g) ?? []);
  return FORBIDDEN_LEGACY_WORDS.filter((w) => words.has(w));
}

/** true רק לשאילתת SELECT אחת, בלי פקודת כתיבה ובלי פקודה שנייה אחרי נקודה-פסיק. */
export function isReadOnlySelect(sql) {
  const trimmed = sql.trim();
  return /^select\s/i.test(trimmed) && !trimmed.includes(";") && forbiddenWordsIn(trimmed).length === 0;
}

/**
 * עוטף חיבור פתוח למסד הישן. מכין אותו לקריאה בלבד, מוודא שזה באמת המצב, ומחזיר
 * אובייקט שיודע רק לקרוא שאילתות מ-LEGACY_SQL. התוצאות נשמרות בזיכרון, כך שכל טבלה
 * נקראת פעם אחת לכל ריצה.
 */
export async function createLegacyReader(client) {
  await client.query(LEGACY_SESSION_SQL.readOnlyDefault);
  await client.query(LEGACY_SESSION_SQL.begin);
  const state = (await client.query(LEGACY_SQL.readOnlyState)).rows[0];
  if (!state || state.tx_read_only !== "on" || state.default_read_only !== "on") {
    await client.query(LEGACY_SESSION_SQL.end).catch(() => {});
    throw new Error("החיבור למסד הישן אינו במצב קריאה בלבד. הכלי עוצר ולא קורא דבר.");
  }
  const cache = new Map();
  return {
    async read(name) {
      if (!Object.hasOwn(LEGACY_SQL, name)) throw new Error(`אין שאילתה בשם ${name} מול המסד הישן`);
      const sql = LEGACY_SQL[name];
      if (!isReadOnlySelect(sql)) throw new Error(`השאילתה ${name} אינה SELECT לקריאה בלבד`);
      if (!cache.has(name)) cache.set(name, (await client.query(sql)).rows);
      return cache.get(name);
    },
    async close() {
      await client.query(LEGACY_SESSION_SQL.end).catch(() => {});
    },
  };
}
