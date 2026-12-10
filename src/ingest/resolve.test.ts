import { describe, expect, it } from "vitest";
import { parseFtpEnv, EnvError } from "@/lib/env";
import {
  COST_GUARD_MIN_COMPARABLE,
  massCostChange,
  pickUnitCost,
  planEmployeeUpserts,
  planProductUpserts,
  planStoreUpserts,
  planSupplierUpserts,
  receiptCosts,
  resolveDailySales,
  resolveLastPurchaseCosts,
  resolveProductSuppliers,
  resolveReceipts,
  resolveSaleLines,
  resolveStockSnapshot,
  resolveSupplierReturns,
  resolveTransfers,
  returnMovements,
  snapshotDate,
  unitCostsOn,
  unknownItemIds,
  type ProductCostRow,
} from "./resolve";
import type {
  DailyBuyRow,
  DailySaleRow,
  KupaHeaderRow,
  KupaLineRow,
  PriceListItemRow,
  ProductSupplierRow,
  ReceiptDocCore,
  ReceiptLineRow,
  StockBalanceRow,
  SupplierReturnHeaderRow,
  SupplierReturnLineRow,
  SupplierRow,
  TransferHeaderRow,
  TransferLineRow,
  UnitCost,
} from "./types";

const DATE = "2026-11-08";
// מספר פנימי מ-Store.txt → מזהה במסד. המספר 4 קיים רק ב-Snif.txt, ולכן אינו כאן.
const storeIds = new Map([
  [3, 10],
  [12, 11],
]);
const productIds = new Map([
  [1001, 100],
  [1002, 101],
]);
const employeeIds = new Map([[501, 50]]);
const noCosts = new Map<number, UnitCost>();
const sale = (lineNo: number, store: number, item: number, qty: number, revenue: number, saleDate = DATE): DailySaleRow => ({
  lineNo,
  comaxStoreId: store,
  saleDate,
  comaxItemId: item,
  qty,
  revenue,
});

describe("resolveDailySales", () => {
  it("מתרגם מחסן ופריט, ומסכם שורות של אותו מחסן ופריט עם הסימן", () => {
    const { rows, issues } = resolveDailySales(
      [sale(1, 3, 1001, 1, 180), sale(2, 3, 1001, 2, 360.1), sale(3, 3, 1001, -1, -180), sale(4, 12, 1002, 1, 70)],
      { fileDate: DATE, storeIds, productIds, unitCosts: noCosts },
    );
    expect(issues).toEqual([]);
    expect(rows).toEqual([
      { sale_date: DATE, store_id: 10, product_id: 100, qty: 2, revenue: 360.1, cost: null, cost_kind: null },
      { sale_date: DATE, store_id: 11, product_id: 101, qty: 1, revenue: 70, cost: null, cost_kind: null },
    ]);
  });

  it("מחסן לא מוכר: השורה נדחית כשגיאה ולא נכתבת לאף מחסן אחר", () => {
    const { rows, issues } = resolveDailySales([sale(1, 4, 1001, 1, 500), sale(2, 3, 1001, 1, 180)], {
      fileDate: DATE,
      storeIds,
      productIds,
      unitCosts: noCosts,
    });
    expect(rows).toEqual([expect.objectContaining({ store_id: 10, revenue: 180 })]);
    expect(issues).toEqual([{ lineNo: 1, severity: "rejected", reason: expect.stringContaining("מחסן לא מוכר") }]);
  });

  it("בלי עלות ידועה העלות ריקה, לא אפס; עם עלות היא כמות כפול עלות יחידה", () => {
    const unitCosts = new Map<number, UnitCost>([[100, { unitCost: 120.5, kind: "moving_avg" }]]);
    const { rows } = resolveDailySales([sale(1, 3, 1001, 2, 360), sale(2, 3, 1002, 1, 70)], {
      fileDate: DATE,
      storeIds,
      productIds,
      unitCosts,
    });
    expect(rows[0]).toMatchObject({ cost: 241, cost_kind: "moving_avg" });
    expect(rows[1]).toMatchObject({ cost: null, cost_kind: null });
  });

  it("שורה מתאריך אחר ופריט לא רשום נדחים", () => {
    const { rows, issues } = resolveDailySales([sale(1, 3, 1001, 1, 180, "2026-11-07"), sale(2, 3, 9999, 1, 50)], {
      fileDate: DATE,
      storeIds,
      productIds,
      unitCosts: noCosts,
    });
    expect(rows).toEqual([]);
    expect(issues.map((i) => i.lineNo)).toEqual([1, 2]);
    expect(unknownItemIds([sale(1, 3, 9999, 1, 1), sale(2, 3, 1001, 1, 1), sale(3, 3, 9999, 1, 1)], productIds)).toEqual([9999]);
  });
});

describe("resolveSaleLines", () => {
  const header = (lineNo: number, docId: number, store: number, agent: number | null, saleDate = DATE): KupaHeaderRow => ({
    lineNo,
    docId,
    comaxStoreId: store,
    saleDate,
    netAmount: 1,
    comaxAgentId: agent,
  });
  const line = (lineNo: number, lineId: number, docId: number, item: number, qty: number, revenue: number): KupaLineRow => ({
    lineNo,
    lineId,
    docId,
    comaxItemId: item,
    qty,
    revenue,
    discountPct: 0,
    listPrice: revenue,
  });
  const ctx = { fileDate: DATE, storeIds, productIds, employeeIds, unitCosts: noCosts };

  it("משייך שורה למחסן ולסוכן של המסמך שלה, כולל החזרה", () => {
    const { rows, headerIssues, lineIssues } = resolveSaleLines(
      [header(1, 70001, 3, 501)],
      [line(1, 1, 70001, 1001, 1, 180), line(2, 2, 70001, 1002, -1, -70)],
      ctx,
    );
    expect(headerIssues).toEqual([]);
    expect(lineIssues).toEqual([]);
    expect(rows).toEqual([
      expect.objectContaining({ comax_doc_id: 70001, comax_line_id: 1, store_id: 10, product_id: 100, employee_id: 50, qty: 1, revenue: 180, cost: null }),
      expect.objectContaining({ comax_line_id: 2, product_id: 101, qty: -1, revenue: -70 }),
    ]);
  });

  it("מסמך ממחסן לא מוכר: המסמך וכל שורותיו נדחים, ולא נכתבים לשום מחסן", () => {
    const { rows, headerIssues, lineIssues } = resolveSaleLines(
      [header(1, 70001, 4, 501), header(2, 70002, 12, 501)],
      [line(1, 1, 70001, 1001, 1, 180), line(2, 1, 70002, 1001, 1, 180)],
      ctx,
    );
    expect(rows.map((r) => [r.comax_doc_id, r.store_id])).toEqual([[70002, 11]]);
    expect(headerIssues).toEqual([{ lineNo: 1, severity: "rejected", reason: expect.stringContaining("מחסן לא מוכר") }]);
    expect(lineIssues).toEqual([{ lineNo: 1, severity: "rejected", reason: expect.stringContaining("מחסן לא מוכר") }]);
  });

  it("סוכן לא רשום: השורה נכתבת בלי סוכן, עם אזהרה", () => {
    const { rows, headerIssues } = resolveSaleLines([header(1, 70001, 3, 777)], [line(1, 1, 70001, 1001, 1, 180)], ctx);
    expect(rows[0]?.employee_id).toBeNull();
    expect(headerIssues[0]?.severity).toBe("warning");
  });

  it("שורה בלי מסמך, ומסמך מתאריך אחר, נדחים", () => {
    const { rows, lineIssues } = resolveSaleLines(
      [header(1, 70001, 3, 501, "2026-11-07")],
      [line(1, 1, 70001, 1001, 1, 180), line(2, 1, 79999, 1001, 1, 180)],
      ctx,
    );
    expect(rows).toEqual([]);
    expect(lineIssues).toHaveLength(2);
    expect(lineIssues[1]?.reason).toContain("אינו בקובץ הכותרות");
  });
});

