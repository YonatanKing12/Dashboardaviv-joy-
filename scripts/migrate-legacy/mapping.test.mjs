import { describe, expect, it } from "vitest";
import {
  SKIP_REASONS,
  SOURCE_PRIORITY,
  buildProductIndex,
  buildStoreIndex,
  checkSaleRow,
  compareBytes,
  compareSources,
  isMigratableDate,
  monthlyVsReported,
  planDaySources,
  planEmployees,
  planProducts,
  planReported,
  planSales,
  planStores,
  resolveProduct,
  resolveStore,
  sourceRank,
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
      sale({ product_comax_id: "5555", source: null, warehouse_id: 3, product_name: "", sale_date: "2026-06-11" }),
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
        sale({ warehouse_id: 347540008, source: "komax-10627-2026-09-17", total_amount: "70", sale_date: "2026-06-12" }),
        sale({ warehouse_id: 12, source: "", sale_date: "2026-06-11" }),
        sale({ product_comax_id: "DUP" }),
        sale({ product_comax_id: "NEW" }),
        sale({ product_comax_id: "abc", source: null, warehouse_id: 3, sale_date: "2026-06-11" }),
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

  it("אותה מכירה בשורת SFTP ובשורת komax: נשארת שורת ה-SFTP, בלי חיבור (היום: כי SFTP הוא המקור של היום)", () => {
    const plan = planSales(
      [
        sale({ sale_date: "2026-09-20", warehouse_id: 1, product_comax_id: "A100", qty: "1", total_amount: "100" }),
        sale({ sale_date: "2026-09-20", warehouse_id: 3, product_comax_id: "1001", qty: "1", total_amount: "101", source: null }),
      ],
      ctx,
    );
    expect(plan.rows).toEqual([{ sale_date: "2026-09-20", store_id: 1, product_id: 10, qty: 1, revenue: 101 }]);
    expect(reasons(plan)).toEqual({ superseded_by_better_source: 1 });
    expect(plan.overlapDays).toBe(0);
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

describe("מקור אחד ליום (7.1 סעיף 5)", () => {
  const ctx = { storeIndex, productIndex, pipelineDays: new Set(["2026-10-05"]) };
  const SFTP = null;
  const A = "komax-29sep2026";
  const B = "komax-6jun2026";
  const C = "komax-10627-2026-09-17";
  // שורת SFTP תקינה: מחסן פנימי 3 (= מחסן 1) ומזהה פנימי 1001 (= מוצר 10).
  const sftpSale = (over = {}) => sale({ source: SFTP, warehouse_id: 3, product_comax_id: "1001", ...over });

  it("סדר העדיפות: SFTP, אחריו 29sep, 6jun, 10627, ואחריהם כל מקור אחר", () => {
    expect(SOURCE_PRIORITY).toEqual(["", A, B, C]);
    expect([null, "  ", "", A, ` ${A} `, B, C, "komax-2jun2026", "anything"].map(sourceRank)).toEqual([0, 0, 0, 1, 1, 2, 3, 4, 4]);
    const order = ["zz", C, "komax-2jun2026", B, A, ""].sort(compareSources);
    expect(order).toEqual(["", A, B, C, "komax-2jun2026", "zz"]);
  });

  it("מקורות שאינם ברשימה מסודרים לפי בתים, כמו collate \"C\", ולא לפי סדר מילוני", () => {
    expect(compareBytes("Zbatch", "abatch")).toBeLessThan(0);
    expect("Zbatch".localeCompare("abatch")).toBeGreaterThan(0);
    expect(compareBytes("a", "ab")).toBeLessThan(0);
    expect(compareBytes("ab", "ab")).toBe(0);
    // תו מחוץ ל-BMP מול תו גבוה בתוך ה-BMP: סדר UTF-8 שונה מסדר יחידות UTF-16 של JavaScript.
    expect(compareBytes("\u{1F600}", "\uFFFD")).toBeGreaterThan(0);
    expect("\u{1F600}" < "\uFFFD").toBe(true);
    expect(["abatch", "Zbatch", "komax-x"].sort(compareSources)).toEqual(["Zbatch", "abatch", "komax-x"]);
  });

  it("מכל יום עובר מקור אחד בלבד, גם כשהמוצרים והמחסנים של האצוות שונים", () => {
    const plan = planSales(
      [
        sale({ sale_date: "2026-07-01", source: A, total_amount: "100" }),
        sale({ sale_date: "2026-07-01", source: B, warehouse_id: 3, product_comax_id: "B200", total_amount: "40" }),
        sale({ sale_date: "2026-07-01", source: C, warehouse_id: 9, total_amount: "30" }),
        sale({ sale_date: "2026-07-02", source: B, total_amount: "50" }),
        sale({ sale_date: "2026-07-02", source: C, warehouse_id: 3, total_amount: "60" }),
        sftpSale({ sale_date: "2026-07-03", total_amount: "70" }),
        sale({ sale_date: "2026-07-03", source: A, product_comax_id: "B200", total_amount: "80" }),
        sale({ sale_date: "2026-07-04", source: C, total_amount: "90" }),
      ],
      ctx,
    );
    expect(plan.rows).toEqual([
      { sale_date: "2026-07-01", store_id: 1, product_id: 10, qty: 2, revenue: 100 },
      { sale_date: "2026-07-02", store_id: 1, product_id: 10, qty: 2, revenue: 50 },
      { sale_date: "2026-07-03", store_id: 1, product_id: 10, qty: 2, revenue: 70 },
      { sale_date: "2026-07-04", store_id: 1, product_id: 10, qty: 2, revenue: 90 },
    ]);
    expect(reasons(plan)).toEqual({ superseded_by_better_source: 4 });
    expect(plan.skipped.list()[0]).toMatchObject({ reason: "superseded_by_better_source", rows: 4, qty: 8, revenue: 210 });
    expect(plan.skippedByMonth.get("2026-07")).toEqual({ rows: 4, qty: 8, revenue: 210 });
    expect(plan.daysMultiSource).toBe(3);
    expect(plan.sourceDays).toEqual([
      { source: "(ריק: SFTP)", days_won: 1, days_lost: 0 },
      { source: A, days_won: 1, days_lost: 1 },
      { source: B, days_won: 1, days_lost: 1 },
      { source: C, days_won: 1, days_lost: 2 },
    ]);
    expect(plan.bySource.find((s) => s.source === C)).toEqual({ source: C, rows: 3, migrated: 1, skipped: 2 });
    expect(plan.overlapDays).toBe(0);
  });

  it("מקור שאינו ברשימה מפסיד לכל מקור רשום; בין שניים כאלה מכריע סדר הבתים; רווחים סביב השם לא נחשבים", () => {
    const plan = planSales(
      [
        sale({ sale_date: "2026-07-01", source: "komax-2jun2026", total_amount: "1" }),
        sale({ sale_date: "2026-07-01", source: C, total_amount: "2", warehouse_id: 3 }),
        sale({ sale_date: "2026-07-02", source: "abatch", total_amount: "3" }),
        sale({ sale_date: "2026-07-02", source: "Zbatch", total_amount: "4", warehouse_id: 3 }),
        sale({ sale_date: "2026-07-03", source: ` ${A} `, total_amount: "5" }),
        sale({ sale_date: "2026-07-03", source: A, total_amount: "6", warehouse_id: 3 }),
      ],
      ctx,
    );
    expect(plan.rows.map((r) => [r.sale_date, r.revenue])).toEqual([
      ["2026-07-01", 2],
      ["2026-07-02", 4],
      ["2026-07-03", 5],
      ["2026-07-03", 6],
    ]);
    expect(reasons(plan)).toEqual({ superseded_by_better_source: 2 });
    expect(plan.daysMultiSource).toBe(2);
    expect(plan.sourceDays.map((s) => s.source)).toEqual([A, C, "Zbatch", "abatch", "komax-2jun2026"]);
  });

  it("התוצאה לא תלויה בסדר השורות", () => {
    const rows = [
      sale({ sale_date: "2026-07-01", source: "abatch", total_amount: "1" }),
      sale({ sale_date: "2026-07-01", source: "Zbatch", total_amount: "2" }),
      sale({ sale_date: "2026-07-01", source: "komax-x", total_amount: "3" }),
      sale({ sale_date: "2026-07-02", source: C, total_amount: "4" }),
      sale({ sale_date: "2026-07-02", source: B, total_amount: "5" }),
      sftpSale({ sale_date: "2026-07-03", total_amount: "6" }),
      sale({ sale_date: "2026-07-03", source: A, total_amount: "7" }),
    ];
    const forward = planSales(rows, ctx);
    const backward = planSales([...rows].reverse(), ctx);
    const byDate = (plan) => [...plan.rows].sort((x, y) => compareBytes(x.sale_date, y.sale_date));
    expect(byDate(forward).map((r) => r.revenue)).toEqual([2, 5, 6]);
    expect(byDate(backward)).toEqual(byDate(forward));
    expect(backward.sourceDays).toEqual(forward.sourceDays);
    expect([...planDaySources([...rows].reverse()).winners].sort()).toEqual([...planDaySources(rows).winners].sort());
  });

  it("היום נקבע לפני זיהוי מחסן ומוצר: יום שהאצווה העדיפה שלו כולה נפסלה נשאר ריק", () => {
    const plan = planSales(
      [
        sale({ sale_date: "2026-07-01", source: A, warehouse_id: 347540008, total_amount: "100" }),
        sale({ sale_date: "2026-07-01", source: A, warehouse_id: null, total_amount: "10" }),
        sale({ sale_date: "2026-07-01", source: B, total_amount: "100" }),
        sftpSale({ sale_date: "2026-07-02", product_comax_id: "abc" }),
        sale({ sale_date: "2026-07-02", source: A }),
        // יום ששייך לצינור: המקור של היום עדיין נבחר קודם, והשורה שלו מדולגת כ"יום של הצינור".
        sale({ sale_date: "2026-10-05", source: A }),
        sale({ sale_date: "2026-10-05", source: B }),
      ],
      ctx,
    );
    expect(plan.rows).toEqual([]);
    expect(reasons(plan)).toEqual({
      superseded_by_better_source: 3,
      unknown_store_code: 1,
      no_store: 1,
      bad_product_id: 1,
      day_owned_by_pipeline: 1,
    });
  });

  it("תאריך לא תקין קודם לכלל: השורה מדולגת בגלל התאריך, ולא משתתפת בבחירת המקור", () => {
    const rows = [
      sale({ sale_date: "1899-12-30", source: B }),
      sftpSale({ sale_date: "1899-12-30" }),
      sale({ sale_date: null, source: C }),
      sale({ sale_date: "2026-07-01", source: C }),
    ];
    const days = planDaySources(rows);
    expect([...days.winners]).toEqual([["2026-07-01", C]]);
    expect(days.daysMultiSource).toBe(0);
    expect(days.sourceDays).toEqual([{ source: C, days_won: 1, days_lost: 0 }]);
    const plan = planSales(rows, ctx);
    expect(reasons(plan)).toEqual({ date_out_of_range: 3 });
    expect(plan.rows).toHaveLength(1);
  });

  it("checkSaleRow: הסדר הוא תאריך, מקור, ואז שאר הבדיקות; בלי מפת הימים הכלל לא מופעל", () => {
    const winners = new Map([["2026-06-10", A]]);
    expect(checkSaleRow(sale({ sale_date: "1899-12-30", source: B }), storeIndex, winners).skip).toBe("date_out_of_range");
    expect(checkSaleRow(sale({ source: B, warehouse_id: null, qty: "abc" }), storeIndex, winners)).toEqual({
      skip: "superseded_by_better_source",
      qty: 0,
      revenue: 200,
    });
    expect(checkSaleRow(sale({ source: A, warehouse_id: null }), storeIndex, winners).skip).toBe("no_store");
    expect(checkSaleRow(sale({ source: ` ${A}` }), storeIndex, winners).ok.storeId).toBe(1);
    expect(checkSaleRow(sale({ source: B }), storeIndex).ok.storeId).toBe(1);
  });

  it("מוצר נוצר רק לשורה ששרדה את הכלל: מוצר שרק אצווה שנדחתה צריכה לא נוצר", () => {
    const sales = [
      sale({ sale_date: "2026-07-01", source: A, product_comax_id: "WIN1", product_name: "של המקור שעבר" }),
      sale({ sale_date: "2026-07-01", source: B, product_comax_id: "LOSE1", product_name: "של המקור שנדחה" }),
      // המקור העדיף של היום כולו במחסן לא מזוהה: אף אחת משתי האצוות לא יוצרת מוצר.
      sale({ sale_date: "2026-07-02", source: A, product_comax_id: "JUNK1", warehouse_id: 347540008 }),
      sale({ sale_date: "2026-07-02", source: B, product_comax_id: "LOSE2" }),
      // מוצר שנדחה ביום אחד ועבר ביום אחר נוצר, והשם נלקח רק מהשורה שעברה.
      sale({ sale_date: "2026-07-03", source: B, product_comax_id: "BOTH", product_name: "שם מהשורה שעברה" }),
      sale({ sale_date: "2026-07-04", source: B, product_comax_id: "BOTH", product_name: "שם מהשורה שנדחתה" }),
      sale({ sale_date: "2026-07-04", source: A, product_comax_id: "A100" }),
      // שורת SFTP דוחה את שורת ה-komax של אותו יום, והמוצר שלה נוצר לפי מזהה פנימי.
      sale({ sale_date: "2026-07-05", source: null, warehouse_id: 3, product_comax_id: "7777", product_name: "מה-SFTP" }),
      sale({ sale_date: "2026-07-05", source: A, product_comax_id: "LOSE3" }),
    ];
    const legacyProducts = [{ comax_id: "LOSE1", name: "בקטלוג הישן" }, { comax_id: "WIN1", name: "בקטלוג הישן" }];
    const plan = planProducts(sales, legacyProducts, storeIndex, productIndex);
    expect(plan.inserts).toEqual([
      { comax_item_id: null, item_code: "WIN1", name: "של המקור שעבר" },
      { comax_item_id: null, item_code: "BOTH", name: "שם מהשורה שעברה" },
      { comax_item_id: 7777, item_code: null, name: "מה-SFTP" },
    ]);
    expect(plan.classification).toEqual({ matchedByCode: 0, matchedByInternalId: 0, createdFromSales: 1 });
    expect(reasons(plan)).toEqual({ product_no_sales_unknown_space: 1 });
  });
});

describe("אימות חודשי מול daily_sales (לעיון בלבד)", () => {
  it("לכל חודש: המחזור שעבר, המדווח, ההפרש וההפרש באחוזים", () => {
    const newByMonth = new Map([
      ["2026-06", { revenue: 250.5 }],
      ["2026-07", { revenue: 110 }],
      ["2026-08", { revenue: 10.004 }],
    ]);
    const daily = [
      { sale_date: "2026-06-10", total_revenue: "1000.00" },
      { sale_date: "2026-06-11", total_revenue: "0.50" },
      { sale_date: "2026-08-01", total_revenue: "NaN" },
      { sale_date: "2026-08-02", total_revenue: "0" },
      { sale_date: "2026-09-01", total_revenue: "700" },
      { sale_date: "1899-12-30", total_revenue: "9" },
      { sale_date: null, total_revenue: "9" },
    ];
    expect(monthlyVsReported(newByMonth, daily)).toEqual([
      { month: "2026-06", new_revenue: 250.5, reported_revenue: 1000.5, diff: -750, diff_pct: -74.96 },
      { month: "2026-07", new_revenue: 110, reported_revenue: null, diff: null, diff_pct: null },
      { month: "2026-08", new_revenue: 10, reported_revenue: 0, diff: 10, diff_pct: null },
      { month: "2026-09", new_revenue: 0, reported_revenue: 700, diff: -700, diff_pct: -100 },
    ]);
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
