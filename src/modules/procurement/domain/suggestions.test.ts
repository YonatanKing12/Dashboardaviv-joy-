import { describe, expect, it } from "vitest";
import { resolveSettings, validateSettingValue } from "./settings";
import {
  buildStuckList,
  buildSuggestions,
  daysBetween,
  orderTotal,
  paginate,
  stuckTotals,
  summarizeSuppliers,
  type ProductFacts,
  type SuggestionContext,
} from "./suggestions";

const { settings } = resolveSettings([]);
const ctx: SuggestionContext = { settings, today: "2026-12-09" };

function product(overrides: Partial<ProductFacts>): ProductFacts {
  return {
    productId: 1,
    name: "פריט לדוגמה",
    itemCode: "1001",
    departmentName: null,
    isActive: true,
    stockQty: 0,
    stockValue: null,
    sold30d: 0,
    sold60d: 0,
    sold90d: 0,
    lastSaleDate: null,
    firstReceiptDate: "2025-01-01",
    lastUnitCost: 100,
    supplierId: 7,
    supplierName: "ספק לדוגמה",
    ...overrides,
  };
}

describe("resolveSettings", () => {
  it("הגדרה חסרה מקבלת את הערך הרגיל ומדווחת", () => {
    const r = resolveSettings([{ key: "procurement.horizon_days", value_number: 21 }]);
    expect(r.settings.horizonDays).toBe(21);
    expect(r.settings.windowDays).toBe(30);
    expect(r.missing).toHaveLength(6);
  });

  it("חלון שאינו 30, 60 או 90 נדחה", () => {
    const r = resolveSettings([{ key: "procurement.velocity_window_days", value_number: 45 }]);
    expect(r.settings.windowDays).toBe(30);
    expect(validateSettingValue("procurement.velocity_window_days", 45)).not.toBeNull();
    expect(validateSettingValue("procurement.velocity_window_days", 60)).toBeNull();
  });

  it("אימות ערך: טווח, שלם, מפתח מוכר", () => {
    expect(validateSettingValue("procurement.horizon_days", 0)).not.toBeNull();
    expect(validateSettingValue("procurement.horizon_days", 14.5)).not.toBeNull();
    expect(validateSettingValue("procurement.other", 5)).not.toBeNull();
    expect(validateSettingValue("procurement.horizon_days", 30)).toBeNull();
  });
});

describe("daysBetween", () => {
  it("סופר ימי לוח", () => {
    expect(daysBetween("2026-12-01", "2026-12-09")).toBe(8);
    expect(daysBetween("2026-12-09T22:00:00+02:00", "2026-12-09")).toBe(0);
    expect(daysBetween(null, "2026-12-09")).toBeNull();
    expect(daysBetween("לא תאריך", "2026-12-09")).toBeNull();
  });
});