describe("עלות יחידה (כמו core.unit_cost_on)", () => {
  const c = (kind: ProductCostRow["kind"], validFrom: string, unitCost: number, productId = 100): ProductCostRow => ({
    productId,
    kind,
    validFrom,
    unitCost,
  });

  it("ממוצע נע גובר על קנייה אחרונה, גם אם הוא ישן יותר", () => {
    expect(pickUnitCost([c("last_purchase", "2026-11-01", 90), c("moving_avg", "2026-10-01", 80)], DATE)).toEqual({ unitCost: 80, kind: "moving_avg" });
  });

  it("בתוך אותו סוג: המחיר האחרון שבתוקף ביום המכירה; מחיר עתידי לא נלקח", () => {
    expect(pickUnitCost([c("moving_avg", "2026-10-01", 80), c("moving_avg", "2026-11-05", 85), c("moving_avg", "2026-11-09", 99)], DATE)).toEqual({
      unitCost: 85,
      kind: "moving_avg",
    });
  });

  it("אין עלות: null, ומוצר בלי עלות לא נכנס למפה", () => {
    expect(pickUnitCost([c("moving_avg", "2026-12-01", 80)], DATE)).toBeNull();
    const map = unitCostsOn([c("supplier_list", "2026-01-01", 50, 100), c("moving_avg", "2026-12-01", 80, 101)], DATE);
    expect([...map.entries()]).toEqual([[100, { unitCost: 50, kind: "supplier_list" }]]);
  });
});

describe("massCostChange: שינוי גורף במחירון העלות", () => {
  const n = COST_GUARD_MIN_COMPARABLE;
  const rows = (count: number, cost: (i: number) => number) =>
    Array.from({ length: count }, (_, i) => ({ product_id: i + 1, unit_cost: cost(i) }));
  const previous = (count: number, kind: "last_purchase" | "moving_avg" = "last_purchase") =>
    new Map(Array.from({ length: count }, (_, i) => [i + 1, { unitCost: 100, kind }] as const));

  it("טעינה ראשונה (אין עלות רשומה) ושינוי של מעט פריטים אינם נדחים", () => {
    expect(massCostChange(rows(n, () => 55), new Map())).toEqual({ comparable: 0, changed: 0, refuse: false });
    expect(massCostChange(rows(n, (i) => (i < 30 ? 120 : 100)), previous(n))).toEqual({ comparable: n, changed: 30, refuse: false });
  });

  it("בדיוק חצי אינו נדחה; יותר מחצי נדחה", () => {
    expect(massCostChange(rows(n, (i) => (i < n / 2 ? 120 : 100)), previous(n)).refuse).toBe(false);
    expect(massCostChange(rows(n, (i) => (i <= n / 2 ? 120 : 100)), previous(n)).refuse).toBe(true);
  });

  it("מעט מדי פריטים להשוואה: לא מסיקים דבר", () => {
    expect(massCostChange(rows(n - 1, () => 120), previous(n - 1))).toEqual({ comparable: n - 1, changed: n - 1, refuse: false });
  });

  it("הפרש עיגול אינו שינוי, ועלות מסוג אחר אינה נכנסת להשוואה", () => {
    expect(massCostChange(rows(n, () => 100.00004), previous(n)).changed).toBe(0);
    expect(massCostChange(rows(n, () => 120), previous(n, "moving_avg"))).toEqual({ comparable: 0, changed: 0, refuse: false });
  });
});

describe("resolveLastPurchaseCosts (מחירון \"קנייה אחרונה\")", () => {
  const price = (lineNo: number, item: number, value: number, priceDate = DATE): PriceListItemRow => ({
    lineNo,
    listId: 5,
    comaxItemId: item,
    priceDate,
    price: value,
  });

  it("מתרגם פריט למוצר ומעגל לארבע ספרות", () => {
    const result = resolveLastPurchaseCosts([price(1, 1001, 112.5), price(2, 1002, 39.123456)], { fileDate: DATE, productIds });
    expect(result).toEqual({
      rows: [
        { product_id: 100, unit_cost: 112.5 },
        { product_id: 101, unit_cost: 39.1235 },
      ],
      issues: [],
      zeroPrices: 0,
      unknownItems: 0,
    });
  });

  it("מחיר אפס אינו עלות: נספר ולא נכתב, ואינו שגיאה", () => {
    const result = resolveLastPurchaseCosts([price(1, 1001, 0), price(2, 1002, 40)], { fileDate: DATE, productIds });
    expect(result.rows).toEqual([{ product_id: 101, unit_cost: 40 }]);
    expect(result).toMatchObject({ issues: [], zeroPrices: 1 });
  });

  it("פריט שאינו במוצרים: לא נכתב, ואזהרה אחת לכל הקובץ", () => {
    const result = resolveLastPurchaseCosts([price(1, 7001, 10), price(2, 7002, 11), price(3, 1001, 12)], { fileDate: DATE, productIds });
    expect(result.rows).toEqual([{ product_id: 100, unit_cost: 12 }]);
    expect(result.unknownItems).toBe(2);
    expect(result.issues).toMatchObject([{ lineNo: null, severity: "warning" }]);
    expect(result.issues[0]?.reason).toContain("7001, 7002");
  });

  it("שורה שהתאריך שלה אינו תאריך הקובץ נדחית", () => {
    const result = resolveLastPurchaseCosts([price(1, 1001, 10, "2026-11-07"), price(2, 1002, 11)], { fileDate: DATE, productIds });
    expect(result.rows).toEqual([{ product_id: 101, unit_cost: 11 }]);
    expect(result.issues).toMatchObject([{ lineNo: 1, severity: "rejected" }]);
  });

  it("רשימה ריקה: אין שורות ואין בעיות", () => {
    expect(resolveLastPurchaseCosts([], { fileDate: DATE, productIds })).toEqual({ rows: [], issues: [], zeroPrices: 0, unknownItems: 0 });
  });
});

