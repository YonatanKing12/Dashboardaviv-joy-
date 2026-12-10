/**
 * קריאת מדדי התקופה מול תחליף ל-PostgREST שחותך ב-1,000 שורות לבקשה, כמו האמיתי.
 * 82 עובדים × 18 מדדים הם 1,476 שורות: בקשה אחת הייתה מחזירה 1,000, והשכר של מי
 * שנחתך היה מחושב בלי השעות שלו (או שהמסך כולו היה נכשל).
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

import { getPayrollScreen } from "./queries";

const EMPLOYEES = 82;
const METRICS = [
  "mazor", "aviz", "grp_a", "a99", "a199", "achrayut", "yad2", "yad2_qty", "xiaomi",
  "mgn_msck", "ozen_bait", "mc", "b_direct", "profit", "h100", "h125", "h150", "days_worked",
];
const VALUE: Record<string, number> = { h100: 100, mazor: 150_000 };

const period = (status: "active" | "closed"): FakeRow => ({
  id: 1, month: "2026-12-01", days_in_month: 31, days_elapsed: 31, data_from: null, data_to: "2026-12-31",
  ratio_yellow: null, ratio_red: null, status, closed_at: null, notes: null,
});

function tables(status: "active" | "closed"): Record<string, FakeRow[]> {
  const employees = Array.from({ length: EMPLOYEES }, (_, i) => ({
    id: i + 1, full_name: `עובד ${String(i + 1).padStart(3, "0")}`, job_role: "agent", store_id: 1, is_active: true, comax_agent_code: i + 1,
  }));
  return {
    "app.payroll_periods": [period(status)],
    "app.payroll_period_rates": [{ period_id: 1, pay_scope: "agent", hourly_rate: 40, base_amount: null, cap_amount: null }],
    "app.bonus_rules": [
      {
        id: 1, period_id: 1, pay_scope: "agent", store_id: null, category_key: "mazor", min_profit_pct: 0, sort_order: 10,
        bonus_rule_tiers: [{ threshold: 100_000, payout: 500 }],
      },
    ],
    "app.bonus_categories": [{ key: "mazor", pay_scope: "agent", label: "מחזור", metric_key: "mazor", payout: "fixed", is_hidden: false, sort_order: 10 }],
    "app.payroll_metric_defs": METRICS.map((key, i) => ({ key, label: key, unit: key.startsWith("h1") ? "hours" : "nis", applies_to: "both", sort_order: i })),
    "mart.employees": employees,
    "mart.stores": [{ id: 1, comax_code: 1, name: "סניף", short_name: null, is_sales_point: true, is_active: true, display_order: 1 }],
    "app.employee_period_metrics": employees.flatMap((e) =>
      METRICS.map((metric_key) => ({ period_id: 1, employee_id: e.id, metric_key, value: VALUE[metric_key] ?? 1 })),
    ),
    "app.store_period_metrics": [],
    "app.employee_pay": [],
    "app.payroll_adjustments": [],
    "app.cellcom_monthly_by_agent": [],
    "app.payroll_results": [],
  };
}

describe("getPayrollScreen", () => {
  it("כל העובדים מחושבים מכל המדדים שלהם, גם כשיש יותר מ-1,000 שורות מדדים", async () => {
    const seeded = tables("active");
    expect(seeded["app.employee_period_metrics"]!.length).toBeGreaterThan(1000);
    state.client = fakeSupabase(seeded).client;

    const screen = await getPayrollScreen(null);
    expect(screen.problem).toBeNull();
    expect(screen.rows).toHaveLength(EMPLOYEES);
    // לכל העובדים אותו קלט, ולכן אותה תוצאה. עובד שהמדדים שלו נחתכו היה יוצא שונה.
    const first = JSON.stringify(screen.rows[0]!.outcome);
    expect(screen.rows[0]!.outcome).toMatchObject({ ok: true, base: { hours: { h100: 100 } }, bonusTotal: 500 });
    for (const row of screen.rows) expect(JSON.stringify(row.outcome)).toBe(first);
  });

  it("תקופה סגורה: הגרסה האחרונה של כל עובד, גם כשיש יותר מ-1,000 שורות שמורות", async () => {
    const seeded = tables("closed");
    const VERSIONS = 14; // 82 עובדים × 14 גרסאות = 1,148 שורות
    seeded["app.payroll_results"] = Array.from({ length: VERSIONS }, (_, v) =>
      Array.from({ length: EMPLOYEES }, (_, e) => ({
        period_id: 1, employee_id: e + 1, version: v + 1, pay_scope: "agent", base_amount: 0, bonus_amount: 0, direct_bonus: 0,
        additions_amount: 0, fines_amount: 0, gross_amount: 1000 + v + 1, was_capped: false, breakdown: null, computed_at: "2027-01-01T00:00:00Z",
      })),
    ).flat();
    state.client = fakeSupabase(seeded).client;

    const screen = await getPayrollScreen(1);
    expect(screen.rows).toHaveLength(EMPLOYEES);
    expect(new Set(screen.rows.map((row) => row.employeeId)).size).toBe(EMPLOYEES);
  });
});