describe("buildSuggestions", () => {
  const products = [
    product({ productId: 1, name: "א", sold30d: 30, stockQty: 10 }),
    product({ productId: 2, name: "ב", sold30d: 30, stockQty: 0 }),
    product({ productId: 3, name: "ג", sold30d: 30, stockQty: 100 }),
    product({ productId: 4, name: "ד", sold30d: 30, stockQty: 0, isActive: false }),
    product({ productId: 5, name: "ה", sold30d: 60, stockQty: -2, supplierId: 8, supplierName: "ספק אחר", lastUnitCost: null }),
    product({ productId: 6, name: "ו", sold30d: 15, stockQty: 1, supplierId: null, supplierName: null }),
  ];

  it("רק מה שצריך להזמין, הדחופים קודם", () => {
    const lines = buildSuggestions(products, ctx);
    expect(lines.map((l) => l.productId)).toEqual([2, 5, 6, 1]);
    expect(lines[0]).toMatchObject({ suggestedQty: 14, urgency: "urgent", stockQty: 0, coverDays: 0 });
    expect(lines.at(-1)).toMatchObject({ suggestedQty: 4, urgency: "soon" });
  });

  it("מלאי שלילי מסומן, ומחיר חסר נשאר חסר", () => {
    const line = buildSuggestions(products, ctx).find((l) => l.productId === 5);
    expect(line).toMatchObject({ stockIsNegative: true, stockQty: 0, unitCost: null, suggestedQty: 28 });
  });

  it("פריט שסומן לא להזמין, ומה שכבר בדרך", () => {
    const lines = buildSuggestions(products, { ...ctx, excluded: new Set([2]), onOrder: new Map([[1, 4]]) });
    expect(lines.map((l) => l.productId)).toEqual([5, 6]);
  });

  it("חלון התצפית בוחר את עמודת המכירות", () => {
    const p = [product({ sold30d: 0, sold90d: 90, stockQty: 0 })];
    expect(buildSuggestions(p, ctx)).toHaveLength(0);
    const lines = buildSuggestions(p, { ...ctx, settings: { ...settings, windowDays: 90 } });
    expect(lines[0]).toMatchObject({ soldInWindow: 90, windowDays: 90, suggestedQty: 14 });
  });

  it("סיכום לפי ספק: לפי דחיפות, בלי ספק בסוף, ומחיר חסר לא נספר כאפס", () => {
    const suppliers = summarizeSuppliers(buildSuggestions(products, ctx));
    expect(suppliers.map((s) => s.supplierId)).toEqual([7, 8, null]);
    expect(suppliers[0]).toMatchObject({ items: 2, urgentItems: 1, amount: 1800, linesWithoutCost: 0 });
    expect(suppliers[1]).toMatchObject({ items: 1, amount: null, linesWithoutCost: 1 });
  });
});

describe("orderTotal", () => {
  it("סוכם רק שורות עם מחיר ועם כמות", () => {
    expect(
      orderTotal([
        { qty: 2, unitCost: 10.5 },
        { qty: 3, unitCost: null },
        { qty: 0, unitCost: 99 },
      ]),
    ).toEqual({ amount: 21, linesWithoutCost: 1, lines: 2, units: 5 });
  });

  it("רשימה ריקה: אין סכום", () => {
    expect(orderTotal([])).toEqual({ amount: null, linesWithoutCost: 0, lines: 0, units: 0 });
  });
});

describe("buildStuckList", () => {
  const products = [
    product({ productId: 1, stockQty: 5, stockValue: 500, lastSaleDate: "2026-01-01" }),
    product({ productId: 2, stockQty: 200, stockValue: 20000, sold30d: 30, lastSaleDate: "2026-12-08" }),
    product({ productId: 3, stockQty: 3, lastUnitCost: null, lastSaleDate: null }),
    product({ productId: 4, stockQty: 5, sold30d: 30, lastSaleDate: "2026-12-08" }),
    product({ productId: 5, stockQty: 9, lastSaleDate: null, firstReceiptDate: "2026-12-01" }),
  ];

  it("רשימה אחת לפי הכסף שתקוע, בלי פריטים שנמכרים ובלי פריטים חדשים", () => {
    const lines = buildStuckList(products, ctx);
    expect(lines.map((l) => [l.productId, l.kind, l.stuckValue])).toEqual([
      [2, "overstock", 14000],
      [1, "not_moving", 500],
      [3, "not_moving", null],
    ]);
    expect(lines[1]?.daysSinceLastSale).toBe(342);
  });

  it("סיכום", () => {
    expect(stuckTotals(buildStuckList(products, ctx))).toEqual({
      items: 3,
      value: 14500,
      notMovingValue: 500,
      overstockValue: 14000,
      itemsWithoutCost: 1,
      unitsWithoutCost: 3,
    });
    expect(stuckTotals([]).value).toBeNull();
  });
});

describe("paginate", () => {
  it("חותך עמוד ומתקן מספר עמוד לא תקין", () => {
    const items = Array.from({ length: 45 }, (_, i) => i);
    expect(paginate(items, 2, 20)).toMatchObject({ page: 2, pages: 3, total: 45 });
    expect(paginate(items, 2, 20).rows[0]).toBe(20);
    expect(paginate(items, 99, 20).page).toBe(3);
    expect(paginate(items, Number.NaN, 20).page).toBe(1);
    expect(paginate([], 1, 20)).toMatchObject({ page: 1, pages: 1, total: 0 });
  });
});
