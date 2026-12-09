import { describe, expect, it } from "vitest";
import {
  SKIP_REASONS,
  buildProductIndex,
  buildStoreIndex,
  checkSaleRow,
  isMigratableDate,
  planEmployees,
  planProducts,
  planReported,
  planSales,
  planStores,
  resolveProduct,
  resolveStore,
  sourceSpace,
  summarizeTargetRows,
} from "./mapping.mjs";

// כל הנתונים כאן מומצאים.
const stores = [
  { id: 1, comax_code: 1, comax_store_id: 3, name: "סניף א" },
  { id: 2, comax_code: 3, comax_store_id: 7, name: "סניף ב" },
  { id: 3, comax_code: 9, comax_store_id: null, name: "אונליין" },
];
const products = [
  { id: 10, comax_item_id: 1001, item_code: "A100" },
  { id: 11, comax_item_id: 1002, item_code: "B200" },
  { id: 12, comax_item_id: 1003, item_code: "DUP" },
  { id: 13, comax_item_id: 1004, item_code: "DUP" },
  { id: 14, comax_item_id: null, item_code: "OLD1" },
];
const storeIndex = buildStoreIndex(stores);
const productIndex = buildProductIndex(products);

const sale = (over = {}) => ({
  sale_date: "2026-06-10",
  warehouse_id: 1,
  product_comax_id: "A100",
  product_name: "פריט בדיקה",
  qty: "2",
  total_amount: "200.00",
  source: "komax-test",
  ...over,
});
const reasons = (plan) => Object.fromEntries(plan.skipped.list().map((s) => [s.reason, s.rows]));

describe("מרחבי המזהים (7.1 סעיפים 1 ו-2)", () => {
  it("source ריק הוא מרחב פנימי, כל השאר קוד קומקס", () => {
    expect(sourceSpace(null)).toBe("internal");
    expect(sourceSpace("  ")).toBe("internal");
    expect(sourceSpace("komax-29sep2026")).toBe("code");
    expect(sourceSpace("excel-upload")).toBe("code");
  });

  it("אותו מספר מחסן מתורגם אחרת בכל מרחב, ולעולם לא נופל למרחב השני", () => {
    expect(resolveStore("code", 3, storeIndex)).toBe(2);
    expect(resolveStore("internal", 3, storeIndex)).toBe(1);
    expect(resolveStore("internal", 9, storeIndex)).toBeNull(); // 9 הוא קוד קומקס בלבד
    expect(resolveStore("code", 7, storeIndex)).toBeNull(); // 7 הוא מספר פנימי בלבד
    expect(resolveStore("code", 347540008, storeIndex)).toBeNull();
    expect(resolveStore("code", "x", storeIndex)).toBeNull();
  });

  it("מוצר: מזהה פנימי מול קוד מוצג", () => {
    expect(resolveProduct("internal", "1001", productIndex)).toEqual({ id: 10 });
    expect(resolveProduct("code", "A100", productIndex)).toEqual({ id: 10 });
    expect(resolveProduct("code", "1001", productIndex)).toEqual({ missing: true });
    expect(resolveProduct("internal", "A100", productIndex)).toEqual({ skip: "bad_product_id" });
    expect(resolveProduct("internal", "4444", productIndex)).toEqual({ missing: true });
    expect(resolveProduct("code", " ", productIndex)).toEqual({ skip: "bad_product_id" });
  });

  it("קוד שמשותף לכמה מוצרים בקומקס לא מוכרע; מוצר היסטורי נמצא לפי הקוד", () => {
    expect(resolveProduct("code", "DUP", productIndex)).toEqual({ skip: "ambiguous_item_code" });
    expect(resolveProduct("code", "OLD1", productIndex)).toEqual({ id: 14 });
  });

  it("מוצר מ-Prt גובר על מוצר היסטורי עם אותו קוד", () => {
    const index = buildProductIndex([...products, { id: 20, comax_item_id: 2000, item_code: "OLD1" }]);
    expect(resolveProduct("code", "OLD1", index)).toEqual({ id: 20 });
  });
});