describe("receiptCosts (עלות מתעודות הכניסה)", () => {
  const doc = (id: number, kind: ReceiptDocCore["kind"], lines: ReceiptDocCore["lines"]): ReceiptDocCore => ({
    comax_doc_type: kind === "receipt" ? "270" : "hechzer_spk",
    comax_doc_id: id,
    doc_number: String(id),
    kind,
    supplier_id: 1,
    store_id: 10,
    received_on: DATE,
    total_cost: 0,
    lines,
  });

  it("לכל מוצר העלות שבשורה האחרונה: לפי מזהה התעודה, ואחריו מספר השורה", () => {
    const costs = receiptCosts([
      doc(152720, "receipt", [{ line_no: 1, product_id: 101, qty: 5, unit_cost: 40 }]),
      doc(152714, "receipt", [
        { line_no: 2, product_id: 100, qty: 1, unit_cost: 66 },
        { line_no: 1, product_id: 100, qty: 12, unit_cost: 65 },
        { line_no: 3, product_id: 101, qty: 2, unit_cost: 40.5 },
      ]),
    ]);
    expect(costs).toEqual([
      { product_id: 100, unit_cost: 66 },
      { product_id: 101, unit_cost: 40 },
    ]);
  });

  it("החזרה לספק ושורה בעלות אפס אינן קובעות עלות", () => {
    const costs = receiptCosts([
      doc(1, "receipt", [
        { line_no: 1, product_id: 100, qty: 1, unit_cost: 65 },
        { line_no: 2, product_id: 100, qty: 1, unit_cost: 0 },
        { line_no: 3, product_id: 101, qty: 1, unit_cost: 0 },
      ]),
      doc(2, "supplier_return", [{ line_no: 1, product_id: 101, qty: 1, unit_cost: 30 }]),
    ]);
    expect(costs).toEqual([{ product_id: 100, unit_cost: 65 }]);
    expect(receiptCosts([])).toEqual([]);
  });
});

describe("planStoreUpserts", () => {
  const row = (lineNo: number, comaxStoreId: number, comaxCode: number, name = "סניף") => ({ lineNo, comaxStoreId, comaxCode, name });

  it("מחסן חדש נוצר, ולמחסן קיים בלי מספר פנימי המספר מושלם", () => {
    const plan = planStoreUpserts([row(1, 3, 1), row(2, 12, 5)], [{ id: 10, comaxCode: 1, comaxStoreId: null }]);
    expect(plan.issues).toEqual([]);
    expect(plan.upserts).toEqual([
      { comax_code: 1, comax_store_id: 3, name: "סניף" },
      { comax_code: 5, comax_store_id: 12, name: "סניף" },
    ]);
  });

  it("מיפוי קיים אינו משתנה: קובץ שסותר אותו נדחה", () => {
    const existing = [
      { id: 10, comaxCode: 1, comaxStoreId: 3 },
      { id: 11, comaxCode: 5, comaxStoreId: 12 },
    ];
    const plan = planStoreUpserts([row(1, 4, 1), row(2, 3, 2), row(3, 12, 5)], existing);
    expect(plan.upserts).toEqual([{ comax_code: 5, comax_store_id: 12, name: "סניף" }]);
    expect(plan.issues.map((i) => [i.lineNo, i.severity])).toEqual([
      [1, "rejected"],
      [2, "rejected"],
    ]);
  });
});

describe("planEmployeeUpserts", () => {
  const agent = (lineNo: number, comaxAgentId: number, comaxAgentCode: string | null, fullName = "עובד") => ({
    lineNo,
    comaxAgentId,
    comaxAgentCode,
    fullName,
  });

  it("עובד שהועבר מהמסד הישן לפי מספר מוצג מקבל את המזהה הפנימי; חדש נוצר; מקושר בלי שינוי לא נכתב", () => {
    const plan = planEmployeeUpserts(
      [agent(1, 501, "45"), agent(2, 502, "26"), agent(3, 503, "7")],
      [
        { id: 50, comaxAgentId: null, comaxAgentCode: "45" },
        { id: 51, comaxAgentId: 503, comaxAgentCode: "7" },
      ],
    );
    expect(plan.links).toEqual([{ id: 50, comax_agent_id: 501, comax_agent_code: "45" }]);
    expect(plan.inserts).toEqual([{ comax_agent_id: 502, comax_agent_code: "26", full_name: "עובד" }]);
    expect(plan.issues).toEqual([]);
  });

  it("מספר מוצג שתפוס אצל עובד אחר לא נלקח ממנו", () => {
    const plan = planEmployeeUpserts(
      [agent(1, 504, "45"), agent(2, 505, "9"), agent(3, 506, "9")],
      [{ id: 50, comaxAgentId: 501, comaxAgentCode: "45" }],
    );
    expect(plan.inserts).toEqual([
      { comax_agent_id: 504, comax_agent_code: null, full_name: "עובד" },
      { comax_agent_id: 505, comax_agent_code: "9", full_name: "עובד" },
      { comax_agent_id: 506, comax_agent_code: null, full_name: "עובד" },
    ]);
    expect(plan.issues.map((i) => i.severity)).toEqual(["warning", "warning"]);
  });
});

describe("planProductUpserts", () => {
  const p = (comaxItemId: number, itemCode: string | null, departmentId: number | null, groupId: number | null) => ({
    lineNo: comaxItemId,
    comaxItemId,
    itemCode,
    name: `מוצר לדוגמה ${comaxItemId}`,
    departmentId,
    groupId,
  });

  it("מפריד פריט חשבונאי, ומשאיר ריקה מחלקה או קבוצה שאינן רשומות, עם אזהרה אחת לכל ערך", () => {
    const plan = planProductUpserts([p(1, "111", 2, 147), p(2, "777777777", null, null), p(3, "333", 99, 147), p(4, "444", 99, 500)], {
      departments: new Set([2]),
      groups: new Set([147]),
    });
    expect(plan.pseudo.map((r) => r.comax_item_id)).toEqual([2]);
    expect(plan.regular.map((r) => [r.comax_item_id, r.department_id, r.group_id])).toEqual([
      [1, 2, 147],
      [3, null, 147],
      [4, null, null],
    ]);
    expect(plan.issues).toHaveLength(2);
    expect(plan.issues[0]?.reason).toContain("2 פריטים");
  });
});

