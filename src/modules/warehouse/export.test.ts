import { describe, expect, it } from "vitest";
import { transfersExportTable } from "./export";
import type { ReportSummary, StoreInfo, TransferLine } from "./types";

const stores: StoreInfo[] = [
  { id: 1, name: "מחסן מרכזי", role: "central", order: 0 },
  { id: 2, name: "סניף א", role: "branch", order: 1 },
  { id: 3, name: "סניף ב", role: "branch", order: 2 },
];

const line = (over: Partial<TransferLine>): TransferLine => ({
  key: `${over.productId}:${over.toStoreId}`,
  lineId: null,
  productId: 1,
  productName: "פריט",
  itemCode: null,
  departmentId: null,
  fromStoreId: 1,
  toStoreId: 2,
  qty: 1,
  toMinQty: null,
  toStockBefore: null,
  toMin: null,
  done: false,
  ...over,
});

const lines = [
  line({ productId: 5, productName: "כבל", toStoreId: 3, qty: 4, itemCode: "C-5" }),
  line({ productId: 6, productName: "אוזניות", toStoreId: 2, qty: 2, done: true }),
  line({ productId: 7, productName: "מגן", toStoreId: 2, qty: 1, departmentId: 9 }),
];

describe("ייצוא רשימת העברות לאקסל", () => {
  it("כל השורות, בסדר של המסך (לפי סניף היעד), בלי דפדוף", () => {
    const table = transfersExportTable({ lines, stores, filters: {}, stockDate: "2026-12-08", report: null });
    expect(table.columns.map((c) => c.header)).toEqual(["אל", "מ", "פריט", 'מק"ט', "כמות"]);
    expect(table.rows).toEqual([
      ["סניף א", "מחסן מרכזי", "אוזניות", null, 2],
      ["סניף א", "מחסן מרכזי", "מגן", null, 1],
      ["סניף ב", "מחסן מרכזי", "כבל", "C-5", 4],
    ]);
    expect(table.footer).toEqual(["סך הכול", null, null, null, 7]);
    expect(table.title).toEqual(["העברות מומלצות", "לפי המלאי של 8.12.2026"]);
  });

  it("הסינון של המסך חל גם על הקובץ", () => {
    const table = transfersExportTable({ lines, stores, filters: { departmentId: 9 }, stockDate: null, report: null });
    expect(table.rows).toEqual([["סניף א", "מחסן מרכזי", "מגן", null, 1]]);
  });

  it("דוח שמור מקבל עמודת בוצע ואת הכותרת שלו", () => {
    const report: ReportSummary = {
      id: 3,
      title: "העברות יום שלישי",
      stockDate: "2026-12-01",
      createdAt: "2026-12-01T09:00:00Z",
      createdByName: null,
      departmentName: null,
      lineCount: 3,
      doneCount: 1,
    };
    const table = transfersExportTable({ lines, stores, filters: { storeId: 2 }, stockDate: null, report });
    expect(table.columns.at(-1)?.header).toBe("בוצע");
    expect(table.rows).toEqual([
      ["סניף א", "מחסן מרכזי", "אוזניות", null, 2, "כן"],
      ["סניף א", "מחסן מרכזי", "מגן", null, 1, ""],
    ]);
    expect(table.title).toEqual(["העברות יום שלישי", "לפי המלאי של 1.12.2026"]);
  });
});