describe("מחסנים ועובדים", () => {
  it("מחסן קיים לא נוגעים בו; מחסן חסר נוצר לפי קוד ושם בלבד", () => {
    const plan = planStores(
      [{ id: 1, name: "שם ישן" }, { id: 12, name: " מחסן חדש " }, { id: 13, name: "" }, { id: null, name: "x" }],
      stores,
    );
    expect(plan.inserts).toEqual([{ comax_code: 12, name: "מחסן חדש" }]);
    expect(plan.alreadyThere).toBe(1);
    expect(reasons(plan)).toEqual({ store_no_name: 1, store_no_code: 1 });
  });

  it("עובד קיים לפי מספר סוכן לא משתנה; חדש נוצר עם זהות בלבד", () => {
    const plan = planEmployees(
      [
        { comax_id: "11", full_name: "קיים", is_active: true, hire_date: null },
        { comax_id: " 12 ", full_name: "חדש", is_active: false, hire_date: "2026-01-05" },
        { comax_id: "12", full_name: "כפול", is_active: true, hire_date: null },
        { comax_id: "", full_name: "בלי מספר", is_active: true, hire_date: null },
        { comax_id: "13", full_name: " ", is_active: true, hire_date: null },
        { comax_id: "14", full_name: "תאריך ישן", is_active: null, hire_date: "1900-01-01" },
      ],
      [{ comax_agent_code: "11" }, { comax_agent_code: null }],
    );
    expect(plan.inserts).toEqual([
      { comax_agent_code: "12", full_name: "חדש", is_active: false, hired_on: "2026-01-05" },
      { comax_agent_code: "14", full_name: "תאריך ישן", is_active: true, hired_on: null },
    ]);
    expect(Object.keys(plan.inserts[0])).not.toContain("job_role");
    expect(Object.keys(plan.inserts[0])).not.toContain("store_id");
    expect(plan.alreadyThere).toBe(1);
    expect(reasons(plan)).toEqual({ agent_duplicate_code: 1, agent_no_code: 1, agent_no_name: 1 });
  });
});

describe("בדיקת שורת מכירה", () => {
  it("תאריך", () => {
    expect(isMigratableDate("2015-01-01")).toBe(true);
    expect(isMigratableDate("2014-12-31")).toBe(false);
    expect(isMigratableDate("1899-12-30")).toBe(false);
    expect(isMigratableDate(null)).toBe(false);
    expect(checkSaleRow(sale({ sale_date: "1899-12-30" }), storeIndex).skip).toBe("date_out_of_range");
  });

  it("מחסן ומספרים", () => {
    expect(checkSaleRow(sale(), storeIndex).ok).toEqual({ date: "2026-06-10", space: "code", storeId: 1, qty: 2, revenue: 200 });
    expect(checkSaleRow(sale({ warehouse_id: null }), storeIndex).skip).toBe("no_store");
    expect(checkSaleRow(sale({ warehouse_id: 321 }), storeIndex).skip).toBe("unknown_store_code");
    expect(checkSaleRow(sale({ warehouse_id: 12, source: null }), storeIndex).skip).toBe("unknown_store_internal");
    expect(checkSaleRow(sale({ qty: "abc" }), storeIndex).skip).toBe("bad_number");
    expect(checkSaleRow(sale({ total_amount: "999999999999999" }), storeIndex).skip).toBe("bad_number");
  });
});

describe("מוצרים שנוצרים מהמכירות", () => {
  it("komax → לפי item_code בלבד; SFTP → לפי comax_item_id; שורה פסולה לא יוצרת מוצר", () => {
    const sales = [
      sale({ product_comax_id: "ZZZ9", product_name: "שם מהמכירה" }),
      sale({ product_comax_id: "ZZZ9", product_name: "שם עדכני", sale_date: "2026-07-01" }),
      sale({ product_comax_id: "NONAME", product_name: null }),
      sale({ product_comax_id: "5555", source: null, warehouse_id: 3, product_name: "" }),
      sale({ product_comax_id: "JUNK", warehouse_id: 347540008 }),
      sale({ product_comax_id: "A100" }),
      sale({ product_comax_id: "DUP" }),
    ];
    const legacyProducts = [
      { comax_id: "A100", name: "קיים לפי קוד" },
      { comax_id: "1002", name: "קיים לפי מזהה פנימי" },
      { comax_id: "ZZZ9", name: "שם מהקטלוג" },
      { comax_id: "5555", name: "שם מהקטלוג הישן" },
      { comax_id: "NOSALE", name: "בלי מכירות" },
      { comax_id: "DUP", name: "כפול" },
      { comax_id: "", name: "ריק" },
    ];
    const plan = planProducts(sales, legacyProducts, storeIndex, productIndex);
    expect(plan.inserts).toEqual([
      { comax_item_id: null, item_code: "ZZZ9", name: "שם עדכני" },
      { comax_item_id: null, item_code: "NONAME", name: "NONAME" },
      { comax_item_id: 5555, item_code: null, name: "שם מהקטלוג הישן" },
    ]);
    expect(plan.classification).toEqual({ matchedByCode: 1, matchedByInternalId: 1, createdFromSales: 2 });
    expect(reasons(plan)).toEqual({ product_no_sales_unknown_space: 1, product_ambiguous_code: 1, product_no_code: 1 });
  });
});