describe("snapshotDate: לאיזה יום שייכת תמונת המלאי", () => {
  const FILE = "2026-11-01";

  it("היום שבו הקובץ נכתב בשרת, לפי שעון ישראל", () => {
    // 20:00 UTC = 22:00 בישראל בחורף: אותו יום
    expect(snapshotDate(FILE, new Date("2026-11-08T20:00:00Z"), DATE)).toEqual({ ok: true, date: "2026-11-08" });
    // 22:30 UTC כבר אחרי חצות בישראל
    expect(snapshotDate(FILE, new Date("2026-11-07T22:30:00Z"), DATE)).toEqual({ ok: true, date: "2026-11-08" });
    // הקובץ נכתב אתמול והריצה היום: התמונה של אתמול, לא של היום
    expect(snapshotDate(FILE, new Date("2026-11-06T20:00:00Z"), DATE)).toEqual({ ok: true, date: "2026-11-06" });
  });

  it("בלי מועד כתיבה לא מנחשים יום", () => {
    expect(snapshotDate(FILE, null, DATE)).toEqual({ ok: false, reason: expect.stringContaining("לא דיווח") });
    expect(snapshotDate(FILE, new Date(Number.NaN), DATE).ok).toBe(false);
  });

  it("קובץ של חודש שעבר שנכתב אחרי שהחודש נגמר, או לפני שהתחיל, אינו מתוארך", () => {
    expect(snapshotDate("2026-10-01", new Date("2026-11-08T20:00:00Z"), DATE)).toEqual({
      ok: false,
      reason: expect.stringContaining("2026-10"),
    });
    expect(snapshotDate(FILE, new Date("2026-10-31T20:00:00Z"), DATE).ok).toBe(false);
    // היום האחרון של החודש עדיין בתוכו
    expect(snapshotDate("2026-10-01", new Date("2026-10-31T20:00:00Z"), DATE)).toEqual({ ok: true, date: "2026-10-31" });
  });

  it("מועד כתיבה עתידי נדחה", () => {
    expect(snapshotDate(FILE, new Date("2026-11-20T10:00:00Z"), DATE).ok).toBe(false);
    expect(snapshotDate(FILE, new Date("2026-11-09T10:00:00Z"), DATE).ok).toBe(true); // עד יום אחד קדימה
  });
});

describe("resolveStockSnapshot", () => {
  const bal = (lineNo: number, item: number, store: number, qty: number, month = 11, year = 2026): StockBalanceRow => ({
    lineNo,
    comaxItemId: item,
    comaxStoreId: store,
    year,
    month,
    qty,
  });
  const ctx = { stockDate: "2026-11-08", fileDate: "2026-11-01", storeIds, productIds };

  it("מתרגם מחסן ופריט, שומר סימן, ומשאיר עלות ושווי ריקים", () => {
    const { rows, issues, zeroRows } = resolveStockSnapshot([bal(1, 1001, 3, 4), bal(2, 1002, 12, -2), bal(3, 1001, 12, 1.5)], ctx);
    expect(issues).toEqual([]);
    expect(zeroRows).toBe(0);
    expect(rows).toEqual([
      { stock_date: "2026-11-08", store_id: 10, product_id: 100, qty: 4, unit_cost: null, stock_value: null },
      { stock_date: "2026-11-08", store_id: 11, product_id: 101, qty: -2, unit_cost: null, stock_value: null },
      { stock_date: "2026-11-08", store_id: 11, product_id: 100, qty: 1.5, unit_cost: null, stock_value: null },
    ]);
  });

  it("יתרה אפס אינה נכתבת ואינה שגיאה, גם כשהמחסן שלה אינו מוכר", () => {
    const { rows, issues, zeroRows } = resolveStockSnapshot([bal(1, 1001, 3, 0), bal(2, 1002, 99, 0), bal(3, 1002, 3, 1)], ctx);
    expect(rows).toHaveLength(1);
    expect(issues).toEqual([]);
    expect(zeroRows).toBe(2);
  });

  it("מחסן לא מוכר, פריט לא מוכר וחודש שאינו החודש של הקובץ נדחים; המחסן לעולם לא מוחלף באחר", () => {
    const { rows, issues } = resolveStockSnapshot(
      [bal(1, 1001, 4, 5), bal(2, 9999, 3, 5), bal(3, 1001, 3, 5, 10), bal(4, 1001, 3, 5, 11, 2025), bal(5, 1002, 3, 2)],
      ctx,
    );
    expect(rows.map((r) => [r.store_id, r.product_id, r.qty])).toEqual([[10, 101, 2]]);
    expect(issues.map((i) => [i.lineNo, i.severity])).toEqual([
      [1, "rejected"],
      [2, "rejected"],
      [3, "rejected"],
      [4, "rejected"],
    ]);
    expect(issues[0]?.reason).toContain("מחסן לא מוכר");
    expect(issues[2]?.reason).toContain("10/2026");
  });

  it("שני מזהי קומקס שמתורגמים לאותו מחסן ומוצר: השורה השנייה נדחית ולא מסוכמת", () => {
    const merged = new Map([...productIds, [1009, 100]]);
    const { rows, issues } = resolveStockSnapshot([bal(1, 1001, 3, 4), bal(2, 1009, 3, 6)], { ...ctx, productIds: merged });
    expect(rows.map((r) => r.qty)).toEqual([4]);
    expect(issues).toEqual([{ lineNo: 2, severity: "rejected", reason: expect.stringContaining("פעמיים") }]);
  });

  it("קובץ בלי אף שורה מחזיר רשימה ריקה", () => {
    expect(resolveStockSnapshot([], ctx)).toEqual({ rows: [], issues: [], zeroRows: 0 });
  });
});

