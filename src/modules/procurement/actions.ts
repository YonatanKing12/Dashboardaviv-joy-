"use server";

/**
 * פעולות השרת של מודול רכש.
 *
 * כל פונקציה מיוצאת מתחילה בשומר, מאמתת קלט ב-zod, כותבת ומרעננת את המסכים.
 * יומן הביקורת: app.purchase_orders ו-app.settings נרשמים ביומן על ידי trigger במסד
 * (audit_row_change), ולכן אין כאן קריאה נוספת ל-writeAudit שהייתה יוצרת רישום כפול.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireModule, requireRole } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { SETTING_DEFS, validateSettingValue } from "./domain/settings";
import { getSupplierSuggestion } from "./queries";
import type { ActionResult, OrderStatus } from "./types";

const GENERIC = "השמירה לא הצליחה. נסו שוב, ואם זה חוזר פנו למנהל המערכת.";
const BAD_INPUT = "הנתונים שנשלחו לא תקינים. רעננו את המסך ונסו שוב.";

function refresh() {
  revalidatePath("/procurement", "layout");
}

const id = z.number().int().positive();

const saveOrderSchema = z.object({
  supplierId: id,
  notes: z.string().trim().max(500).optional(),
  lines: z
    .array(z.object({ productId: id, qty: z.number().positive().max(100_000) }))
    .min(1)
    .max(1000),
});

/**
 * שומר הזמנה לספק. הכמות היא מה שהמשתמש קבע; הכמות המוצעת ומחיר היחידה נלקחים מחדש
 * מאותו חישוב שהמסך הציג (computeOrderQty), ולא ממה שהדפדפן שלח.
 */
export async function saveOrder(input: unknown): Promise<ActionResult<{ orderId: number }>> {
  await requireModule("procurement");
  const parsed = saveOrderSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "אין מה לשמור: צריך לפחות פריט אחד עם כמות גדולה מאפס." };
  const { supplierId, notes, lines } = parsed.data;
  if (new Set(lines.map((line) => line.productId)).size !== lines.length) return { ok: false, message: BAD_INPUT };

  const suggestion = await getSupplierSuggestion(supplierId);
  if (!suggestion) return { ok: false, message: "הספק לא נמצא." };
  const suggested = new Map(suggestion.lines.map((line) => [line.productId, line]));
  if (lines.some((line) => !suggested.has(line.productId))) {
    return { ok: false, message: "ההצעה השתנתה מאז שהמסך נטען. רעננו את המסך ובדקו שוב את הכמויות." };
  }

  const supabase = await createServerSupabase();
  const { data: order, error } = await supabase
    .schema("app")
    .from("purchase_orders")
    .insert({ supplier_id: supplierId, status: "draft", horizon_days: suggestion.settings.horizonDays, notes: notes || null })
    .select("id")
    .single();
  if (error || !order) return { ok: false, message: GENERIC };
  const orderId = (order as { id: number }).id;

  const { error: linesError } = await supabase
    .schema("app")
    .from("purchase_order_lines")
    .insert(
      lines.map((line) => ({
        order_id: orderId,
        product_id: line.productId,
        suggested_qty: suggested.get(line.productId)?.suggestedQty ?? null,
        qty: line.qty,
        unit_cost: suggested.get(line.productId)?.unitCost ?? null,
      })),
    );
  if (linesError) {
    // בלי שורות ההזמנה ריקה: מוחקים אותה כדי שלא תישאר ברשימה.
    await supabase.schema("app").from("purchase_orders").delete().eq("id", orderId);
    return { ok: false, message: GENERIC };
  }

  refresh();
  return { ok: true, orderId };
}

const NEXT_STATUS: Record<OrderStatus, readonly OrderStatus[]> = {
  draft: ["sent", "canceled"],
  sent: ["received", "canceled"],
  received: [],
  canceled: [],
};

const statusSchema = z.object({
  orderId: id,
  from: z.enum(["draft", "sent", "received", "canceled"]),
  to: z.enum(["sent", "received", "canceled"]),
});

