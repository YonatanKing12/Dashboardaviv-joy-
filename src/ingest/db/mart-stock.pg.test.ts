/**
 * בדיקות SQL לשני מספרים נגזרים, מול Postgres אמיתי שכל ההגירות הורצו בו:
 *   1. מלאי הפתיחה ב-mart.refresh_receipt_status (הגירות 0037, 0038): על מה "נמכר" נשען.
 *   2. שווי המלאי ב-mart.refresh_product_stats (הגירה 0038).
 *
 * כמו supabase.pg.test.ts, הבדיקה מדלגת על עצמה בלי INGEST_TEST_PGPORT:
 *   INGEST_TEST_PGPORT=54329 npx vitest run src/ingest/db/mart-stock.pg.test.ts
 *
 * כל תרחיש רץ בטרנזקציה אחת שמתבטלת בסופה (rollback): בתחילתה טבלאות העובדות מתרוקנות,
 * כי תמונת מלאי היא נתון של כל המסד ("התמונה האחרונה לפני התעודה"), ונתונים של בדיקה
 * אחרת היו משנים את התוצאה. שום דבר לא נשאר במסד אחרי הבדיקה.
 * כל הנתונים מומצאים. הימים: יום 0 הוא 2026-11-10.
 */
import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const PORT = process.env.INGEST_TEST_PGPORT;
const HOST = process.env.INGEST_TEST_PGHOST ?? "/tmp";
const DATABASE = process.env.INGEST_TEST_PGDATABASE ?? "compass";

/** מריץ את התרחיש בטרנזקציה שמתבטלת, ומחזיר את ה-JSON שהשאילתה האחרונה הדפיסה. */
function scenario<T>(setup: string, resultQuery: string): T {
  const sql = `
    begin;
    set local client_min_messages = warning;
    delete from app.receipt_decisions where true;
    delete from app.receipt_overrides where true;
    delete from core.receipts where true;
    delete from core.transfers where true;
    delete from core.stock_daily where true;
    delete from core.sale_lines where true;
    delete from core.sales_daily where true;
    delete from core.product_costs where true;
    update core.stores set counts_in_inventory = false, is_stock_adjustment = false where true;
    insert into core.stores (id, comax_code, name, counts_in_inventory, is_stock_adjustment) values
      (9901, 99901, 'סניף א', true, false), (9902, 99902, 'סניף ב', true, false),
      (9903, 99903, 'מחסן שלא נספר', false, false), (9904, 99904, 'איזון ספירות', true, true);
    insert into core.suppliers (id, comax_code, name) values (9901, 99901, 'ספק בדיקה');
    insert into core.products (id, comax_item_id, name)
      select 9900 + n, 990000 + n, 'פריט ' || n from generate_series(1, 9) n;
    ${setup}
    \\o /dev/null
    select mart.refresh_product_stats(), mart.refresh_receipt_status(120);
    \\o
    ${resultQuery};
    rollback;`;
  const out = execFileSync(
    "psql",
    ["-h", HOST, "-p", String(PORT), "-U", "postgres", "-d", DATABASE, "-v", "ON_ERROR_STOP=1", "-q", "-A", "-t", "-f", "-"],
    { input: sql, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] },
  ).trim();
  return JSON.parse(out) as T;
}

/** יום יחסי ליום 0 (2026-11-10), כתאריך SQL. */
const d = (offset: number) => `date '2026-11-10' + (${offset})`;

type Line = { line: number; basis: string; opening: number | null; received: number; sold: number; remaining: number; value: number };

const LINES_QUERY = `
  select coalesce(json_agg(json_build_object(
    'line', s.receipt_line_id, 'basis', s.opening_stock_basis, 'opening', s.opening_qty,
    'received', s.qty_received, 'sold', s.qty_sold, 'remaining', s.qty_remaining, 'value', s.remaining_value)
    order by s.receipt_line_id), '[]'::json)
  from mart.receipt_line_status s`;

function receipt(id: number, day: number, lines: Array<[lineId: number, productId: number, qty: number, cost: number]>, kind = "receipt"): string {
  return `
    insert into core.receipts (id, comax_doc_type, comax_doc_id, doc_number, kind, supplier_id, store_id, received_on)
      values (${id}, '${kind === "receipt" ? "270" : "hechzer_spk"}', ${id}, 'T-${id}', '${kind}', 9901, 9901, ${d(day)});
    insert into core.receipt_lines (id, receipt_id, line_no, product_id, qty, unit_cost) values
      ${lines.map(([lineId, productId, qty, cost], i) => `(${lineId}, ${id}, ${i + 1}, ${productId}, ${qty}, ${cost})`).join(", ")};`;
}

function stock(day: number, rows: Array<[storeId: number, productId: number, qty: number]>): string {
  return `insert into core.stock_daily (stock_date, store_id, product_id, qty) values
    ${rows.map(([storeId, productId, qty]) => `(${d(day)}, ${storeId}, ${productId}, ${qty})`).join(", ")};`;
}