describe("planSupplierUpserts", () => {
  const sup = (lineNo: number, internalId: number, code: number, name: string): SupplierRow => ({
    lineNo,
    comaxSupplierId: internalId,
    comaxCode: code,
    name,
  });

  it("ספק חדש נכתב עם שלוש העמודות שמגיעות מהקובץ בלבד", () => {
    const plan = planSupplierUpserts([sup(1, 151, 10031, "ספק א"), sup(2, 204, 10058, "ספק ב")], []);
    expect(plan.issues).toEqual([]);
    expect(plan.upserts).toEqual([
      { comax_code: 10031, comax_supplier_id: 151, name: "ספק א" },
      { comax_code: 10058, comax_supplier_id: 204, name: "ספק ב" },
    ]);
  });

  it("ספק קיים לפי המספר המוצג: מזהה פנימי חסר מושלם, ושם מתעדכן", () => {
    const plan = planSupplierUpserts(
      [sup(1, 151, 10031, "ספק א בשם חדש"), sup(2, 204, 10058, "ספק ב")],
      [
        { id: 1, comaxCode: 10031, comaxSupplierId: 151 },
        { id: 2, comaxCode: 10058, comaxSupplierId: null },
      ],
    );
    expect(plan.issues).toEqual([]);
    expect(plan.upserts.map((u) => [u.comax_code, u.comax_supplier_id])).toEqual([
      [10031, 151],
      [10058, 204],
    ]);
  });

  it("מיפוי שסותר את הרשום נדחה ולא משתנה", () => {
    const existing = [
      { id: 1, comaxCode: 10031, comaxSupplierId: 151 },
      { id: 2, comaxCode: null, comaxSupplierId: 300 },
    ];
    const plan = planSupplierUpserts(
      [sup(1, 999, 10031, "מזהה אחר לאותו מספר"), sup(2, 151, 10077, "אותו מזהה למספר אחר"), sup(3, 300, 10090, "מזהה של ספק בלי מספר")],
      existing,
    );
    expect(plan.upserts).toEqual([]);
    expect(plan.issues.map((i) => [i.lineNo, i.severity])).toEqual([
      [1, "rejected"],
      [2, "rejected"],
      [3, "rejected"],
    ]);
    expect(plan.issues[0]?.reason).toContain("המיפוי לא שונה");
  });

  it("שני ספקים באותו קובץ עם אותו מזהה פנימי: השני נדחה", () => {
    const plan = planSupplierUpserts([sup(1, 151, 10031, "ספק א"), sup(2, 151, 10032, "ספק ב")], []);
    expect(plan.upserts).toHaveLength(1);
    expect(plan.issues).toEqual([{ lineNo: 2, severity: "rejected", reason: expect.stringContaining("151") }]);
  });
});

describe("resolveProductSuppliers", () => {
  const link = (lineNo: number, item: number, supplier: number, isPrimary: boolean): ProductSupplierRow => ({
    lineNo,
    comaxItemId: item,
    comaxSupplierId: supplier,
    isPrimary,
  });
  // מזהה פנימי של ספק → מזהה במסד. המספר המוצג של הספק אינו מפתח כאן.
  const supplierIds = new Map([
    [151, 70],
    [204, 71],
  ]);
  const ctx = { productIds, supplierIds };

  it("מתרגם פריט וספק לפי המזהים הפנימיים", () => {
    const { rows, issues } = resolveProductSuppliers([link(1, 1001, 151, true), link(2, 1001, 204, false), link(3, 1002, 204, true)], ctx);
    expect(issues).toEqual([]);
    expect(rows).toEqual([
      { product_id: 100, supplier_id: 70, is_primary: true },
      { product_id: 100, supplier_id: 71, is_primary: false },
      { product_id: 101, supplier_id: 71, is_primary: true },
    ]);
  });

  it("פריט או ספק שאינם רשומים: השורה נדחית", () => {
    const { rows, issues } = resolveProductSuppliers([link(1, 9999, 151, true), link(2, 1001, 10031, true), link(3, 1002, 204, false)], ctx);
    expect(rows).toEqual([{ product_id: 101, supplier_id: 71, is_primary: false }]);
    expect(issues.map((i) => [i.lineNo, i.severity])).toEqual([
      [1, "rejected"],
      [2, "rejected"],
    ]);
  });

  it("צירוף שחוזר פעמיים נכתב פעם אחת, וסימון ראשי באחת מהן נשמר", () => {
    const { rows, issues } = resolveProductSuppliers([link(1, 1001, 151, false), link(2, 1001, 151, true)], ctx);
    expect(rows).toEqual([{ product_id: 100, supplier_id: 70, is_primary: true }]);
    expect(issues).toEqual([]);
  });

  it("שני ספקים ראשיים לאותו פריט: הראשון נשאר, והשני נכתב כספק רגיל עם אזהרה", () => {
    const { rows, issues } = resolveProductSuppliers([link(1, 1001, 151, true), link(2, 1001, 204, true)], ctx);
    expect(rows).toEqual([
      { product_id: 100, supplier_id: 70, is_primary: true },
      { product_id: 100, supplier_id: 71, is_primary: false },
    ]);
    expect(issues).toEqual([{ lineNo: 2, severity: "warning", reason: expect.stringContaining("שני ספקים ראשיים") }]);
  });
});

