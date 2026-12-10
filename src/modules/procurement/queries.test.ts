/**
 * השאילתות של מודול הרכש מול תחליף ל-PostgREST שחותך ב-1,000 שורות לבקשה ודוחה סינון
 * ארוך מדי, כמו האמיתי. הבדיקות נכשלות אם קריאה חוזרת להסתמך על בקשה אחת.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeSupabase, type FakeRow } from "@/lib/supabase/test-postgrest";

const state = vi.hoisted(() => ({ client: null as unknown }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth", () => ({ requireModule: async () => ({ id: "u1", role: "buyer", branchId: null, employeeId: null }) }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabase: async () => state.client }));

import { getOrder, getOrders, getSupplierSuggestion } from "./queries";

/** פריט פעיל שנמכר יחידה ביום ואין לו מלאי ולא ספק ידוע: תמיד צריך להזמין אותו. */
function product(id: number): FakeRow {
  return {
    product_id: id,
    product_name: `פריט ${String(id).padStart(5, "0")}`,
    item_code: String(100000 + id),
    department_name: null,
    product_is_active: true,
    stock_qty: 0,
    stock_value: null,
    sold_30d: 30,
    sold_60d: 60,
    sold_90d: 90,
    last_sale_date: "2026-12-09",
    first_receipt_date: "2025-01-01",
    last_unit_cost: 10,
    last_supplier_id: null,
    last_supplier_name: null,
    is_pseudo: false,
  };
}

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

function seed(tables: Record<string, FakeRow[]>) {
  const fake = fakeSupabase({
    "app.settings": [],
    "mart.product_overview": [],
    "app.purchase_orders": [],
    "app.purchase_order_lines": [],
    "app.product_settings": [],
    "app.supplier_offers": [],
    "mart.suppliers": [{ id: 7, name: "ספק שבע" }],
    "mart.products": [],
    ...tables,
  });
  state.client = fake.client;
  return fake;
}

describe("הצעת ההזמנה", () => {
  beforeEach(() => {
    state.client = null;
  });

  it('פריטים שסומנו "לא להזמין" ופריטים שכבר בדרך לא מוצעים, גם כשיש מהם יותר מ-1,000', async () => {
    seed({
      "mart.product_overview": range(1, 3000).map(product),
      // 1..1200 סומנו "לא להזמין"
      "app.product_settings": range(1, 1200).map((id) => ({ product_id: id, exclude_from_procurement: true })),
      // 1201..2700 כבר הוזמנו בכמות גדולה, בשלוש הזמנות שנשלחו; הזמנה 4 היא טיוטה ואינה נספרת
      "app.purchase_orders": [
        { id: 1, status: "sent" },
        { id: 2, status: "sent" },
        { id: 3, status: "sent" },
        { id: 4, status: "draft" },
      ],
      "app.purchase_order_lines": [
        ...range(1201, 2700).map((id) => ({ order_id: (id % 3) + 1, product_id: id, qty: 100000 })),
        ...range(2701, 3000).map((id) => ({ order_id: 4, product_id: id, qty: 100000 })),
      ],
    });

    const data = await getSupplierSuggestion(null);
    expect(data).not.toBeNull();
    const suggested = data!.lines.map((line) => line.productId).sort((a, b) => a - b);
    expect(suggested).toEqual(range(2701, 3000));
    expect(data!.notes.truncated).toBe(false);
  });

  it("אלפי פריטים בלי ספק ידוע: הצעות המחיר נקראות בקבוצות, והמסך לא נופל על כתובת ארוכה", async () => {
    seed({
      "mart.product_overview": range(1, 3000).map(product),
      "app.supplier_offers": [
        { id: 1, product_id: 2999, supplier_id: null, supplier_name: "אחר", unit_cost: 9, offered_on: "2026-12-01", notes: null },
        { id: 2, product_id: 5, supplier_id: null, supplier_name: "אחר", unit_cost: 8, offered_on: "2026-12-05", notes: null },
        { id: 3, product_id: 99999, supplier_id: null, supplier_name: "לא קשור", unit_cost: 8, offered_on: "2026-12-06", notes: null },
      ],
    });
    const data = await getSupplierSuggestion(null);
    expect(data!.lines).toHaveLength(3000);
    // החדשה קודם, אחרי איחוד הקבוצות
    expect(data!.offers.map((offer) => offer.id)).toEqual([2, 1]);
  });
});

describe("הזמנות שמורות", () => {
  const LINES = 1200;
  const orders: FakeRow[] = [
    { id: 1, supplier_id: 7, status: "draft", horizon_days: 14, notes: null, sent_at: null, created_at: "2026-12-09T10:00:00Z" },
    { id: 2, supplier_id: 7, status: "draft", horizon_days: 14, notes: null, sent_at: null, created_at: "2026-12-08T10:00:00Z" },
  ];
  const lines: FakeRow[] = [
    ...range(1, LINES).map((id) => ({ order_id: 1, product_id: id, suggested_qty: 1, qty: 1, unit_cost: 10 })),
    ...range(1, 300).map((id) => ({ order_id: 2, product_id: id, suggested_qty: 2, qty: 2, unit_cost: 5 })),
  ];
  const products: FakeRow[] = range(1, LINES).map((id) => ({ id, name: `פריט ${id}`, item_code: String(id) }));

  it("הסכום של כל הזמנה ברשימה מחושב מכל השורות שלה", async () => {
    seed({ "app.purchase_orders": orders, "app.purchase_order_lines": lines });
    const data = await getOrders(1);
    expect(data.orders.map((order) => [order.id, order.total.lines, order.total.amount])).toEqual([
      [1, 1200, 12000],
      [2, 300, 3000],
    ]);
  });

  it("הזמנה אחת של יותר מ-1,000 שורות: כל השורות, כל השמות, והסכום המלא (זה גם הקובץ לספק)", async () => {
    seed({ "app.purchase_orders": orders, "app.purchase_order_lines": lines, "mart.products": products });
    const order = await getOrder(1);
    expect(order!.lines).toHaveLength(LINES);
    expect(order!.total).toMatchObject({ lines: LINES, units: LINES, amount: 12000 });
    expect(order!.lines.every((line) => line.name === `פריט ${line.productId}`)).toBe(true);
  });

  it("הזמנה שלא קיימת מחזירה null", async () => {
    seed({ "app.purchase_orders": orders, "app.purchase_order_lines": lines });
    expect(await getOrder(99)).toBeNull();
  });
});