function sales(rows: Array<[day: number, storeId: number, productId: number, qty: number]>): string {
  return `insert into core.sales_daily (sale_date, store_id, product_id, qty, revenue) values
    ${rows.map(([day, storeId, productId, qty]) => `(${d(day)}, ${storeId}, ${productId}, ${qty}, ${qty * 1500})`).join(", ")};`;
}

describe.skipIf(!PORT)("mart: מלאי פתיחה לקליטות ושווי מלאי, מול Postgres", { timeout: 60_000 }, () => {
  it("תמונה מלפני התעודה הראשונה: מלאי הפתיחה ממנה, ומחסן איזון הספירות לא נספר", () => {
    // הדוגמה שב-DATA_MODEL סעיף 4: פתיחה 2, תעודה א' 5 יחידות, תעודה ב' 4, נמכרו 8.
    const lines = scenario<Line[]>(
      [
        stock(0, [[9901, 9901, 1], [9902, 9901, 1], [9904, 9901, 1_650_609_472]]),
        receipt(9901, 3, [[9901, 9901, 5, 1200]]),
        receipt(9902, 10, [[9902, 9901, 4, 1250]]),
        sales([[1, 9901, 9901, 1], [4, 9901, 9901, 2], [4, 9902, 9901, 1], [11, 9902, 9901, 4]]),
      ].join("\n"),
      LINES_QUERY,
    );
    expect(lines).toEqual([
      { line: 9901, basis: "snapshot_before", opening: 2, received: 5, sold: 5, remaining: 0, value: 0 },
      { line: 9902, basis: "snapshot_before", opening: 2, received: 4, sold: 1, remaining: 3, value: 3750 },
    ]);
  });

  it("אין תמונה מלפני ויש אחת אחרי: מלאי הפתיחה מחושב לאחור, עם מכירות, תעודה שנייה, החזרה לספק והעברה", () => {
    // תעודה ראשונה ביום -3 (10), שנייה ביום -1 (4). החזרה לספק ביום -1 (2). העברה בין סניפים ביום -2 (3).
    // מכירות עד יום התמונה כולל: 2 + 1 + 3 = 6. תמונה ביום 0: 7 + 6 = 13 ברשת (ועוד זבל במחסן האיזון).
    // פתיחה = 13 - 14 + 6 + 2 = 7. אחרי התמונה נמכרו עוד 9, סך הכול 15: 7 מהמלאי הישן, 8 מהתעודה הראשונה.
    const lines = scenario<Line[]>(
      [
        receipt(9901, -3, [[9901, 9902, 10, 2000]]),
        receipt(9902, -1, [[9902, 9902, 4, 2100]]),
        receipt(9903, -1, [[9903, 9902, 2, 2000]], "supplier_return"),
        `insert into core.transfers (comax_doc_id, line_no, transfer_date, from_store_id, to_store_id, product_id, qty)
           values (9901, 1, ${d(-2)}, 9901, 9902, 9902, 3);`,
        sales([[-3, 9901, 9902, 2], [-2, 9902, 9902, 1], [0, 9902, 9902, 3], [1, 9901, 9902, 4], [2, 9902, 9902, 5]]),
        stock(0, [[9901, 9902, 7], [9902, 9902, 6], [9904, 9902, 1_650_609_472]]),
        stock(2, [[9901, 9902, 4]]),
      ].join("\n"),
      LINES_QUERY,
    );
    expect(lines).toEqual([
      { line: 9901, basis: "back_calculated", opening: 7, received: 10, sold: 8, remaining: 2, value: 4000 },
      { line: 9902, basis: "back_calculated", opening: 7, received: 4, sold: 0, remaining: 4, value: 8400 },
    ]);
  });

  it("חישוב לאחור: תוצאה שלילית נחשבת 0, ופריט שאין לו שורה בתמונה נחשב יתרה 0", () => {
    const lines = scenario<Line[]>(
      [
        // פריט 3: תמונה 3, נכנסו 5, נמכרה 1 → -1 → 0.
        receipt(9901, -1, [[9901, 9903, 5, 1500]]),
        // פריט 4: אין לו שורה בתמונה (יתרה 0). נכנסו 3 ונמכרו 3 עד התמונה → פתיחה 0, הכול נמכר.
        receipt(9902, -1, [[9902, 9904, 3, 1500]]),
        sales([[0, 9901, 9903, 1], [-1, 9901, 9904, 2], [0, 9901, 9904, 1]]),
        stock(0, [[9901, 9903, 3]]),
      ].join("\n"),
      LINES_QUERY,
    );
    expect(lines).toEqual([
      { line: 9901, basis: "back_calculated", opening: 0, received: 5, sold: 1, remaining: 4, value: 6000 },
      { line: 9902, basis: "back_calculated", opening: 0, received: 3, sold: 3, remaining: 0, value: 0 },
    ]);
  });

  it("אין אף תמונת מלאי: הבסיס unknown, לא משויכות מכירות, והשורה נשארת פתוחה במלוא הכמות", () => {
    const result = scenario<{ lines: Line[]; view: Array<{ basis: string; remaining: number }> }>(
      [receipt(9901, 0, [[9901, 9905, 6, 1800]]), sales([[0, 9901, 9905, 2], [1, 9901, 9905, 4]])].join("\n"),
      `select json_build_object(
         'lines', (${LINES_QUERY}),
         'view', (select json_agg(json_build_object('basis', a.opening_stock_basis, 'remaining', a.qty_remaining)) from app.receipt_alerts a))`,
    );
    expect(result.lines).toEqual([
      { line: 9901, basis: "unknown", opening: null, received: 6, sold: 0, remaining: 6, value: 10800 },
    ]);
    // ה-view שהמסכים קוראים חושף את הבסיס.
    expect(result.view).toEqual([{ basis: "unknown", remaining: 6 }]);
  });

  it("יתרה לא סבירה בסניף רגיל: הבסיס unknown, גם בתמונה מלפני וגם בחישוב לאחור", () => {
    const lines = scenario<Line[]>(
      [
        // פריט 6: תמונה מלפני, עם יתרה של מעל 110 מיליון בסניף.
        stock(0, [[9901, 9906, 110_120_057], [9902, 9906, 2]]),
        receipt(9901, 3, [[9901, 9906, 5, 1200]]),
        // פריט 7: התעודה לפני התמונה, ובתמונה יתרה שלילית לא סבירה.
        receipt(9902, -1, [[9902, 9907, 5, 1200]]),
        stock(0, [[9901, 9907, -100_000]]),
        // פריט 8: 99,999 עוד סביר (למשל כרטיסי אספנות), והתמונה משמשת.
        stock(0, [[9901, 9908, 99_999]]),
        receipt(9903, 3, [[9903, 9908, 5, 1200]]),
        sales([[4, 9901, 9906, 3], [0, 9901, 9907, 1], [4, 9901, 9908, 3]]),
      ].join("\n"),
      LINES_QUERY,
    );
    expect(lines).toEqual([
      { line: 9901, basis: "unknown", opening: null, received: 5, sold: 0, remaining: 5, value: 6000 },
      { line: 9902, basis: "unknown", opening: null, received: 5, sold: 0, remaining: 5, value: 6000 },
      { line: 9903, basis: "snapshot_before", opening: 99999, received: 5, sold: 0, remaining: 5, value: 6000 },
    ]);
  });

  it("שווי מלאי: יתרה במחסנים שנספרים × עלות שבתוקף ביום התמונה; ריק כשאין בסיס", () => {
    type Stat = { product: number; qty: number; qty_all: number; value: number | null };
    const stats = scenario<Stat[]>(
      [
        `insert into core.product_costs (product_id, cost_kind, valid_from, unit_cost) values
           (9901, 'last_purchase', ${d(-5)}, 100), (9901, 'last_purchase', ${d(1)}, 120),
           (9903, 'last_purchase', ${d(-5)}, 50), (9904, 'last_purchase', ${d(-5)}, 10),
           (9905, 'last_purchase', ${d(1)}, 70), (9906, 'last_purchase', ${d(-5)}, 33.335);`,
        // תמונה ישנה יותר, שלא אמורה להשפיע: השווי לפי התמונה האחרונה.
        stock(-4, [[9901, 9901, 50]]),
        stock(0, [
          // פריט 1: 5 ו-(-2) בסניפים שנספרים, 10 במחסן שלא נספר, 1,000 במחסן האיזון (מסומן נספר) → 3 × 100.
          [9901, 9901, 5], [9902, 9901, -2], [9903, 9901, 10], [9904, 9901, 1000],
          // פריט 2: אין לו עלות.
          [9901, 9902, 4],
          // פריט 3: היתרה הנספרת שלילית.
          [9901, 9903, -3],
          // פריט 4: יתרה לא סבירה.
          [9901, 9904, 110_120_057],
          // פריט 5: העלות נכנסת לתוקף רק אחרי יום התמונה.
          [9901, 9905, 2],
          // פריט 6: עיגול לשתי ספרות. 3 × 33.335 = 100.005.
          [9902, 9906, 3],
        ]),
      ].join("\n"),
      `select json_agg(json_build_object('product', t.product_id, 'qty', t.stock_qty, 'qty_all', t.stock_qty_all, 'value', t.stock_value)
                order by t.product_id)
       from mart.product_stats t where t.product_id between 9901 and 9906`,
    );
    expect(stats).toEqual([
      { product: 9901, qty: 3, qty_all: 1013, value: 300 },
      { product: 9902, qty: 4, qty_all: 4, value: null },
      { product: 9903, qty: -3, qty_all: -3, value: null },
      { product: 9904, qty: 110120057, qty_all: 110120057, value: null },
      { product: 9905, qty: 2, qty_all: 2, value: null },
      { product: 9906, qty: 3, qty_all: 3, value: 100.01 },
    ]);
  });
});
