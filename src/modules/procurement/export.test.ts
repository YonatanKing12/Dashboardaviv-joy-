import { describe, expect, it } from "vitest";
import { orderExportTable } from "./export";
import type { OrderDetail } from "./types";

const order: OrderDetail = {
  id: 12,
  supplierName: "ספק לדוגמה",
  status: "draft",
  createdAt: "2026-12-01T08:00:00Z",
  sentAt: null,
  horizonDays: 30,
  notes: "לתאם משלוח",
  lines: [
    { productId: 1, name: "פריט א", itemCode: "A1", qty: 3, suggestedQty: 3, unitCost: 19.99 },
    { productId: 2, name: "פריט ב", itemCode: null, qty: 2, suggestedQty: null, unitCost: null },
  ],
  total: { lines: 2, units: 5, amount: 59.97, linesWithoutCost: 1 },
};

describe("ייצוא הזמנה לאקסל", () => {
  it("שורה לכל פריט, עם סכום שורה מעוגל לאגורה ותא ריק כשאין מחיר", () => {
    const table = orderExportTable(order);
    expect(table.columns.map((c) => c.header)).toEqual(["פריט", 'מק"ט', "כמות", "מחיר ליחידה", 'סה"כ']);
    expect(table.rows).toEqual([
      ["פריט א", "A1", 3, 19.99, 59.97],
      ["פריט ב", null, 2, null, null],
    ]);
  });

  it("שורת הסיכום היא הסכום של ההזמנה, ואומרת כשחסר מחיר", () => {
    const table = orderExportTable(order);
    expect(table.footer).toEqual(["סך הכול (בלי פריטים שאין להם מחיר)", null, 5, null, 59.97]);
    expect(table.title).toEqual(["הזמנה 12 מספק לדוגמה", "תאריך: 1.12.2026", "לתאם משלוח"]);
  });
});
