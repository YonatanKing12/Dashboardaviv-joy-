"use server";

/**
 * פעולות השרת של מודול מחסנים.
 *
 * כל פעולה מתחילה בשומר, מאמתת קלט ב-zod, כותבת ומרעננת את המסכים.
 * כתיבה מותרת לבעלים ולקניין בלבד; כך גם מדיניות ה-RLS. המודול לא נוגע
 * בכסף, בשכר או בהרשאות, ולכן אין רישום ב-audit_log.
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { getLiveRecommendations, getWarehouseBase } from "./queries";
import type { ActionResult } from "./types";

const id = z.number().int().positive();
const qty = z.number().int().min(0).max(100_000);

const INVALID: { ok: false; message: string } = { ok: false, message: "הפרטים שנשלחו לא תקינים. רעננו את המסך ונסו שוב." };

function refresh() {
  revalidatePath("/warehouse", "layout");
}

/**
 * שומר צילום של רשימת ההמלצות כפי שהיא עכשיו. הרשימה מחושבת מחדש בשרת
 * מאותה פונקציה שהמסך מציג, ולא נשלחת מהדפדפן.
 */
export async function saveReport(input: unknown): Promise<ActionResult<{ id: number }>> {
  await requireRole("owner", "buyer");
  const parsed = z.object({ departmentId: id.nullable() }).safeParse(input);
  if (!parsed.success) return INVALID;
  const { departmentId } = parsed.data;

  try {
    const [base, live] = await Promise.all([getWarehouseBase(), getLiveRecommendations(departmentId)]);
    if (!base.stockDate) return { ok: false, message: "עוד לא נטען מלאי, ולכן אין מה לשמור." };
    if (live.lines.length === 0) return { ok: false, message: "אין העברות מומלצות כרגע, ולכן אין מה לשמור." };

    const db = await createServerSupabase();
    const department = base.departments.find((d) => d.id === departmentId);
    // הדוח וכל שורותיו נשמרים במסד יחד, או בכלל לא (app.save_transfer_report).
    const saved = await db.schema("app").rpc("save_transfer_report", {
      p_title: department ? `העברות, ${department.name}` : "העברות, כל המחלקות",
      p_department_id: departmentId,
      p_stock_date: base.stockDate,
      p_lines: live.lines.map((line) => ({
        product_id: line.productId,
        from_store_id: line.fromStoreId,
        to_store_id: line.toStoreId,
        suggested_qty: line.qty,
        qty: line.qty,
      })),
    });
    if (saved.error || saved.data === null || saved.data === undefined) {
      if (saved.error?.code === "42501") return { ok: false, message: "רק הבעלים והרכש שומרים דוח העברות." };
      return { ok: false, message: "שמירת הדוח נכשלה, ושום דבר לא נשמר. נסו שוב." };
    }
    const reportId = Number(saved.data);

    refresh();
    return { ok: true, id: reportId };
  } catch {
    return { ok: false, message: "לא הצלחנו לחשב את הרשימה כדי לשמור אותה. נסו שוב." };
  }
}

/**
 * מסמן שורה בדוח שמור כבוצעה, או מבטל את הסימון. השעה והמסמן נקבעים במסד
 * (טריגר על הטבלה): הערך שנשלח ב-done_at רק אומר "מסומן", ו-null מנקה את שניהם.
 * בעלים ורכש בלבד; למנהל סניף יש קריאה בלבד, גם ב-RLS.
 */
export async function setLineDone(input: unknown): Promise<ActionResult> {
  await requireRole("owner", "buyer");
  const parsed = z.object({ lineId: id, done: z.boolean() }).safeParse(input);
  if (!parsed.success) return INVALID;

  const db = await createServerSupabase();
  const updated = await db
    .schema("app")
    .from("transfer_report_lines")
    .update({ done_at: parsed.data.done ? new Date().toISOString() : null })
    .eq("id", parsed.data.lineId)
    .select("id");
  if (updated.error) return { ok: false, message: "הסימון לא נשמר. נסו שוב." };
  if ((updated.data ?? []).length === 0) return { ok: false, message: "השורה לא נמצאה. ייתכן שהדוח נמחק." };

  refresh();
  return { ok: true };
}

export async function deleteReport(input: unknown): Promise<ActionResult> {
  await requireRole("owner", "buyer");
  const parsed = z.object({ reportId: id }).safeParse(input);
  if (!parsed.success) return INVALID;

  const db = await createServerSupabase();
  const removed = await db.schema("app").from("transfer_reports").delete().eq("id", parsed.data.reportId);
  if (removed.error) return { ok: false, message: "מחיקת הדוח נכשלה. נסו שוב." };

  refresh();
  return { ok: true };
}

const minMaxInput = z
  .object({ storeId: id, productId: id.nullable(), min: qty, max: qty })
  .refine((v) => v.max >= v.min, { message: "המקסימום חייב להיות לפחות כמו המינימום." });

/** שומר מינימום ומקסימום: לפריט במחסן, או ברירת מחדל למחסן כש-productId ריק. */
export async function saveMinMax(input: unknown): Promise<ActionResult> {
  await requireRole("owner", "buyer");
  const parsed = minMaxInput.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? INVALID.message };
  }
  const { storeId, productId, min, max } = parsed.data;

  const db = await createServerSupabase();
  const saved =
    productId === null
      ? await db
          .schema("app")
          .from("store_minmax_defaults")
          .upsert({ store_id: storeId, min_qty: min, max_qty: max }, { onConflict: "store_id" })
      : await db
          .schema("app")
          .from("item_minmax")
          .upsert(
            { product_id: productId, store_id: storeId, min_qty: min, max_qty: max },
            { onConflict: "product_id,store_id" },
          );
  if (saved.error) return { ok: false, message: "השמירה נכשלה. נסו שוב." };

  refresh();
  return { ok: true };
}

/** מוחק הגדרה: הפריט חוזר לברירת המחדל, או המחסן מפסיק להשתתף כש-productId ריק. */
export async function removeMinMax(input: unknown): Promise<ActionResult> {
  await requireRole("owner", "buyer");
  const parsed = z.object({ storeId: id, productId: id.nullable() }).safeParse(input);
  if (!parsed.success) return INVALID;
  const { storeId, productId } = parsed.data;

  const db = await createServerSupabase();
  const removed =
    productId === null
      ? await db.schema("app").from("store_minmax_defaults").delete().eq("store_id", storeId)
      : await db.schema("app").from("item_minmax").delete().eq("product_id", productId).eq("store_id", storeId);
  if (removed.error) return { ok: false, message: "המחיקה נכשלה. נסו שוב." };

  refresh();
  return { ok: true };
}
