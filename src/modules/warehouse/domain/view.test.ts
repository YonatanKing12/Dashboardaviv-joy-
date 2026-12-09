import { describe, expect, it } from "vitest";
import type { StoreInfo, TransferLine } from "../types";
import { buildTransferView } from "./view";

const STORES: StoreInfo[] = [
  { id: 9, name: "מחסן מרכזי", role: "central", order: 90 },
  { id: 1, name: "סניף א", role: "branch", order: 10 },
  { id: 2, name: "סניף ב", role: "branch", order: 20 },
];

function line(partial: Partial<TransferLine> & { productId: number; toStoreId: number }): TransferLine {
  return {
    key: `${partial.productId}:${partial.fromStoreId ?? 9}:${partial.toStoreId}`,
    lineId: null,
    productName: `פריט ${partial.productId}`,
    itemCode: null,
    departmentId: null,
    fromStoreId: 9,
    qty: 1,
    toMinQty: 0,
    toStockBefore: 0,
    toMin: 0,
    done: false,
    ...partial,
  };
}

describe("buildTransferView", () => {
  it("מקבץ לפי יעד בסדר הסניפים, ובתוך יעד קודם מה שמתחת למינימום", () => {
    const view = buildTransferView(
      [
        line({ productId: 1, toStoreId: 2, productName: "א" }),
        line({ productId: 2, toStoreId: 1, productName: "ב" }),
        line({ productId: 3, toStoreId: 1, productName: "ג", toMinQty: 2 }),
      ],
      STORES,
    );
    expect(view.groups.map((g) => [g.store.name, g.lines.map((l) => l.productId)])).toEqual([
      ["סניף א", [3, 2]],
      ["סניף ב", [1]],
    ]);
    expect(view.destinationCount).toBe(2);
    expect(view.urgentCount).toBe(1);
  });

  it("מסכם שורות, יחידות ובוצעו", () => {
    const view = buildTransferView(
      [
        line({ productId: 1, toStoreId: 1, qty: 4, done: true }),
        line({ productId: 2, toStoreId: 1, qty: 6 }),
      ],
      STORES,
    );
    expect([view.lineCount, view.units, view.doneCount]).toEqual([2, 10, 1]);
    expect(view.groups[0]).toMatchObject({ lineCount: 2, units: 10, doneCount: 1 });
  });

  it("סינון לפי סניף מציג גם מה שהוא מקבל וגם מה שהוא שולח", () => {
    const view = buildTransferView(
      [
        line({ productId: 1, toStoreId: 1 }),
        line({ productId: 2, toStoreId: 2, fromStoreId: 1 }),
        line({ productId: 3, toStoreId: 2 }),
      ],
      STORES,
      { storeId: 1 },
    );
    expect(view.lineCount).toBe(2);
  });

  it("סינון לפי מחלקה", () => {
    const view = buildTransferView(
      [line({ productId: 1, toStoreId: 1, departmentId: 5 }), line({ productId: 2, toStoreId: 1, departmentId: 6 })],
      STORES,
      { departmentId: 6 },
    );
    expect(view.groups[0]?.lines.map((l) => l.productId)).toEqual([2]);
  });

  it("מדפדף, וסיכום היעד נשאר של כל היעד ולא של העמוד", () => {
    const lines = Array.from({ length: 5 }, (_, i) => line({ productId: i + 1, toStoreId: 1, productName: `פריט ${i}` }));
    const view = buildTransferView(lines, STORES, {}, 2, 2);
    expect(view.pageCount).toBe(3);
    expect(view.page).toBe(2);
    expect(view.groups[0]?.lines).toHaveLength(2);
    expect(view.groups[0]?.lineCount).toBe(5);
  });

  it("עמוד מחוץ לטווח חוזר לעמוד האחרון, ורשימה ריקה היא עמוד אחד ריק", () => {
    expect(buildTransferView([line({ productId: 1, toStoreId: 1 })], STORES, {}, 99).page).toBe(1);
    const empty = buildTransferView([], STORES);
    expect([empty.pageCount, empty.groups.length, empty.urgentCount]).toEqual([1, 0, null]);
  });

  it("דוח שמור, בלי מידע על דחיפות: urgentCount ריק ולא אפס", () => {
    const view = buildTransferView([line({ productId: 1, toStoreId: 1, toMinQty: null })], STORES);
    expect(view.urgentCount).toBeNull();
  });
});