/** מעבר מצב של הזמנה: טיוטה ← נשלחה ← התקבלה, או ביטול. הזמנה שנשלחה נספרת כ"בדרך". */
export async function setOrderStatus(input: unknown): Promise<ActionResult> {
  await requireModule("procurement");
  const parsed = statusSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: BAD_INPUT };
  const { orderId, from, to } = parsed.data;
  if (!NEXT_STATUS[from].includes(to)) return { ok: false, message: "אי אפשר לשנות את ההזמנה למצב הזה." };

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .schema("app")
    .from("purchase_orders")
    .update(to === "sent" ? { status: to, sent_at: new Date().toISOString() } : { status: to })
    .eq("id", orderId)
    .eq("status", from)
    .select("id");
  if (error) return { ok: false, message: GENERIC };
  if (!data || data.length === 0) return { ok: false, message: "ההזמנה כבר שונתה על ידי מישהו אחר. רעננו את המסך." };

  refresh();
  return { ok: true };
}

const excludeSchema = z.object({
  productId: id,
  exclude: z.boolean(),
  reason: z.string().trim().max(200).optional(),
});

/** סימון פריט "לא להזמין יותר" (עם סיבה), או ביטול הסימון. */
export async function setProductExcluded(input: unknown): Promise<ActionResult> {
  await requireModule("procurement");
  const parsed = excludeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: BAD_INPUT };
  const { productId, exclude, reason } = parsed.data;
  if (exclude && !reason) return { ok: false, message: "כתבו בקצרה למה לא להזמין את הפריט." };

  const supabase = await createServerSupabase();
  const { error } = await supabase
    .schema("app")
    .from("product_settings")
    .upsert(
      { product_id: productId, exclude_from_procurement: exclude, exclude_reason: exclude ? reason : null },
      { onConflict: "product_id" },
    );
  if (error) return { ok: false, message: GENERIC };

  refresh();
  return { ok: true };
}

const offerSchema = z.object({
  productId: id,
  supplierName: z.string().trim().min(1).max(120),
  unitCost: z.number().positive().max(10_000_000),
  notes: z.string().trim().max(300).optional(),
});

/** הצעת מחיר שהתקבלה מספק והוקלדה ידנית. */
export async function addSupplierOffer(input: unknown): Promise<ActionResult> {
  await requireModule("procurement");
  const parsed = offerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "צריך שם ספק ומחיר גדול מאפס." };
  const { productId, supplierName, unitCost, notes } = parsed.data;

  const supabase = await createServerSupabase();
  const { error } = await supabase
    .schema("app")
    .from("supplier_offers")
    .insert({ product_id: productId, supplier_name: supplierName, unit_cost: unitCost, notes: notes || null });
  if (error) return { ok: false, message: GENERIC };

  refresh();
  return { ok: true };
}

export async function removeSupplierOffer(input: unknown): Promise<ActionResult> {
  await requireModule("procurement");
  const parsed = z.object({ offerId: id }).safeParse(input);
  if (!parsed.success) return { ok: false, message: BAD_INPUT };

  const supabase = await createServerSupabase();
  const { error } = await supabase.schema("app").from("supplier_offers").delete().eq("id", parsed.data.offerId);
  if (error) return { ok: false, message: "המחיקה לא הצליחה. נסו שוב." };

  refresh();
  return { ok: true };
}

const settingsSchema = z.object({
  values: z.array(z.object({ key: z.string().max(80), value: z.number() })).min(1).max(SETTING_DEFS.length),
});

/**
 * שמירת הגדרות הרכש. בעלים בלבד (וכך גם במסד). כל ההגדרות נזרעות בהגירות; היצירה כאן
 * היא הגנה בלבד, למקרה ששורה נמחקה, כדי שההודעה "הגדרה חסרה" תהיה ניתנת לתיקון מהמסך.
 */
export async function saveProcurementSettings(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: BAD_INPUT };

  for (const { key, value } of parsed.data.values) {
    const problem = validateSettingValue(key, value);
    if (problem) {
      const label = SETTING_DEFS.find((def) => def.key === key)?.label ?? key;
      return { ok: false, message: `${label}: ${problem}` };
    }
  }

  const supabase = await createServerSupabase();
  for (const { key, value } of parsed.data.values) {
    const { data, error } = await supabase.schema("app").from("settings").update({ value_number: value }).eq("key", key).select("key");
    if (error) return { ok: false, message: GENERIC };
    if (data && data.length > 0) continue;

    const def = SETTING_DEFS.find((d) => d.key === key);
    if (!def) return { ok: false, message: BAD_INPUT };
    const { error: insertError } = await supabase.schema("app").from("settings").insert({
      key,
      value_type: "number",
      value_number: value,
      label: def.label,
      unit: def.unit,
      min_value: def.min,
      max_value: def.max,
      read_roles: ["owner", "buyer"],
    });
    if (insertError) return { ok: false, message: GENERIC };
  }

  refresh();
  return { ok: true };
}
