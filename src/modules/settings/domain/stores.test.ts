import { describe, expect, it } from "vitest";
import {
  checkStoreDraft,
  defaultsForKind,
  isStoreKind,
  needsClassification,
  parentCandidates,
  sortStores,
  STORE_KINDS,
  storeKindInfo,
  storeLabel,
  storeSummary,
  type StoreDraft,
  type StoreLike,
} from "./stores";

const store = (id: number, over: Partial<StoreLike> = {}): StoreLike => ({
  id,
  name: `מחסן ${id}`,
  short_name: null,
  kind: "branch",
  counts_in_inventory: true,
  is_sales_point: true,
  parent_store_id: null,
  is_active: true,
  display_order: 100,
  ...over,
});

const stores = [
  store(1, { short_name: "סניף א", display_order: 10 }),
  store(2, { kind: "backroom", is_sales_point: false, display_order: 20 }),
  store(3, { kind: "unclassified", counts_in_inventory: false, is_sales_point: false }),
  store(4, { kind: "closed", is_active: false, counts_in_inventory: false, is_sales_point: false }),
];

const draft = (over: Partial<StoreDraft> = {}): StoreDraft => ({
  kind: "branch",
  countsInInventory: true,
  isSalesPoint: true,
  parentStoreId: null,
  shortName: "",
  isActive: true,
  ...over,
});

describe("סוגי המחסנים", () => {
  it("מכסים בדיוק את הסוגים שהמסד מתיר", () => {
    expect(STORE_KINDS.map((k) => k.kind).sort()).toEqual(
      ["backroom", "branch", "cellcom", "closed", "lab", "online", "staging", "unclassified"].sort(),
    );
  });

  it("סלקום, מעבדה ואונליין לא נספרים במלאי, ואי אפשר לסמן אותם", () => {
    for (const kind of ["cellcom", "lab", "online"] as const) {
      expect(defaultsForKind(kind).countsInInventory).toBe(false);
      expect(storeKindInfo(kind).mayCount).toBe(false);
    }
  });

  it("סניף ומחסן מרכזי נספרים; רק הסניף נקודת מכירה", () => {
    expect(defaultsForKind("branch")).toEqual({ countsInInventory: true, isSalesPoint: true });
    expect(defaultsForKind("backroom")).toEqual({ countsInInventory: true, isSalesPoint: false });
  });

  it("ברירת מחדל שמותרת תמיד", () => {
    for (const info of STORE_KINDS) {
      expect(info.countsByDefault && !info.mayCount).toBe(false);
      expect(info.salesPointByDefault && !info.maySellFrom).toBe(false);
    }
  });

  it("isStoreKind", () => {
    expect(isStoreKind("lab")).toBe(true);
    expect(isStoreKind("main")).toBe(false);
    expect(isStoreKind(null)).toBe(false);
  });
});

describe("checkStoreDraft", () => {
  it("מאשר סניף ומנקה שם תצוגה", () => {
    const result = checkStoreDraft(3, draft({ shortName: "  סניף   חדש " }), stores);
    expect(result.ok && result.draft.shortName).toBe("סניף חדש");
  });

  it("דוחה נספר במלאי לסלקום, למעבדה, לאונליין, לסגור וללא מסווג", () => {
    for (const kind of ["cellcom", "lab", "online", "closed", "unclassified"] as const) {
      expect(checkStoreDraft(3, draft({ kind, isSalesPoint: false }), stores).ok).toBe(false);
    }
  });

  it("מחסן מעבר: מותר לסמן נספר", () => {
    expect(checkStoreDraft(3, draft({ kind: "staging", isSalesPoint: false }), stores).ok).toBe(true);
  });

  it("דוחה נקודת מכירה למחסן מרכזי", () => {
    expect(checkStoreDraft(3, draft({ kind: "backroom" }), stores).ok).toBe(false);
  });

  it("סניף אם: רק סניף מכירה, לא עצמו, ורק לסוג שמתאים", () => {
    const cellcom = draft({ kind: "cellcom", countsInInventory: false, isSalesPoint: false });
    expect(checkStoreDraft(3, { ...cellcom, parentStoreId: 1 }, stores)).toMatchObject({ ok: true, draft: { parentStoreId: 1 } });
    expect(checkStoreDraft(3, { ...cellcom, parentStoreId: 2 }, stores).ok).toBe(false);
    expect(checkStoreDraft(3, { ...cellcom, parentStoreId: 3 }, stores).ok).toBe(false);
    expect(checkStoreDraft(3, { ...cellcom, parentStoreId: 77 }, stores).ok).toBe(false);
    // לסניף מכירה אין סניף אם: הערך נמחק ולא נשמר
    expect(checkStoreDraft(3, draft({ parentStoreId: 1 }), stores)).toMatchObject({ ok: true, draft: { parentStoreId: null } });
  });

  it("שם תצוגה ארוך מדי", () => {
    expect(checkStoreDraft(3, draft({ shortName: "א".repeat(41) }), stores).ok).toBe(false);
  });
});

describe("רשימה", () => {
  it("מחכים לסיווג ראשונים, לא פעילים אחרונים", () => {
    expect(sortStores(stores).map((s) => s.id)).toEqual([3, 1, 2, 4]);
  });

  it("מחסן לא מסווג שאינו פעיל לא מחכה לסיווג", () => {
    expect(needsClassification(store(9, { kind: "unclassified", is_active: false }))).toBe(false);
    expect(needsClassification(stores[2]!)).toBe(true);
  });

  it("שם תצוגה גובר על השם מקומקס", () => {
    expect(storeLabel(stores[0]!)).toBe("סניף א");
    expect(storeLabel(stores[1]!)).toBe("מחסן 2");
    expect(storeLabel({ name: "שם", short_name: "  " })).toBe("שם");
  });

  it("סניפי אם אפשריים: סניפים פעילים, בלי המחסן עצמו", () => {
    expect(parentCandidates(1, stores)).toEqual([]);
    expect(parentCandidates(2, stores).map((s) => s.id)).toEqual([1]);
  });

  it("משפט סיכום", () => {
    expect(storeSummary(stores[0]!)).toBe("נספר במלאי, נקודת מכירה");
    expect(storeSummary(stores[1]!)).toBe("נספר במלאי");
    expect(storeSummary(stores[2]!)).toContain("מחכה לסיווג");
    expect(storeSummary(stores[3]!)).toBe("לא פעיל");
  });
});
