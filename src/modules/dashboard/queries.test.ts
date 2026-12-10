/**
 * מצפן מול תחליף ל-PostgREST שחותך ב-1,000 שורות לבקשה, כמו האמיתי: חודש של
 * ימים × מחסנים שעובר 1,000 שורות חייב להיסכם כולו, לכל מחסן.
 */
import { describe, expect, it, vi } from "vitest";
import { fakeSupabase, type FakeRow } from "@/lib/supabase/test-postgrest";

const state = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requireModule: async () => ({ id: "u1", role: "owner", branchId: null, employeeId: null }) }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => state.client }));

import { getCompass } from "./queries";

const STORES = 40; // 31 ימים × 40 מחסנים = 1,240 שורות בחודש
const days = Array.from({ length: 31 }, (_, i) => `2026-10-${String(i + 1).padStart(2, "0")}`);

describe("getCompass, תצוגת הרשת", () => {
  it("המחזור של כל מחסן הוא של כל ימי החודש, גם מעבר ל-1,000 שורות", async () => {
    const stores: FakeRow[] = Array.from({ length: STORES }, (_, i) => ({
      id: i + 1, name: `סניף ${i + 1}`, short_name: null, is_sales_point: true, is_active: true,
    }));
    const byStore: FakeRow[] = days.flatMap((sale_date) =>
      stores.map((s) => ({ sale_date, store_id: s.id, revenue: 100, revenue_costed: 100, gross_profit: 20 })),
    );
    state.client = fakeSupabase({
      "mart.data_status": [{ sales_through: "2026-10-31" }],
      "mart.stores": stores,
      "mart.sales_daily_store": byStore,
      "mart.sales_daily_network": days.map((sale_date) => ({ sale_date, revenue: 100 * STORES, gross_profit: 20 * STORES, cost_coverage: 1 })),
      "app.cellcom_monthly": [],
      "mart.sales_monthly_network": [{ month: "2026-10-01" }],
    }).client;

    const result = await getCompass({ month: "2026-10" });
    expect(result.status).toBe("ready");
    if (result.status !== "ready") return;
    const text = JSON.stringify(result.view);
    // לכל מחסן 31 ימים × 100 ₪. מחסן שנחתך היה מציג פחות.
    expect(text.match(/"revenue":3100\b/g)?.length ?? 0).toBeGreaterThanOrEqual(STORES);
  });
});