describe("resolveReceipts: תעודות כניסה מ-Doc270_Lines ומ-DailyBuy", () => {
  // מזהה פנימי של ספק בקומקס → מזהה במסד
  const supplierIds = new Map([
    [151, 70],
    [204, 71],
  ]);
  const ctx = { fileDate: DATE, storeIds, productIds, supplierIds };
  let n = 0;
  const line = (docNumber: number, docLineNo: number, item: number, qty: number, total: number, docId = docNumber - 2000000): ReceiptLineRow => ({
    lineNo: ++n,
    docNumber,
    docLineNo,
    comaxItemId: item,
    qty,
    lineTotal: total,
    comaxDocId: docId,
  });
  const buy = (store: number, item: number, qty: number, value: number, supplier: number, buyDate = DATE): DailyBuyRow => ({
    lineNo: ++n,
    comaxStoreId: store,
    buyDate,
    comaxItemId: item,
    qty,
    value,
    comaxSupplierId: supplier,
  });

  it("המחסן והספק נגזרים מ-DailyBuy; התאריך הוא תאריך הקובץ; עלות היחידה היא הסכום נטו חלקי הכמות", () => {
    const out = resolveReceipts(
      [line(2709001, 1, 1001, 12, 780), line(2709001, 2, 1002, 3, 100)],
      [buy(3, 1001, 12, 780, 151), buy(3, 1002, 3, 100, 151)],
      [],
      ctx,
    );
    expect(out.lineIssues).toEqual([]);
    expect(out.buyIssues).toEqual([]);
    expect(out.docs).toEqual([
      {
        comax_doc_type: "270",
        comax_doc_id: 709001,
        doc_number: "2709001",
        kind: "receipt",
        supplier_id: 70,
        store_id: 10,
        received_on: DATE,
        total_cost: 880,
        lines: [
          { line_no: 1, product_id: 100, qty: 12, unit_cost: 65 },
          { line_no: 2, product_id: 101, qty: 3, unit_cost: 33.3333 },
        ],
      },
    ]);
  });

  it("שתי תעודות באותו יום למחסנים ולספקים שונים, ושתי תעודות לאותו מחסן ופריט", () => {
    const out = resolveReceipts(
      [line(2709001, 1, 1001, 2, 20), line(2709002, 1, 1002, 5, 50), line(2709003, 1, 1001, 3, 30)],
      [buy(3, 1001, 5, 50, 151), buy(12, 1002, 5, 50, 204)],
      [],
      ctx,
    );
    expect(out.docs.map((d) => [d.doc_number, d.store_id, d.supplier_id])).toEqual([
      ["2709001", 10, 70],
      ["2709002", 11, 71],
      ["2709003", 10, 70],
    ]);
    expect(out.buyIssues).toEqual([]);
  });

  it("אותו פריט נכנס למחסן אחד והוחזר לספק ממחסן אחר: ההחזרה יורדת מ-DailyBuy ואינה מבלבלת", () => {
    const out = resolveReceipts(
      [line(2709001, 1, 1001, 2, 20)],
      [buy(3, 1001, 2, 20, 151), buy(12, 1001, -1, -10, 151)],
      [{ comaxStoreId: 12, comaxItemId: 1001, qty: -1, value: -10 }],
      ctx,
    );
    expect(out.docs).toHaveLength(1);
    expect(out.docs[0]).toMatchObject({ store_id: 10, supplier_id: 70 });
    expect(out.buyIssues).toEqual([]);
  });

  it("כניסה והחזרה של אותו פריט באותו מחסן: DailyBuy נטו, והתעודה עדיין מזוהה", () => {
    const out = resolveReceipts(
      [line(2709001, 1, 1001, 1, 10)],
      [buy(3, 1001, 0, 0, 151)],
      [{ comaxStoreId: 3, comaxItemId: 1001, qty: -1, value: -10 }],
      ctx,
    );
    expect(out.docs).toHaveLength(1);
    expect(out.lineIssues).toEqual([]);
    expect(out.buyIssues).toEqual([]);
  });

  it("פריט שנכנס באותו יום לשני מחסנים: תעודה שזוהתה מצמצמת את האפשרויות של האחרת", () => {
    const out = resolveReceipts(
      [line(2709002, 1, 1001, 4, 40), line(2709001, 1, 1001, 2, 20), line(2709001, 2, 1002, 1, 10)],
      [buy(3, 1001, 2, 20, 151), buy(3, 1002, 1, 10, 151), buy(12, 1001, 4, 40, 151)],
      [],
      ctx,
    );
    expect(out.docs.map((d) => [d.doc_number, d.store_id])).toEqual([
      ["2709002", 11],
      ["2709001", 10],
    ]);
    expect(out.lineIssues).toEqual([]);
    expect(out.buyIssues).toEqual([]);
  });

  it("הכמות מכריעה: תעודה אינה משויכת למחסן שקיבל פחות ממה שיש בה", () => {
    const out = resolveReceipts(
      [line(2709001, 1, 1001, 6, 60), line(2709002, 1, 1001, 2, 20)],
      [buy(3, 1001, 2, 20, 151), buy(12, 1001, 6, 60, 204)],
      [],
      ctx,
    );
    expect(out.docs.map((d) => [d.doc_number, d.store_id, d.supplier_id])).toEqual([
      ["2709001", 11, 71],
      ["2709002", 10, 70],
    ]);
  });

  it("שתי תעודות זהות לשני מחסנים: אי אפשר להכריע, ואף אחת לא נכתבת", () => {
    const out = resolveReceipts(
      [line(2709001, 1, 1001, 2, 20), line(2709002, 1, 1001, 2, 20)],
      [buy(3, 1001, 2, 20, 151), buy(12, 1001, 2, 20, 151)],
      [],
      ctx,
    );
    expect(out.docs).toEqual([]);
    expect(out.lineIssues).toHaveLength(2);
    expect(out.lineIssues.every((i) => i.severity === "rejected" && i.reason.includes("אי אפשר להכריע"))).toBe(true);
    // שתי שורות ה-DailyBuy נשארות בלי הסבר, וזה נרשם.
    expect(out.buyIssues.map((i) => i.severity)).toEqual(["warning", "warning"]);
  });

  it("שתי תעודות זהות ורק כניסה אחת ב-DailyBuy שמכסה אחת מהן: אף אחת לא נכתבת, ולא הראשונה בקובץ", () => {
    const out = resolveReceipts(
      [line(2709001, 1, 1001, 5, 50), line(2709002, 1, 1001, 5, 50)],
      [buy(3, 1001, 5, 50, 151)],
      [],
      ctx,
    );
    expect(out.docs).toEqual([]);
    expect(out.lineIssues).toHaveLength(2);
    expect(out.lineIssues.every((i) => i.severity === "rejected" && i.reason.includes("מתחרות"))).toBe(true);
  });

  it("תעודות שמתחרות על אותה כניסה: התוצאה אינה תלויה בסדר השורות בקובץ", () => {
    // תעודה של 2 ותעודה של 5 מול כניסה אחת של 5. רק אחת מהן נכנסה למחסן הזה, ואין דרך לדעת
    // איזו. לפני התיקון זו שהופיעה ראשונה בקובץ נכתבה, והשנייה נדחתה.
    const small = () => line(2709001, 1, 1001, 2, 20);
    const large = () => line(2709002, 1, 1001, 5, 50);
    for (const lines of [[small(), large()], [large(), small()]]) {
      const out = resolveReceipts(lines, [buy(3, 1001, 5, 50, 151)], [], ctx);
      expect(out.docs).toEqual([]);
      expect(out.lineIssues.map((i) => i.severity)).toEqual(["rejected", "rejected"]);
    }
  });

  it("תחרות על כניסה אחת אינה פוסלת תעודה אחרת שאין עליה ספק", () => {
    const out = resolveReceipts(
      [line(2709001, 1, 1001, 5, 50), line(2709002, 1, 1001, 5, 50), line(2709003, 1, 1002, 1, 10)],
      [buy(3, 1001, 5, 50, 151), buy(12, 1002, 1, 10, 204)],
      [],
      ctx,
    );
    expect(out.docs.map((d) => [d.doc_number, d.store_id, d.supplier_id])).toEqual([["2709003", 11, 71]]);
    expect(out.lineIssues).toHaveLength(2);
  });

  it("פריט שאינו ב-DailyBuy, או שיש לו שם רק שורה בלי ספק: התעודה כולה נדחית, שורה שורה", () => {
    const out = resolveReceipts(
      [line(2709001, 1, 1001, 2, 20), line(2709001, 2, 1002, 1, 10), line(2709002, 1, 1002, 1, 10)],
      [buy(3, 1001, 2, 20, 151), buy(3, 1002, 2, 0, 0)],
      [],
      ctx,
    );
    expect(out.docs).toEqual([]);
    expect(out.lineIssues).toHaveLength(3);
    expect(out.lineIssues.every((i) => i.severity === "rejected" && i.reason.includes("לא נכתבה"))).toBe(true);
    expect(out.lineIssues[0]?.reason).toContain("1002");
  });

  it("שורות התעודה מתאימות לספקים שונים: נדחית", () => {
    const out = resolveReceipts(
      [line(2709001, 1, 1001, 2, 20), line(2709001, 2, 1002, 1, 10)],
      [buy(3, 1001, 2, 20, 151), buy(3, 1002, 1, 10, 204)],
      [],
      ctx,
    );
    expect(out.docs).toEqual([]);
    expect(out.lineIssues).toHaveLength(2);
  });

  it("מחסן או ספק שאינם רשומים: התעודה נדחית ולא נכתבת למחסן או לספק אחר", () => {
    const unknownStore = resolveReceipts([line(2709001, 1, 1001, 2, 20)], [buy(4, 1001, 2, 20, 151)], [], ctx);
    expect(unknownStore.docs).toEqual([]);
    expect(unknownStore.lineIssues[0]?.reason).toContain("המחסן 4");
    const unknownSupplier = resolveReceipts([line(2709001, 1, 1001, 2, 20)], [buy(3, 1001, 2, 20, 999)], [], ctx);
    expect(unknownSupplier.docs).toEqual([]);
    expect(unknownSupplier.lineIssues[0]?.reason).toContain("999");
  });

  it("כמות שאינה חיובית או פריט לא רשום: השורה נדחית, ושאר התעודה נכתבת", () => {
    const out = resolveReceipts(
      [line(2709001, 1, 1001, 2, 20), line(2709001, 2, 1002, -1, -10), line(2709001, 3, 7777, 1, 5)],
      [buy(3, 1001, 2, 20, 151), buy(3, 1002, 1, 10, 151), buy(3, 7777, 1, 5, 151)],
      [],
      ctx,
    );
    expect(out.docs[0]?.lines).toEqual([{ line_no: 1, product_id: 100, qty: 2, unit_cost: 10 }]);
    expect(out.docs[0]?.total_cost).toBe(20);
    expect(out.lineIssues.map((i) => i.severity)).toEqual(["rejected", "rejected"]);
  });

  it("אי-התאמה בין DailyBuy לתעודות נרשמת כאזהרה על DailyBuy; שורה בלי ספק אינה נבדקת", () => {
    const out = resolveReceipts(
      [line(2709001, 1, 1001, 2, 20)],
      [buy(3, 1001, 5, 50, 151), buy(12, 1002, 19, 0, 0)],
      [],
      ctx,
    );
    expect(out.docs).toHaveLength(1);
    expect(out.buyIssues).toHaveLength(1);
    expect(out.buyIssues[0]).toMatchObject({ severity: "warning" });
    expect(out.buyIssues[0]?.reason).toContain("1001");
  });

  it("שורת DailyBuy מיום אחר נדחית ואינה משמשת", () => {
    const out = resolveReceipts([line(2709001, 1, 1001, 2, 20)], [buy(3, 1001, 2, 20, 151, "2026-11-07")], [], ctx);
    expect(out.docs).toEqual([]);
    expect(out.buyIssues[0]).toMatchObject({ severity: "rejected" });
    expect(out.lineIssues).toHaveLength(1);
  });

  it("מזהה פנימי אחד עם שני מספרי תעודה: נדחה", () => {
    const out = resolveReceipts(
      [line(2709001, 1, 1001, 1, 10, 500), line(2709002, 2, 1001, 1, 10, 500)],
      [buy(3, 1001, 2, 20, 151)],
      [],
      ctx,
    );
    expect(out.docs).toEqual([]);
    expect(out.lineIssues).toHaveLength(2);
  });

  it("בלי שורות: שום תעודה, ושום שגיאה", () => {
    expect(resolveReceipts([], [], [], ctx)).toEqual({ docs: [], lineIssues: [], buyIssues: [] });
  });
});

