/**
 * האריזה לפונקציית העלאת המלאי, והעמודות שהשאילתות קוראות מה-views, מול ה-SQL עצמו.
 * אין מסד שמחובר לאפליקציה, ולכן הבדיקה קוראת את קובצי ההגירה ומשווה שמות.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { stockSnapshotArgs } from "./stock";

const read = (file: string) => readFileSync(join(process.cwd(), "supabase/migrations", file), "utf8");
const SQL_23 = read("20261209000023_cellcom.sql");
const SQL_27 = read("20261209000027_cellcom_distributor_credits.sql");
const QUERIES = readFileSync(join(process.cwd(), "src/modules/cellcom/queries.ts"), "utf8");

/** שמות העמודות ש-view מחזיר: הכינוי אחרי as, או שם העמודה עצמו. */
function viewColumns(sql: string, view: string): string[] {
  const start = sql.indexOf(`create view app.${view} `);
  if (start === -1) throw new Error(`ה-view ${view} לא נמצא`);
  const selectStart = sql.lastIndexOf("\nselect ", sql.indexOf("\nfrom ", sql.lastIndexOf("\nselect ", sql.indexOf(";", start))));
  const list = sql.slice(selectStart + "\nselect ".length, sql.indexOf("\nfrom ", selectStart));
  // פסיקים בתוך סוגריים (פונקציות, case) אינם מפרידים בין עמודות.
  const columns: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of list) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (char === "," && depth === 0) {
      columns.push(current);
      current = "";
    } else current += char;
  }
  columns.push(current);
  return columns.map((column) => {
    const text = column.trim().replace(/\s+/g, " ");
    const alias = / as ([a-z_]+)$/.exec(text);
    return alias?.[1] ?? text.split(".").pop() ?? text;
  });
}

/** העמודות שהקוד מבקש מה-view, מתוך ה-select שאחרי from("<view>"). */
function selectedColumns(view: string): string[] {
  const at = QUERIES.indexOf(`.from("${view}")`);
  if (at === -1) throw new Error(`אין קריאה ל-${view} ב-queries.ts`);
  const match = /\.select\("([^"]+)"/.exec(QUERIES.slice(at));
  if (!match?.[1]) throw new Error(`אין select אחרי ${view}`);
  return match[1].split(",").map((c) => c.trim());
}

describe("העמודות שהשאילתות מבקשות קיימות ב-views", () => {
  it.each([
    [SQL_23, "cellcom_yearly", ["year", "store_id", "units", "amount", "commission", "units_without_rate"]],
    [SQL_23, "cellcom_monthly_by_agent", ["month", "store_id", "employee_id", "units", "amount", "commission", "units_without_rate", "active_days", "sale_days"]],
    [SQL_23, "cellcom_sales_since_snapshot", ["snapshot_id", "snapshot_date", "store_id", "model_key", "units"]],
    [SQL_27, "cellcom_distributor_credits_yearly", ["year", "supplier_id", "documents", "amount", "last_credit_date"]],
  ] as const)("%#: %s", (sql, view, expected) => {
    const inSql = viewColumns(sql, view);
    expect(inSql).toEqual([...expected]);
    for (const column of selectedColumns(view)) expect(inSql).toContain(column);
  });

  it("שלוש הקריאות שנחתכו כבר לא קוראות שורות גולמיות או את הסיכום היומי", () => {
    expect(QUERIES).not.toContain("cellcom_sales_daily");
    expect(QUERIES).not.toContain('from("supplier_invoices")');
    // הקריאה היחידה ל-cellcom_sales היא של רשימות מדופדפות או של יום אחד של סוכן.
    expect(QUERIES.match(/\.from\("cellcom_sales"\)/g)).toHaveLength(2);
  });
});

describe("העלאת מלאי: app.save_cellcom_stock_snapshot", () => {
  const source = SQL_23.slice(SQL_23.indexOf("create function app.save_cellcom_stock_snapshot("));
  const parameters = source
    .slice(source.indexOf("(") + 1, source.indexOf(")\nreturns"))
    .split("\n")
    .map((line) => line.trim().split(/\s+/)[0] ?? "")
    .filter(Boolean);
  const marker = "jsonb_to_recordset(p_items) as i(";
  const itemKeys = source
    .slice(source.indexOf(marker) + marker.length, source.indexOf(");", source.indexOf(marker)))
    .split(",")
    .map((column) => column.trim().split(/\s+/)[0] ?? "");

  const args = stockSnapshotArgs({
    snapshotDate: "2026-12-01",
    sourceFile: "דוח.xls",
    sourceHash: "a".repeat(64),
    totalQty: 7,
    totalValue: 30100.456,
    items: [
      { store_id: 91, sku: "111", item_name: "דגם א", model_key: "m_a", qty: 4, unit_price: 5100 },
      { store_id: 92, sku: "222", item_name: "פריט לא מזוהה", model_key: null, qty: 3, unit_price: 3233.33 },
    ],
  });

  it("שמות הפרמטרים זהים לאלה שב-SQL", () => {
    expect(parameters).toEqual(["p_snapshot_date", "p_source_file", "p_source_hash", "p_total_qty", "p_total_value", "p_items"]);
    expect(Object.keys(args).sort()).toEqual([...parameters].sort());
  });

  it("כל שורה נארזת בדיוק במפתחות שהפונקציה קוראת", () => {
    expect(itemKeys).toEqual(["store_id", "sku", "item_name", "model_key", "qty", "unit_price"]);
    for (const item of args.p_items) expect(Object.keys(item).sort()).toEqual([...itemKeys].sort());
    expect(args.p_items[1]).toEqual({ store_id: 92, sku: "222", item_name: "פריט לא מזוהה", model_key: null, qty: 3, unit_price: 3233.33 });
  });

  it("סך הכול לא שלילי, והשווי מעוגל לאגורות", () => {
    expect(args.p_total_qty).toBe(7);
    expect(args.p_total_value).toBe(30100.46);
    const negative = stockSnapshotArgs({ snapshotDate: "2026-12-01", sourceFile: "x", sourceHash: "b", totalQty: -2, totalValue: -10, items: [] });
    expect(negative).toMatchObject({ p_total_qty: 0, p_total_value: 0 });
  });
});
