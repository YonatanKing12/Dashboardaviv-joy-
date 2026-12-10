/**
 * השאילתות של מסך הקליטות מול תחליף ל-PostgREST שחותך ב-1,000 שורות לבקשה, כמו האמיתי.
 * הבדיקות כאן נכשלות אם קריאה חוזרת להסתמך על בקשה אחת.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, type FakeRow } from "@/lib/supabase/test-postgrest";

const state = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requireModule: async () => ({ id: "u1", role: "buyer", branchId: null, employeeId: null }) }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => state.client }));

import { getTodayData } from "./queries";

const STORES = 30;
const SETTINGS: FakeRow[] = [
  { key: "receipts.return_window_days", value_number: 14 },
  { key: "receipts.alert_days_before", value_number: 3 },
  { key: "receipts.min_unit_cost", value_number: 1000 },
  { key: "receipts.min_sold_pct", value_number: 50 },
];
const stores: FakeRow[] = Array.from({ length: STORES }, (_, i) => ({
  id: i + 1,
  name: `סניף ${i + 1}`,
  short_name: null,
  kind: "branch",
  is_active: true,
  display_order: i + 1,
}));

/** שורת קליטה שנכנסה לסניף 1, מעל סף העלות, לא נמכרה, ויום אחד לפני סוף החלון. */
function alert(lineId: number, overrides: FakeRow = {}): FakeRow {
  return {
    receipt_line_id: lineId,
    receipt_id: lineId,
    doc_number: String(lineId),
    supplier_id: 1,
    supplier_name: "ספק",
    store_id: 1,
    store_name: "סניף 1",
    product_id: lineId,
    product_name: `פריט ${lineId}`,
    item_code: null,
    received_on: "2026-12-01",
    unit_cost: 2000,
    qty_received: 10,
    qty_sold: 0,
    qty_remaining: 10,
    remaining_value: 20000,
    last_sale_date: null,
    as_of_date: "2026-12-09",
    deadline_overridden: false,
    return_deadline: "2026-12-15",
    alert_from: "2026-12-12",
    days_left: 1,
    above_cost_threshold: true,
    decision_id: null,
    decision_action: null,
    decision_execution: null,
    decision_by: null,
    decision_at: null,
    decision_target_store_id: null,
    decision_note: null,
    decision_qty: null,
    decision_discount_pct: null,
    opening_stock_basis: "snapshot_before",
    ...overrides,
  };
}

/** לכל מוצר שורה בכל מחסן. הסניף האחרון מוכר הכי הרבה, ולכן הוא היעד הראשון להעברה. */
function storeStats(products: number): FakeRow[] {
  const rows: FakeRow[] = [];
  for (let product = 1; product <= products; product++) {
    for (let store = 1; store <= STORES; store++) {
      rows.push({ product_id: product, store_id: store, stock_qty: 1, sold_30d: 1, sold_90d: store === STORES ? 500 : 1 });
    }
  }
  return rows;
}

function seed(alerts: FakeRow[], stats: FakeRow[]) {
  const fake = fakeSupabase({
    "app.settings": SETTINGS,
    "mart.stores": stores,
    "app.receipt_alerts": alerts,
    "app.user_directory": [{ user_id: "u1", display_name: "קניין" }],
    "mart.product_store_stats": stats,
  });
  state.client = fake.client;
  return fake;
}

describe("getTodayData", () => {
  beforeEach(() => {
    state.client = null;
  });

  it("יעדי ההעברה נכונים גם כשהמכירות לפי סניף עוברות 1,000 שורות", async () => {
    const PRODUCTS = 60; // 60 מוצרים × 30 מחסנים = 1,800 שורות
    seed(
      Array.from({ length: PRODUCTS }, (_, i) => alert(i + 1)),
      storeStats(PRODUCTS),
    );
    const data = await getTodayData();

    expect(data.needsDecision).toHaveLength(PRODUCTS);
    for (const line of data.needsDecision) {
      const targets = data.transferTargets[line.lineId] ?? [];
      expect(targets).toHaveLength(STORES - 1);
      expect(targets[0]).toMatchObject({ storeId: STORES, sold90d: 500 });
      // אף סניף לא חזר בלי נתונים: שורה שנחתכת הייתה נראית כסניף שלא מכר.
      expect(targets.every((t) => t.sold90d > 0)).toBe(true);
    }
  });

  it("כל ההחלטות שממתינות לביצוע מוצגות, לא רק הראשונות", async () => {
    const PENDING = 130;
    const pending = Array.from({ length: PENDING }, (_, i) =>
      alert(i + 1, {
        decision_id: i + 1,
        decision_action: "keep",
        decision_execution: "pending",
        decision_by: "u1",
        decision_at: `2026-12-0${(i % 9) + 1}T10:00:00Z`,
      }),
    );
    seed(pending, []);
    const data = await getTodayData();
    expect(data.followUps).toHaveLength(PENDING);
    expect(new Set(data.followUps.map((f) => f.decisionId)).size).toBe(PENDING);
  });

  it("קריאה שנכשלת זורקת שגיאה ולא מחזירה רשימה חלקית", async () => {
    const fake = fakeSupabase({
      "app.settings": SETTINGS,
      "mart.stores": stores,
      "app.receipt_alerts": [alert(1)],
      "app.user_directory": [],
      // mart.product_store_stats חסרה: הקריאה אליה נכשלת
    });
    state.client = fake.client;
    await expect(getTodayData()).rejects.toThrow("המכירות לפי סניף");
  });
});