describe("resolveSupplierReturns: החזרות לספק", () => {
  const supplierIds = new Map([[151, 70]]);
  const ctx = { fileDate: DATE, storeIds, productIds, supplierIds };
  const header = (lineNo: number, docNumber: number, supplier = 151, store = 12, docDate = DATE): SupplierReturnHeaderRow => ({
    lineNo,
    docNumber,
    docDate,
    comaxSupplierId: supplier,
    comaxStoreId: store,
  });
  const line = (lineNo: number, docNumber: number, item: number, qty: number, total: number): SupplierReturnLineRow => ({
    lineNo,
    docNumber,
    docLineNo: 1,
    comaxItemId: item,
    qty,
    lineTotal: total,
  });

  it("הכמות נכתבת חיובית, והסוג מסמן שזו החזרה; המחסן והספק מהכותרת", () => {
    const out = resolveSupplierReturns([header(1, 2719001)], [line(1, 2719001, 1001, -2, -130)], ctx);
    expect(out.headerIssues).toEqual([]);
    expect(out.lineIssues).toEqual([]);
    expect(out.docs).toEqual([
      {
        comax_doc_type: "hechzer_spk",
        comax_doc_id: 2719001,
        doc_number: "2719001",
        kind: "supplier_return",
        supplier_id: 70,
        store_id: 11,
        received_on: DATE,
        total_cost: 130,
        lines: [{ line_no: 1, product_id: 100, qty: 2, unit_cost: 65 }],
      },
    ]);
  });

  it("שורה בכמות חיובית (תעודה שמבטלת החזרה) אינה נכתבת ונרשמת, והתעודה שלה אינה נכתבת", () => {
    const out = resolveSupplierReturns(
      [header(1, 2719001), header(2, 2719002)],
      [line(1, 2719001, 1001, -1, 0), line(2, 2719002, 1001, 1, 0)],
      ctx,
    );
    expect(out.docs.map((d) => d.doc_number)).toEqual(["2719001"]);
    expect(out.docs[0]?.lines[0]).toMatchObject({ qty: 1, unit_cost: 0 });
    expect(out.lineIssues).toHaveLength(1);
    expect(out.lineIssues[0]?.reason).toContain("מבטלת");
    expect(out.headerIssues).toEqual([{ lineNo: 2, severity: "warning", reason: expect.stringContaining("2719002") }]);
  });

  it("ספק, מחסן או תאריך שאינם תקינים: התעודה נדחית, והשורות שלה מקבלות את הסיבה", () => {
    const out = resolveSupplierReturns(
      [header(1, 2719001, 999), header(2, 2719002, 151, 4), header(3, 2719003, 151, 12, "2026-11-07")],
      [line(1, 2719001, 1001, -1, -5), line(2, 2719002, 1001, -1, -5), line(3, 2719003, 1001, -1, -5), line(4, 2719004, 1001, -1, -5)],
      ctx,
    );
    expect(out.docs).toEqual([]);
    expect(out.headerIssues).toHaveLength(3);
    expect(out.lineIssues).toHaveLength(4);
    expect(out.lineIssues[3]?.reason).toContain("אינה בקובץ הכותרות");
  });

  it("returnMovements: כל שורות ההחזרה עם המחסן שבכותרת, כולל שורות שלא ייכתבו", () => {
    expect(
      returnMovements([header(1, 2719001), header(2, 2719002, 151, 3)], [line(1, 2719001, 1001, -1, -5), line(2, 2719002, 1002, 1, 0), line(3, 2719009, 1002, -1, 0)]),
    ).toEqual([
      { comaxStoreId: 12, comaxItemId: 1001, qty: -1, value: -5 },
      { comaxStoreId: 3, comaxItemId: 1002, qty: 1, value: 0 },
    ]);
  });
});