describe("מכירות → core.sales_daily", () => {
  const ctx = { storeIndex, productIndex, pipelineDays: new Set(["2026-10-05"]) };

  it("שורה תקינה עוברת עם מזהי המסד החדש; העלות לא חלק מהשורה", () => {
    const plan = planSales([sale({ qty: "2.0004", total_amount: "199.995" })], ctx);
    expect(plan.rows).toEqual([{ sale_date: "2026-06-10", store_id: 1, product_id: 10, qty: 2, revenue: 200 }]);
    expect(plan.migratedSourceRows).toBe(1);
  });

  it("כל סיבת דילוג נספרת, עם הסכום שלה", () => {
    const plan = planSales(
      [
        sale({ sale_date: "1943-01-01" }),
        sale({ warehouse_id: null }),
        sale({ warehouse_id: 347540008, source: "komax-10627-2026-09-17", total_amount: "70" }),
        sale({ warehouse_id: 12, source: "" }),
        sale({ product_comax_id: "DUP" }),
        sale({ product_comax_id: "NEW" }),
        sale({ product_comax_id: "abc", source: null, warehouse_id: 3 }),
        sale({ sale_date: "2026-10-05" }),
        sale({ qty: null }),
      ],
      ctx,
    );
    expect(plan.rows).toEqual([]);
    expect(reasons(plan)).toEqual({
      date_out_of_range: 1,
      no_store: 1,
      unknown_store_code: 1,
      unknown_store_internal: 1,
      ambiguous_item_code: 1,
      product_missing: 1,
      bad_product_id: 1,
      day_owned_by_pipeline: 1,
      bad_number: 1,
    });
    expect(plan.skipped.list().find((s) => s.reason === "unknown_store_code").revenue).toBe(70);
    expect(plan.legacyRows).toBe(9);
    expect(plan.migratedSourceRows).toBe(0);
    for (const s of plan.skipped.list()) expect(SKIP_REASONS[s.reason]).toBe(s.label);
  });

  it("אותה מכירה בשורת SFTP ובשורת komax: נשארת שורת ה-SFTP, בלי חיבור", () => {
    const plan = planSales(
      [
        sale({ sale_date: "2026-09-20", warehouse_id: 1, product_comax_id: "A100", qty: "1", total_amount: "100" }),
        sale({ sale_date: "2026-09-20", warehouse_id: 3, product_comax_id: "1001", qty: "1", total_amount: "101", source: null }),
      ],
      ctx,
    );
    expect(plan.rows).toEqual([{ sale_date: "2026-09-20", store_id: 1, product_id: 10, qty: 1, revenue: 101 }]);
    expect(reasons(plan)).toEqual({ superseded_by_sftp_row: 1 });
    expect(plan.overlapDays).toBe(1);
    expect(plan.bySource).toEqual([
      { source: "(ריק: SFTP)", rows: 1, migrated: 1, skipped: 0 },
      { source: "komax-test", rows: 1, migrated: 0, skipped: 1 },
    ]);
  });

  it("סיכומי הדוח: הישן לפי מחסן וחודש, והדילוגים לפי חודש", () => {
    const plan = planSales(
      [sale(), sale({ warehouse_id: 3, product_comax_id: "B200", total_amount: "50" }), sale({ warehouse_id: 555, total_amount: "7" })],
      ctx,
    );
    expect(plan.legacyByStoreMonth.get("1|2026-06")).toEqual({ rows: 1, qty: 2, revenue: 200 });
    expect(plan.legacyByStoreMonth.get("2|2026-06").revenue).toBe(50);
    expect(plan.legacyByStoreMonth.get("unknown|2026-06").revenue).toBe(7);
    expect(plan.skippedByMonth.get("2026-06")).toEqual({ rows: 1, qty: 2, revenue: 7 });
    const summary = summarizeTargetRows(plan.rows);
    expect(summary.byMonth.get("2026-06")).toEqual({ rows: 2, qty: 4, revenue: 250 });
    expect(summary.byStoreMonth.get("2|2026-06").revenue).toBe(50);
  });
});

describe("סיכום יומי → core.sales_day_reported", () => {
  it("דוח קומקס עובר עם רווח, שורת SFTP בלי רווח, תאריכי 1899 לא עוברים, דוח קיים לא נדרס", () => {
    const plan = planReported(
      [
        { sale_date: "2026-06-10", total_revenue: "1000.005", total_profit: "300", qty: "5", source: "excel-upload" },
        { sale_date: "2026-09-20", total_revenue: "500", total_profit: "0", qty: null, source: "sftp:comax-dailysales" },
        { sale_date: "1899-12-30", total_revenue: "9", total_profit: "1", qty: "1", source: "excel-upload" },
        { sale_date: "2026-11-01", total_revenue: "70", total_profit: "7", qty: "1", source: "excel-upload" },
        { sale_date: "2026-06-12", total_revenue: null, total_profit: null, qty: null, source: null },
      ],
      new Set(["2026-11-01"]),
    );
    expect(plan.rows).toEqual([
      { sale_date: "2026-06-10", revenue: 1000.01, profit: 300, qty: 5, source_ref: "excel-upload" },
      { sale_date: "2026-09-20", revenue: 500, profit: null, qty: null, source_ref: "sftp:comax-dailysales" },
    ]);
    expect(plan.withProfit).toBe(1);
    expect(plan.withoutProfit).toBe(1);
    expect(reasons(plan)).toEqual({ date_out_of_range: 1, day_has_comax_report: 1, bad_number: 1 });
  });
});
