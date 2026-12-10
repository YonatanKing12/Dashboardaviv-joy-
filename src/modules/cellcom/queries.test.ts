/**
 * מלאי סלקום מול תחליף ל-PostgREST שחותך ב-1,000 שורות לבקשה, כמו האמיתי:
 * צילום של יותר מ-1,000 שורות חייב להיסכם כולו.
 */
import { describe, expect, it, vi } from "vitest";
import { fakeSupabase, type FakeRow } from "@/lib/supabase/test-postgrest";

const state = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => {
  const owner = async () => ({ id: "u1", role: "owner", branchId: null, employeeId: null });
  return { requireModule: owner, requireRole: owner };
});
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => state.client }));

import { getStockOverview } from "./queries";

const ITEMS = 1500;
const snapshot: FakeRow = { id: 3, snapshot_date: "2026-12-01", source_file: "stock.xlsx", total_qty: ITEMS * 2, total_value: ITEMS * 200, created_at: "2026-12-01T08:00:00Z" };
const items: FakeRow[] = Array.from({ length: ITEMS }, (_, i) => ({
  id: i + 1, snapshot_id: 3, store_id: (i % 5) + 1, sku: `S${i}`, item_name: `דגם ${i % 300}`, model_key: `m${i % 300}`, qty: 2, unit_price: 100,
}));

function seed(tables: Record<string, FakeRow[]>) {
  state.client = fakeSupabase({
    "app.cellcom_stock_snapshots": [snapshot],
    "app.cellcom_sales_since_snapshot": [],
    "mart.stores": [1, 2, 3, 4, 5].map((id) => ({ id, parent_store_id: null })),
    "app.cellcom_models": [],
    ...tables,
  }).client;
}

describe("getStockOverview", () => {
  it("צילום של 1,500 שורות נסכם כולו", async () => {
    seed({ "app.cellcom_stock_items": items });
    const stock = await getStockOverview();
    expect(stock.loadError).toBe(false);
    expect(stock.summary?.totalQty).toBe(ITEMS * 2);
    expect(stock.summary?.rows).toHaveLength(300);
  });

  it("קריאת שורות שנכשלת מסומנת כשגיאת טעינה, לא כמלאי ריק", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    seed({}); // app.cellcom_stock_items חסרה
    const stock = await getStockOverview();
    expect(stock.loadError).toBe(true);
    quiet.mockRestore();
  });
});