describe("resolveTransfers: תעודות העברה", () => {
  // מחסן 6 הוא מחסן איזון הספירות.
  const stores = new Map([...storeIds, [6, 12]]);
  const ctx = { fileDate: DATE, storeIds: stores, productIds, adjustmentStoreIds: new Set([6]) };
  const header = (lineNo: number, docId: number, from: number, to: number, docDate = DATE): TransferHeaderRow => ({
    lineNo,
    docNumber: 4710000 + docId,
    docDate,
    fromComaxStoreId: from,
    toComaxStoreId: to,
    comaxDocId: docId,
  });
  const line = (lineNo: number, docId: number, docLineNo: number, item: number, qty: number): TransferLineRow => ({
    lineNo,
    docNumber: 4710000 + docId,
    docLineNo,
    comaxItemId: item,
    qty,
    comaxDocId: docId,
  });

  it("עמודה 4 היא מחסן המקור ועמודה 5 מחסן היעד; שורה לכל שורת תעודה", () => {
    const out = resolveTransfers([header(1, 801, 12, 3)], [line(1, 801, 1, 1001, 3), line(2, 801, 2, 1002, 1)], ctx);
    expect(out.headerIssues).toEqual([]);
    expect(out.lineIssues).toEqual([]);
    expect(out.rows).toEqual([
      { comax_doc_id: 801, line_no: 1, transfer_date: DATE, from_store_id: 11, to_store_id: 10, product_id: 100, qty: 3 },
      { comax_doc_id: 801, line_no: 2, transfer_date: DATE, from_store_id: 11, to_store_id: 10, product_id: 101, qty: 1 },
    ]);
    expect(out).toMatchObject({ adjustmentDocs: 0, adjustmentLines: 0 });
  });

  it("תעודה מול מחסן איזון הספירות היא תיקון ספירה: נספרת, אינה נכתבת ואינה שגיאה", () => {
    const out = resolveTransfers(
      [header(1, 801, 3, 6), header(2, 802, 6, 12), header(3, 803, 3, 12)],
      [line(1, 801, 1, 1001, -4), line(2, 801, 2, 1002, 4), line(3, 802, 1, 1001, 1), line(4, 803, 1, 1001, 2)],
      ctx,
    );
    expect(out.rows.map((r) => r.comax_doc_id)).toEqual([803]);
    expect(out).toMatchObject({ adjustmentDocs: 2, adjustmentLines: 3, headerIssues: [], lineIssues: [] });
  });

  it("מחסן לא מוכר, תאריך אחר, שורה בלי כותרת ופריט לא רשום נדחים עם הסיבה", () => {
    const out = resolveTransfers(
      [header(1, 801, 4, 3), header(2, 802, 3, 12, "2026-11-07"), header(3, 803, 3, 12)],
      [line(1, 801, 1, 1001, 1), line(2, 802, 1, 1001, 1), line(3, 899, 1, 1001, 1), line(4, 803, 1, 7777, 1), line(5, 803, 2, 1001, 1)],
      ctx,
    );
    expect(out.rows.map((r) => [r.comax_doc_id, r.line_no])).toEqual([[803, 2]]);
    expect(out.headerIssues.map((i) => i.lineNo)).toEqual([1, 2]);
    expect(out.lineIssues.map((i) => i.lineNo)).toEqual([1, 2, 3, 4]);
    expect(out.lineIssues[0]?.reason).toContain("מחסן לא מוכר");
    expect(out.lineIssues[2]?.reason).toContain("אינה בקובץ הכותרות");
  });

  it("בלי מחסן איזון מסומן, תעודות מול מחסן 6 נכתבות כהעברות רגילות", () => {
    const out = resolveTransfers([header(1, 801, 3, 6)], [line(1, 801, 1, 1001, -4)], { ...ctx, adjustmentStoreIds: new Set() });
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0]).toMatchObject({ to_store_id: 12, qty: -4 });
  });
});

describe("משתני ה-SFTP", () => {
  const VALID = { COMAX_SFTP_HOST: "sftp.example.test", COMAX_SFTP_PORT: "22", COMAX_SFTP_USER: "user", COMAX_SFTP_PASSWORD: "secret-value" };

  it("הגדרה תקינה; הפורט הופך למספר", () => {
    expect(parseFtpEnv(VALID)).toEqual({ ...VALID, COMAX_SFTP_PORT: 22 });
  });

  it.each(Object.keys(VALID))("נכשל כש-%s חסר, ונוקב בשמו", (name) => {
    expect(() => parseFtpEnv({ ...VALID, [name]: "" })).toThrow(`${name}: חסר`);
  });

  it("השם הישן COMAX_SFTP_PASS אינו מתקבל במקום COMAX_SFTP_PASSWORD", () => {
    const { COMAX_SFTP_PASSWORD: _unused, ...rest } = VALID;
    void _unused;
    expect(() => parseFtpEnv({ ...rest, COMAX_SFTP_PASS: "secret-value" })).toThrow(EnvError);
  });

  it("פורט או טביעת אצבע לא תקינים נדחים, והסיסמה לא מופיעה בהודעה", () => {
    expect(() => parseFtpEnv({ ...VALID, COMAX_SFTP_PORT: "abc" })).toThrow("COMAX_SFTP_PORT");
    try {
      parseFtpEnv({ ...VALID, COMAX_SFTP_HOST_FINGERPRINT: "md5:xx" });
      throw new Error("ציפינו לשגיאה");
    } catch (error) {
      expect((error as Error).message).toContain("COMAX_SFTP_HOST_FINGERPRINT");
      expect((error as Error).message).not.toContain("secret-value");
    }
    expect(parseFtpEnv({ ...VALID, COMAX_SFTP_HOST_FINGERPRINT: `SHA256:${"A".repeat(43)}` }).COMAX_SFTP_HOST_FINGERPRINT).toBeDefined();
  });
});
