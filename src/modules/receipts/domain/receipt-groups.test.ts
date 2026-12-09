import { describe, expect, it } from "vitest";
import { groupByReceipt, receiptStatusText, takeWholeReceipts } from "./receipt-groups";
import type { LineStatus, ReceiptLine } from "./receipt-status";

let nextId = 1;
function line(receiptId: number, status: LineStatus, remainingValue = 1000): ReceiptLine {
  return {
    lineId: nextId++,
    receiptId,
    docNumber: String(1000 + receiptId),
    supplierName: "ספק לדוגמה",
    storeId: 1,
    storeName: "סניף א",
    productId: nextId,
    productName: "מוצר לדוגמה",
    itemCode: null,
    receivedOn: "2026-12-01",
    unitCost: 1000,
    qtyReceived: 1,
    qtySold: 0,
    qtyRemaining: 1,
    remainingValue,
    openingStockBasis: "snapshot_before",
    asOfDate: "2026-12-08",
    deadlineOverridden: false,
    returnDeadline: "2026-12-15",
    alertFrom: "2026-12-12",
    daysLeft: 6,
    aboveCostThreshold: true,
    decision: null,
    status,
  };
}

describe("groupByReceipt", () => {
  it("מקבץ לפי תעודה ושומר על הסדר", () => {
    const groups = groupByReceipt([line(5, "watching"), line(5, "watching"), line(2, "closed")]);
    expect(groups.map((g) => [g.receiptId, g.lines.length])).toEqual([[5, 2], [2, 1]]);
    expect(groups[0]).toMatchObject({ docNumber: "1005", supplierName: "ספק לדוגמה", daysLeft: 6 });
  });
  it("מצב התעודה הוא הדחוף ביותר בין השורות, עם ספירה", () => {
    const [group] = groupByReceipt([line(1, "watching"), line(1, "needs_decision"), line(1, "needs_decision"), line(1, "exempt_sold")]);
    expect(group).toMatchObject({ status: "needs_decision", statusCount: 2 });
  });
  it("החלטה שממתינה קודמת לחלון שנסגר, וחלון שנסגר קודם למעקב", () => {
    expect(groupByReceipt([line(1, "window_closed"), line(1, "decided_pending")])[0]?.status).toBe("decided_pending");
    expect(groupByReceipt([line(1, "watching"), line(1, "window_closed")])[0]?.status).toBe("window_closed");
    expect(groupByReceipt([line(1, "exempt_sold"), line(1, "closed")])[0]?.status).toBe("closed");
  });
  it("השווי הפתוח סופר רק שורות שעוד פתוחות", () => {
    const [group] = groupByReceipt([line(1, "needs_decision", 3000), line(1, "window_closed", 500), line(1, "closed", 9000), line(1, "exempt_sold", 0)]);
    expect(group?.openValue).toBe(3500);
  });
  it("רשימה ריקה", () => {
    expect(groupByReceipt([])).toEqual([]);
  });
});

describe("takeWholeReceipts", () => {
  it("פחות שורות מהמגבלה: זה הסוף", () => {
    const page = takeWholeReceipts([line(1, "watching"), line(2, "watching")], 0, 5);
    expect(page.groups).toHaveLength(2);
    expect(page.nextOffset).toBeNull();
  });
  it("עמוד מלא: התעודה האחרונה עוברת לעמוד הבא, כדי שלא תוצג חלקית", () => {
    const lines = [line(1, "watching"), line(1, "watching"), line(2, "watching"), line(3, "watching"), line(3, "watching")];
    const page = takeWholeReceipts(lines, 40, 5);
    expect(page.groups.map((g) => g.receiptId)).toEqual([1, 2]);
    expect(page.nextOffset).toBe(43);
  });
  it("תעודה אחת שממלאת עמוד שלם מוצגת, והעמוד הבא ממשיך אחריה", () => {
    const page = takeWholeReceipts([line(1, "watching"), line(1, "watching"), line(1, "watching")], 0, 3);
    expect(page.groups).toHaveLength(1);
    expect(page.nextOffset).toBe(3);
  });
});

describe("receiptStatusText", () => {
  it("מנסח ביחיד וברבים", () => {
    expect(receiptStatusText({ status: "needs_decision", statusCount: 1 })).toBe("שורה אחת דורשת החלטה");
    expect(receiptStatusText({ status: "needs_decision", statusCount: 3 })).toBe("3 שורות דורשות החלטה");
    expect(receiptStatusText({ status: "window_closed", statusCount: 2 })).toBe("החלון נסגר, 2 שורות עוד תקועות");
    expect(receiptStatusText({ status: "exempt_sold", statusCount: 4 })).toBe("נמכרה");
  });
});
