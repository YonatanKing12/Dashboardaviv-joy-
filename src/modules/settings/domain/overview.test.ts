import { describe, expect, it } from "vitest";
import type { DataStatusSummary } from "./data-status";
import { buildAttention, countLabel, storesSummary, usersSummary } from "./overview";
import type { StoreLike } from "./stores";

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

const summary = (tone: DataStatusSummary["tone"]): DataStatusSummary => ({
  tone,
  headline: "כותרת",
  detail: "פירוט",
  dataThrough: "2026-12-09",
  lagDays: 1,
  runLabel: "הצליחה",
});

describe("buildAttention", () => {
  it("הכול תקין: רשימה ריקה", () => {
    expect(buildAttention([store(1)], summary("positive"))).toEqual([]);
    expect(buildAttention(null, null)).toEqual([]);
    expect(buildAttention([], summary("neutral"))).toEqual([]);
  });

  it("מחסנים שמחכים לסיווג, ביחיד וברבים", () => {
    const one = buildAttention([store(1, { kind: "unclassified" })], null);
    expect(one[0]).toMatchObject({ key: "stores", title: "מחסן אחד מחכה לסיווג" });
    const two = buildAttention([store(1, { kind: "unclassified" }), store(2, { kind: "unclassified" })], null);
    expect(two[0]?.title).toBe("2 מחסנים מחכים לסיווג");
  });

  it("מחסן לא מסווג שאינו פעיל לא נספר", () => {
    expect(buildAttention([store(1, { kind: "unclassified", is_active: false })], null)).toEqual([]);
  });

  it("כישלון של הצינור ראשון", () => {
    const items = buildAttention([store(1, { kind: "unclassified" })], summary("danger"));
    expect(items.map((i) => i.key)).toEqual(["data", "stores"]);
    expect(buildAttention([], summary("warning"))[0]?.tone).toBe("warning");
  });
});

describe("משפטי מצב", () => {
  it("משתמשים", () => {
    expect(usersSummary(null)).toContain("מי נכנס");
    expect(usersSummary([{ is_active: true }])).toBe("משתמש פעיל אחד");
    expect(usersSummary([{ is_active: true }, { is_active: true }, { is_active: false }])).toBe(
      "2 משתמשים פעילים, אחד מושבת",
    );
  });

  it("מחסנים", () => {
    expect(storesSummary([store(1), store(2, { counts_in_inventory: false }), store(3, { is_active: false })])).toBe(
      "2 מחסנים פעילים, 1 נספרים במלאי",
    );
  });

  it("countLabel", () => {
    expect(countLabel(1, "אחד", "רבים")).toBe("אחד");
    expect(countLabel(0, "אחד", "רבים")).toBe("0 רבים");
  });
});
