import { describe, expect, it } from "vitest";
import {
  allowedActions,
  DUPLICATE_DECISION_MESSAGE,
  isDuplicateOpenDecision,
  decisionText,
  rankTransferTargets,
  validateDecision,
  type DecisionContext,
  type StoreInfo,
} from "./decision";

const context = (over: Partial<DecisionContext> = {}): DecisionContext => ({
  status: "needs_decision",
  lineStoreId: 1,
  transferStoreIds: [2, 3],
  ...over,
});

describe("allowedActions", () => {
  it("בתוך החלון כל ארבע הפעולות אפשריות", () => {
    expect(allowedActions("needs_decision")).toEqual(["return_to_supplier", "discount", "transfer", "keep"]);
    expect(allowedActions("watching")).toHaveLength(4);
  });
  it("אחרי שהחלון נסגר אין החזרה לספק", () => {
    expect(allowedActions("window_closed")).toEqual(["discount", "transfer", "keep"]);
  });
  it("על שורה פטורה, סגורה או עם החלטה פתוחה אי אפשר להחליט", () => {
    for (const status of ["exempt_cost", "exempt_sold", "closed", "decided_pending", "missing_settings"] as const) {
      expect(allowedActions(status)).toEqual([]);
    }
  });
});

describe("validateDecision", () => {
  it("החזרה לספק בתוך החלון", () => {
    expect(validateDecision({ action: "return_to_supplier" }, context())).toEqual({
      ok: true,
      decision: { action: "return_to_supplier", targetStoreId: null, discountPct: null, note: null },
    });
  });
  it("החזרה לספק אחרי שהחלון נסגר נדחית בהודעה ברורה", () => {
    const result = validateDecision({ action: "return_to_supplier" }, context({ status: "window_closed" }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("נסגר");
  });
  it("שורה עם החלטה פתוחה: קודם מבטלים", () => {
    const result = validateDecision({ action: "keep" }, context({ status: "decided_pending" }));
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.message).toContain("מבטלים");
  });
  it("העברה דורשת סניף, שונה מהמחסן הנוכחי ומתוך הרשימה", () => {
    expect(validateDecision({ action: "transfer" }, context()).ok).toBe(false);
    expect(validateDecision({ action: "transfer", targetStoreId: 1 }, context({ transferStoreIds: [1, 2] })).ok).toBe(false);
    expect(validateDecision({ action: "transfer", targetStoreId: 9 }, context()).ok).toBe(false);
    expect(validateDecision({ action: "transfer", targetStoreId: 2 }, context())).toEqual({
      ok: true,
      decision: { action: "transfer", targetStoreId: 2, discountPct: null, note: null },
    });
  });
  it("סניף יעד נשמר רק בהעברה", () => {
    const result = validateDecision({ action: "keep", targetStoreId: 2 }, context());
    expect(result).toEqual({ ok: true, decision: { action: "keep", targetStoreId: null, discountPct: null, note: null } });
  });
  it("הנחה דורשת אחוז שלם בין 1 ל-99", () => {
    for (const discountPct of [null, 0, 100, 12.5, -5, Number.NaN]) {
      expect(validateDecision({ action: "discount", discountPct }, context()).ok).toBe(false);
    }
    expect(validateDecision({ action: "discount", discountPct: 15, note: " לסוף שבוע " }, context())).toEqual({
      ok: true,
      decision: { action: "discount", targetStoreId: null, discountPct: 15, note: "לסוף שבוע" },
    });
  });
  it("הנחה והעברה אפשריות גם אחרי שהחלון נסגר", () => {
    const closed = context({ status: "window_closed" });
    expect(validateDecision({ action: "discount", discountPct: 20 }, closed).ok).toBe(true);
    expect(validateDecision({ action: "transfer", targetStoreId: 3 }, closed).ok).toBe(true);
  });
  it("הערה ארוכה מדי נדחית", () => {
    expect(validateDecision({ action: "keep", note: "א".repeat(301) }, context()).ok).toBe(false);
    expect(validateDecision({ action: "keep", note: "א".repeat(300) }, context()).ok).toBe(true);
  });
});

describe("אחוז ההנחה וההערה נשמרים בנפרד", () => {
  it("הערה ריקה היא null; האחוז נשמר רק בהנחה", () => {
    expect(validateDecision({ action: "keep", discountPct: 10, note: "   " }, context())).toEqual({
      ok: true,
      decision: { action: "keep", targetStoreId: null, discountPct: null, note: null },
    });
    expect(validateDecision({ action: "discount", discountPct: 10, note: "" }, context())).toEqual({
      ok: true,
      decision: { action: "discount", targetStoreId: null, discountPct: 10, note: null },
    });
    expect(validateDecision({ action: "transfer", targetStoreId: 3, discountPct: 10, note: "דחוף" }, context())).toEqual({
      ok: true,
      decision: { action: "transfer", targetStoreId: 3, discountPct: null, note: "דחוף" },
    });
  });
});

describe("isDuplicateOpenDecision", () => {
  it("מזהה רק הפרה של ייחודיות", () => {
    expect(isDuplicateOpenDecision({ code: "23505" })).toBe(true);
    expect(isDuplicateOpenDecision({ code: "42501" })).toBe(false);
    expect(isDuplicateOpenDecision(null)).toBe(false);
    expect(DUPLICATE_DECISION_MESSAGE).toContain("כבר החליט");
  });
});

describe("rankTransferTargets", () => {
  const stores: StoreInfo[] = [
    { id: 1, name: "סניף א", kind: "branch", isActive: true, displayOrder: 1 },
    { id: 2, name: "סניף ב", kind: "branch", isActive: true, displayOrder: 2 },
    { id: 3, name: "סניף ג", kind: "branch", isActive: true, displayOrder: 3 },
    { id: 4, name: "סניף ד", kind: "branch", isActive: false, displayOrder: 4 },
    { id: 5, name: "מחסן", kind: "backroom", isActive: true, displayOrder: 5 },
    { id: 6, name: "סניף ה", kind: "branch", isActive: true, displayOrder: 6 },
  ];
  const sales = [
    { productId: 9, storeId: 1, sold30d: 9, sold90d: 20, stockQty: 3 },
    { productId: 9, storeId: 2, sold30d: 1, sold90d: 4, stockQty: 0 },
    { productId: 9, storeId: 3, sold30d: 3, sold90d: 7, stockQty: 2 },
    { productId: 9, storeId: 4, sold30d: 50, sold90d: 50, stockQty: 0 },
    { productId: 9, storeId: 5, sold30d: 50, sold90d: 50, stockQty: 0 },
    { productId: 8, storeId: 6, sold30d: 99, sold90d: 99, stockQty: 0 },
  ];

  it("מהמוכר ביותר ב-90 יום, בלי המחסן הנוכחי, בלי סניף לא פעיל ובלי מחסנים", () => {
    const ranked = rankTransferTargets(9, 1, stores, sales);
    expect(ranked.map((t) => t.storeId)).toEqual([3, 2, 6]);
    expect(ranked[0]).toEqual({ storeId: 3, storeName: "סניף ג", sold90d: 7, sold30d: 3, stockQty: 2 });
  });
  it("סניף בלי נתונים למוצר מופיע עם אפסים, ונתוני מוצר אחר לא מתערבבים", () => {
    const ranked = rankTransferTargets(9, 1, stores, sales);
    expect(ranked[2]).toEqual({ storeId: 6, storeName: "סניף ה", sold90d: 0, sold30d: 0, stockQty: 0 });
  });
  it("שוויון ב-90 יום נשבר לפי 30 יום ואז לפי סדר התצוגה", () => {
    const tie = [
      { productId: 9, storeId: 2, sold30d: 1, sold90d: 5, stockQty: 0 },
      { productId: 9, storeId: 3, sold30d: 4, sold90d: 5, stockQty: 0 },
    ];
    expect(rankTransferTargets(9, 1, stores, tie).map((t) => t.storeId)).toEqual([3, 2, 6]);
    expect(rankTransferTargets(9, 1, stores, []).map((t) => t.storeId)).toEqual([2, 3, 6]);
  });
});

describe("decisionText", () => {
  it("מנסח את ההחלטה", () => {
    expect(decisionText("transfer", "סניף ב")).toBe("העברה לסניף ב");
    expect(decisionText("transfer", null)).toBe("העברה לסניף");
    expect(decisionText("return_to_supplier", null)).toBe("החזרה לספק");
    expect(decisionText("discount", null, 15)).toBe("הנחה של 15%");
    expect(decisionText("discount", null)).toBe("הנחה");
    expect(decisionText("keep", null, 15)).toBe("ראיתי, משאיר");
  });
});
