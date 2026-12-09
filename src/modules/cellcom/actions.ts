"use server";

/**
 * פעולות השרת של מודול סלקום.
 *
 * כל פונקציה מיוצאת מתחילה בשומר, מאמתת קלט ב-zod, כותבת דרך הלקוח של המשתמש (RLS),
 * רושמת ביומן כשהיא נוגעת בכסף, ומחזירה תוצאה עם הודעה בעברית.
 * אף כתיבה כאן לא הורצה מול מסד; שמות העמודות הוצמדו לקובצי ההגירה.
 */
import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { requireModule, requireRole } from "@/lib/auth";
import { xlsxBytesToTableText } from "@/lib/excel";
import { LEGACY_XLS_MESSAGE, MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL, sniffFileKind } from "@/lib/upload";
import { createServerSupabase } from "@/lib/supabase/server";
import { keyForText, matchModel } from "./domain/model";
import { checkSaleOwner, checkVoidReason, isIsoDate, parseAmount, todayInIsrael, validateSale, type SaleField } from "./domain/sale";
import { decodeStockBytes, parseStockText, stockSnapshotArgs } from "./domain/stock";
import type { ActionResult } from "./types";

const GENERIC_ERROR = "השמירה נכשלה. כדאי לנסות שוב, ואם זה חוזר לפנות למנהל המערכת";
const UNIQUE_VIOLATION = "23505";
const FOREIGN_KEY_VIOLATION = "23503";
const NOT_ALLOWED = "42501";
const INVALID_PARAMETER = "22023";
const DISTRIBUTOR_SETTING_KEY = "cellcom.distributor_supplier_id";

function revalidateCellcom() {
  revalidatePath("/cellcom", "layout");
  revalidatePath("/portal/cellcom");
}

// ───────────────────────── רישום מכירה (סוכן) ─────────────────────────

const saleSchema = z.object({
  model: z.string().max(120),
  otherText: z.string().max(200).optional(),
  amount: z.string().max(20),
  imei: z.string().max(40),
  paymentType: z.string().max(20),
  saleDate: z.string().max(10),
});

export type RecordSaleResult =
  | { ok: true; sale: { id: number; modelText: string; amount: number; imeiTail: string } }
  | { ok: false; message: string; errors?: Partial<Record<SaleField, string>> };

/**
 * סוכן רושם מכירה של עצמו. העובד והסניף נקבעים לפי המשתמש המחובר ולא לפי הטופס;
 * גם אם מישהו ישלח ערך אחר, מדיניות ה-RLS דוחה שורה שאינה של הסוכן ושל הסניף שלו.
 */
export async function recordSale(input: unknown): Promise<RecordSaleResult> {
  const user = await requireModule("portal");
  const parsed = saleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "הטופס לא נשלח כמו שצריך. כדאי לרענן את המסך ולנסות שוב" };
  if (user.employeeId === null || user.branchId === null) {
    return { ok: false, message: "המשתמש שלך לא משויך לעובד ולסניף, ולכן אי אפשר לרשום מכירה. צריך לפנות למנהל" };
  }

  const supabase = await createServerSupabase();
  const { data: models, error: modelsError } = await supabase
    .schema("app")
    .from("cellcom_models")
    .select("key, label")
    .eq("is_active", true)
    .returns<Array<{ key: string; label: string }>>();
  if (modelsError) return { ok: false, message: GENERIC_ERROR };

  const checked = validateSale(parsed.data, {
    today: todayInIsrael(),
    models: new Map((models ?? []).map((m) => [m.key, m.label])),
  });
  if (!checked.ok) return { ok: false, message: "יש שדות שצריך לתקן", errors: checked.errors };

  const { data: row, error } = await supabase
    .schema("app")
    .from("cellcom_sales")
    .insert({ ...checked.sale, employee_id: user.employeeId, store_id: user.branchId, status: "active" })
    .select("id")
    .single<{ id: number }>();

  if (error) {
    if (error.code === UNIQUE_VIOLATION) {
      return {
        ok: false,
        message: "המכשיר הזה כבר רשום כמכירה",
        errors: { imei: "ה-IMEI הזה כבר נרשם כמכירה, אצלך או אצל סוכן אחר. אם הקלדת נכון, צריך לפנות למנהל הסניף" },
      };
    }
    return { ok: false, message: GENERIC_ERROR };
  }

  // המכירה כבר נשמרה, והטריגר במסד רשם את השורה ביומן. כישלון ברישום הנוסף לא מבטל אותה,
  // כי ניסיון חוזר של הסוכן היה נתקל ב-IMEI כפול.
  try {
    await writeAudit(supabase, {
      action: "cellcom_sale.create",
      entity: "app.cellcom_sales",
      entityId: String(row.id),
      summary: "נרשמה מכירת סלקום",
    });
  } catch {
    // נשען על הטריגר.
  }

  revalidateCellcom();
  return {
    ok: true,
    sale: { id: row.id, modelText: checked.sale.model_text, amount: checked.sale.amount, imeiTail: checked.sale.serial.slice(-4) },
  };
}

// ───────────────────────── רישום מכירה בשביל עובד (מנהל, בעלים) ─────────────────────────

const saleForEmployeeSchema = saleSchema.extend({
  employeeId: z.number().int().positive(),
  storeId: z.union([z.number().int().positive(), z.null()]).optional(),
});

/**
 * מנהל או בעלים רושם מכירה בשביל עובד: מכירה ישנה, או סוכן שלא רשם. פעולה נפרדת מזו של
 * הסוכן, עם שומר משלה: כך אין דרך שבה סוכן שולח מזהה של עובד אחר, כי recordSale בכלל
 * לא קורא מזהה עובד מהקלט.
 * מנהל: רק עובד פעיל של הסניף שלו, והסניף נלקח מהמשתמש ולא מהטופס. בעלים: כל עובד פעיל
 * ובכל סניף מכירה. אותו אימות כמו אצל הסוכן (דגם, סכום, IMEI, תשלום), בלי מגבלת שבעת הימים.
 * מדיניות ה-RLS אוכפת את אותו דבר במסד (0017: cellcom_sales_manager_insert, cellcom_sales_owner).
 */
export async function recordSaleForEmployee(input: unknown): Promise<RecordSaleResult> {
  const user = await requireRole("owner", "manager");
  const parsed = saleForEmployeeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "הטופס לא נשלח כמו שצריך. כדאי לרענן את המסך ולנסות שוב" };
  const role = user.role === "owner" ? "owner" : "manager";

  const supabase = await createServerSupabase();
  const [models, employee, stores] = await Promise.all([
    supabase
      .schema("app")
      .from("cellcom_models")
      .select("key, label")
      .eq("is_active", true)
      .returns<Array<{ key: string; label: string }>>(),
    supabase
      .schema("mart")
      .from("employees")
      .select("id, store_id, is_active")
      .eq("id", parsed.data.employeeId)
      .maybeSingle<{ id: number; store_id: number | null; is_active: boolean }>(),
    supabase
      .schema("mart")
      .from("stores")
      .select("id, is_sales_point, is_active")
      .returns<Array<{ id: number; is_sales_point: boolean; is_active: boolean }>>(),
  ]);
  if (models.error || employee.error || stores.error) return { ok: false, message: GENERIC_ERROR };

  const owner = checkSaleOwner({
    role,
    userStoreId: user.branchId,
    employee: employee.data ? { id: employee.data.id, storeId: employee.data.store_id, isActive: employee.data.is_active } : null,
    storeId: parsed.data.storeId ?? null,
    branchIds: new Set((stores.data ?? []).filter((s) => s.is_sales_point && s.is_active).map((s) => s.id)),
  });
  const checked = validateSale(parsed.data, {
    today: todayInIsrael(),
    models: new Map((models.data ?? []).map((m) => [m.key, m.label])),
    maxDaysBack: null,
  });
  if (!owner.ok || !checked.ok) {
    return { ok: false, message: "יש שדות שצריך לתקן", errors: { ...(checked.ok ? {} : checked.errors), ...(owner.ok ? {} : owner.errors) } };
  }

  const { data: row, error } = await supabase
    .schema("app")
    .from("cellcom_sales")
    .insert({ ...checked.sale, employee_id: owner.employeeId, store_id: owner.storeId, status: "active" })
    .select("id")
    .single<{ id: number }>();

  if (error) {
    if (error.code === UNIQUE_VIOLATION) {
      return {
        ok: false,
        message: "המכשיר הזה כבר רשום כמכירה",
        errors: { imei: "ה-IMEI הזה כבר רשום כמכירה פעילה. אפשר למצוא אותה ברשימת העסקאות; אם היא שגויה, מבטלים אותה ורושמים מחדש" },
      };
    }
    if (error.code === NOT_ALLOWED) return { ok: false, message: "אין לך הרשאה לרשום מכירה בסניף הזה" };
    if (error.code === FOREIGN_KEY_VIOLATION) return { ok: false, message: "העובד, הסניף או הדגם שנבחרו כבר לא קיימים. כדאי לרענן את המסך" };
    return { ok: false, message: GENERIC_ERROR };
  }

  // המכירה כבר נשמרה, והטריגר במסד רשם את השורה ביומן (כולל מי הקליד). כישלון ברישום
  // הנוסף לא מבטל אותה, כי ניסיון חוזר היה נתקל ב-IMEI כפול.
  try {
    await writeAudit(supabase, {
      action: "cellcom_sale.create_for_employee",
      entity: "app.cellcom_sales",
      entityId: String(row.id),
      summary: `מכירת סלקום נרשמה בידי ${role === "owner" ? "הבעלים" : "מנהל הסניף"} בשביל עובד`,
      meta: { employee_id: owner.employeeId, store_id: owner.storeId, sale_date: checked.sale.sale_date },
    });
  } catch {
    // נשען על הטריגר.
  }

  revalidateCellcom();
  return {
    ok: true,
    sale: { id: row.id, modelText: checked.sale.model_text, amount: checked.sale.amount, imeiTail: checked.sale.serial.slice(-4) },
  };
}

// ───────────────────────── ביטול מכירה (בעלים, מנהל) ─────────────────────────

const voidSchema = z.object({ id: z.number().int().positive(), reason: z.string().max(400) });

/** ביטול הוא שינוי סטטוס עם סיבה, לא מחיקה. השורה נשארת ונראית ברשימה כמבוטלת. */
export async function voidSale(input: unknown): Promise<ActionResult> {
  await requireModule("cellcom");
  const parsed = voidSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "הבקשה לא תקינה" };
  const reason = checkVoidReason(parsed.data.reason);
  if (!reason.ok) return { ok: false, message: reason.message };

  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .schema("app")
    .from("cellcom_sales")
    .update({ status: "void", void_reason: reason.reason })
    .eq("id", parsed.data.id)
    .eq("status", "active")
    .select("id")
    .returns<Array<{ id: number }>>();
  if (error) return { ok: false, message: GENERIC_ERROR };
  if (!data || data.length === 0) {
    return { ok: false, message: "המכירה לא נמצאה, כבר בוטלה, או שאינה בסניף שלך" };
  }

  try {
    await writeAudit(supabase, {
      action: "cellcom_sale.void",
      entity: "app.cellcom_sales",
      entityId: String(parsed.data.id),
      summary: `מכירת סלקום בוטלה: ${reason.reason}`,
    });
  } catch {
    revalidateCellcom();
    return { ok: false, message: "המכירה בוטלה, אבל הרישום ביומן נכשל. כדאי לעדכן את מנהל המערכת" };
  }
  revalidateCellcom();
  return { ok: true };
}

// ───────────────────────── דגמים (בעלים) ─────────────────────────

const addModelsSchema = z.object({ lines: z.string().min(1).max(8000) });

/**
 * הוספת דגמים: שורה לכל דגם, ואפשר להוסיף מחיר אחרי פסיק ("iPhone 17 256 — Black, 3800").
 * דגם שכבר קיים מתעדכן (שם ומחיר) וחוזר להיות פעיל.
 */
export async function addModels(input: unknown): Promise<ActionResult<{ saved: number }>> {
  await requireRole("owner");
  const parsed = addModelsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "צריך להקליד לפחות דגם אחד" };

  const rows = new Map<string, { key: string; label: string; sale_price: number | null; is_active: boolean }>();
  for (const rawLine of parsed.data.lines.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    let label = line;
    let price: number | null = null;
    const comma = line.lastIndexOf(",");
    if (comma !== -1) {
      const maybePrice = parseAmount(line.slice(comma + 1).trim());
      if (maybePrice !== null) {
        price = maybePrice;
        label = line.slice(0, comma).trim();
      }
    }
    if (label.length < 2 || label.length > 80) {
      return { ok: false, message: `שם הדגם "${label.slice(0, 30)}" קצר או ארוך מדי (2 עד 80 תווים)` };
    }
    const key = keyForText(label);
    rows.set(key, { key, label, sale_price: price, is_active: true });
  }
  if (rows.size === 0) return { ok: false, message: "צריך להקליד לפחות דגם אחד" };
  if (rows.size > 200) return { ok: false, message: "אפשר להוסיף עד 200 דגמים בפעם אחת" };

  const supabase = await createServerSupabase();
  const { error } = await supabase.schema("app").from("cellcom_models").upsert([...rows.values()], { onConflict: "key" });
  if (error) return { ok: false, message: GENERIC_ERROR };
  revalidateCellcom();
  return { ok: true, saved: rows.size };
}

const updateModelSchema = z.object({
  key: z.string().min(1).max(120),
  isActive: z.boolean().optional(),
  salePrice: z.union([z.string().max(20), z.null()]).optional(),
});

/** הפעלה או הסתרה של דגם מהטופס, ועדכון מחיר ברירת המחדל. דגם לא נמחק, כי מכירות מפנות אליו. */
export async function updateModel(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = updateModelSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "הבקשה לא תקינה" };

  const patch: { is_active?: boolean; sale_price?: number | null } = {};
  if (parsed.data.isActive !== undefined) patch.is_active = parsed.data.isActive;
  if (parsed.data.salePrice !== undefined) {
    if (parsed.data.salePrice === null || parsed.data.salePrice.trim() === "") patch.sale_price = null;
    else {
      const price = parseAmount(parsed.data.salePrice);
      if (price === null) return { ok: false, message: "המחיר צריך להיות מספר" };
      patch.sale_price = price;
    }
  }
  if (Object.keys(patch).length === 0) return { ok: true };

  const supabase = await createServerSupabase();
  const { error } = await supabase.schema("app").from("cellcom_models").update(patch).eq("key", parsed.data.key);
  if (error) return { ok: false, message: GENERIC_ERROR };
  revalidateCellcom();
  return { ok: true };
}

// ───────────────────────── תעריפי עמלה (בעלים) ─────────────────────────

const rateSchema = z.object({
  validFrom: z.string().max(10),
  amount: z.string().max(20),
  note: z.string().max(200).optional(),
});

/** תעריף עמלה חדש מתאריך מסוים. תעריף קיים לאותו תאריך מוחלף. */
export async function saveCommissionRate(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = rateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "הבקשה לא תקינה" };
  if (!isIsoDate(parsed.data.validFrom)) return { ok: false, message: "צריך לבחור ממתי התעריף חל" };
  const amount = parseAmount(parsed.data.amount);
  if (amount === null || amount < 0) return { ok: false, message: "העמלה ליחידה צריכה להיות מספר, אפס או יותר" };
  if (amount > 10_000) return { ok: false, message: "העמלה ליחידה גבוהה מדי. כדאי לבדוק את המספר" };

  const supabase = await createServerSupabase();
  const { error } = await supabase
    .schema("app")
    .from("cellcom_commission_rates")
    .upsert(
      { valid_from: parsed.data.validFrom, amount_per_unit: Math.round(amount * 100) / 100, note: parsed.data.note?.trim() || null },
      { onConflict: "valid_from" },
    );
  if (error) return { ok: false, message: GENERIC_ERROR };

  await writeAudit(supabase, {
    action: "cellcom_rate.save",
    entity: "app.cellcom_commission_rates",
    entityId: parsed.data.validFrom,
    summary: `תעריף עמלת סלקום נקבע מ-${parsed.data.validFrom}`,
  });
  revalidateCellcom();
  return { ok: true };
}

const deleteRateSchema = z.object({ validFrom: z.string().max(10) });

export async function deleteCommissionRate(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = deleteRateSchema.safeParse(input);
  if (!parsed.success || !isIsoDate(parsed.data.validFrom)) return { ok: false, message: "הבקשה לא תקינה" };

  const supabase = await createServerSupabase();
  const { error } = await supabase.schema("app").from("cellcom_commission_rates").delete().eq("valid_from", parsed.data.validFrom);
  if (error) return { ok: false, message: GENERIC_ERROR };

  await writeAudit(supabase, {
    action: "cellcom_rate.delete",
    entity: "app.cellcom_commission_rates",
    entityId: parsed.data.validFrom,
    summary: `תעריף עמלת סלקום מ-${parsed.data.validFrom} נמחק`,
  });
  revalidateCellcom();
  return { ok: true };
}

// ───────────────────────── המפיץ (בעלים) ─────────────────────────

const distributorSchema = z.object({ supplierId: z.union([z.number().int().positive(), z.null()]) });

/** קובע איזה ספק הוא המפיץ שמזכה על מכירות סלקום, לחישוב "מה חייבים לנו". */
export async function setDistributor(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = distributorSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "הבקשה לא תקינה" };

  const supabase = await createServerSupabase();
  const { error } =
    parsed.data.supplierId === null
      ? await supabase.schema("app").from("settings").delete().eq("key", DISTRIBUTOR_SETTING_KEY)
      : await supabase
          .schema("app")
          .from("settings")
          .upsert(
            {
              key: DISTRIBUTOR_SETTING_KEY,
              value_type: "number",
              value_number: parsed.data.supplierId,
              label: "הספק שמזכה על מכירות סלקום (המפיץ)",
            },
            { onConflict: "key" },
          );
  if (error) return { ok: false, message: GENERIC_ERROR };
  revalidateCellcom();
  return { ok: true };
}

// ───────────────────────── כינויי דגמים (בעלים) ─────────────────────────

const aliasSchema = z.object({ itemName: z.string().min(1).max(200), modelKey: z.string().min(1).max(120) });

/**
 * משייך שם מקובץ המלאי לדגם ברשימה: שומר כינוי לפעמים הבאות,
 * ומעדכן את השורות של הצילום האחרון שנושאות את השם הזה.
 */
export async function assignAlias(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = aliasSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "צריך לבחור דגם" };
  const aliasKey = keyForText(parsed.data.itemName);
  if (aliasKey === parsed.data.modelKey) return { ok: false, message: "השם הזה כבר מזוהה כדגם הזה" };

  const supabase = await createServerSupabase();
  const { error } = await supabase
    .schema("app")
    .from("cellcom_model_aliases")
    .upsert(
      { alias_key: aliasKey, model_key: parsed.data.modelKey, note: parsed.data.itemName.slice(0, 200) },
      { onConflict: "alias_key" },
    );
  if (error) {
    return { ok: false, message: error.code === FOREIGN_KEY_VIOLATION ? "הדגם שנבחר כבר לא ברשימה" : GENERIC_ERROR };
  }

  const { data: snapshot } = await supabase
    .schema("app")
    .from("cellcom_stock_snapshots")
    .select("id")
    .order("snapshot_date", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle<{ id: number }>();
  if (snapshot) {
    const { error: updateError } = await supabase
      .schema("app")
      .from("cellcom_stock_items")
      .update({ model_key: parsed.data.modelKey })
      .eq("snapshot_id", snapshot.id)
      .eq("item_name", parsed.data.itemName)
      .is("model_key", null);
    if (updateError) return { ok: false, message: "הכינוי נשמר, אבל המלאי הנוכחי לא התעדכן. העלאה חוזרת של הקובץ תתקן" };
  }
  revalidateCellcom();
  return { ok: true };
}

const deleteAliasSchema = z.object({ aliasKey: z.string().min(1).max(200) });

export async function deleteAlias(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = deleteAliasSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "הבקשה לא תקינה" };
  const supabase = await createServerSupabase();
  const { error } = await supabase.schema("app").from("cellcom_model_aliases").delete().eq("alias_key", parsed.data.aliasKey);
  if (error) return { ok: false, message: GENERIC_ERROR };
  revalidateCellcom();
  return { ok: true };
}

// ───────────────────────── העלאת קובץ מלאי (בעלים) ─────────────────────────

export type UploadStockResult = ActionResult<{ items: number; unmatched: number; skipped: number; snapshotDate: string }>;

/**
 * מעלה דוח מלאי סלקום: הדוח כפי שיורד מקומקס, קובץ אקסל (xlsx) או CSV. אותו קובץ לא נטען פעמיים.
 * הצילום וכל שורותיו נכתבים בקריאה אחת ל-app.save_cellcom_stock_snapshot: הכול או כלום,
 * בלי צילום שנשאר בלי שורות.
 */
export async function uploadStock(formData: FormData): Promise<UploadStockResult> {
  await requireRole("owner");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { ok: false, message: "צריך לבחור קובץ" };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, message: `הקובץ גדול מדי לדוח מלאי של סלקום (עד ${MAX_UPLOAD_LABEL}). האם נבחר הקובץ הנכון?` };

  const bytes = new Uint8Array(await file.arrayBuffer());
  // xlsx מומר לטבלת טקסט ונקרא כמו CSV. הדוח כפי שיורד מקומקס (טבלת HTML) נקרא ישירות.
  const kind = sniffFileKind(bytes);
  if (kind === "legacy-xls") return { ok: false, message: LEGACY_XLS_MESSAGE };
  const decoded = kind === "xlsx" ? await xlsxBytesToTableText(bytes) : decodeStockBytes(bytes);
  if (!decoded.ok) return decoded;
  const parsed = parseStockText(decoded.text);
  if (!parsed.ok) return parsed;
  const stock = parsed.stock;

  const supabase = await createServerSupabase();
  const [stores, models, aliases] = await Promise.all([
    supabase.schema("mart").from("stores").select("id, comax_code").returns<Array<{ id: number; comax_code: number }>>(),
    supabase.schema("app").from("cellcom_models").select("key").returns<Array<{ key: string }>>(),
    supabase.schema("app").from("cellcom_model_aliases").select("alias_key, model_key").returns<Array<{ alias_key: string; model_key: string }>>(),
  ]);
  if (stores.error || models.error || aliases.error) return { ok: false, message: GENERIC_ERROR };

  const storeByCode = new Map((stores.data ?? []).map((s) => [s.comax_code, s.id]));
  const unknownWarehouses = [...new Set(stock.items.map((i) => i.warehouseCode).filter((code) => !storeByCode.has(code)))];
  if (unknownWarehouses.length > 0) {
    return {
      ok: false,
      message: `בקובץ יש מחסנים שלא מוגדרים במערכת: ${unknownWarehouses.join(", ")}. צריך להוסיף אותם בהגדרות ולהעלות שוב`,
    };
  }

  const catalog = new Set((models.data ?? []).map((m) => m.key));
  const aliasMap = new Map((aliases.data ?? []).map((a) => [a.alias_key, a.model_key]));
  const snapshotDate = stock.snapshotDate ?? todayInIsrael();
  if (snapshotDate > todayInIsrael()) return { ok: false, message: "תאריך הדוח בקובץ עתידי. כדאי לבדוק את הקובץ" };

  let unmatched = 0;
  const items = stock.items.map((item) => {
    const match = matchModel(item.itemName, catalog, aliasMap);
    if (match.modelKey === null) unmatched++;
    return {
      // כל המחסנים נבדקו למעלה מול הרשימה, ולכן המזהה קיים.
      store_id: storeByCode.get(item.warehouseCode) as number,
      sku: item.sku,
      item_name: item.itemName,
      model_key: match.modelKey,
      qty: item.qty,
      unit_price: item.unitPrice,
    };
  });
  if (items.length === 0) return { ok: false, message: "בקובץ אין שורות מלאי. כדאי לבדוק שנבחר הקובץ הנכון" };

  const { error } = await supabase.schema("app").rpc(
    "save_cellcom_stock_snapshot",
    stockSnapshotArgs({
      snapshotDate,
      sourceFile: file.name.slice(0, 200) || "קובץ מלאי",
      sourceHash: createHash("sha256").update(bytes).digest("hex"),
      totalQty: stock.totalQty,
      totalValue: stock.totalValue,
      items,
    }),
  );
  if (error) {
    if (error.code === UNIQUE_VIOLATION) {
      return { ok: false, message: "הקובץ הזה כבר הועלה, והמלאי שבו כבר במערכת. אין צורך להעלות אותו שוב. אם המלאי השתנה, מורידים דוח חדש מקומקס ומעלים אותו" };
    }
    if (error.code === INVALID_PARAMETER) return { ok: false, message: "תאריך הדוח בקובץ עתידי, או שאין בו שורות מלאי. כדאי לבדוק את הקובץ" };
    if (error.code === NOT_ALLOWED) return { ok: false, message: "רק בעל העסק רשאי להעלות דוח מלאי" };
    if (error.code === FOREIGN_KEY_VIOLATION) return { ok: false, message: "אחד המחסנים או הדגמים בקובץ כבר לא קיים במערכת. הקובץ לא נקלט; כדאי לרענן ולנסות שוב" };
    return { ok: false, message: "שמירת המלאי נכשלה, והקובץ לא נקלט. כדאי לנסות שוב" };
  }

  revalidateCellcom();
  return { ok: true, items: items.length, unmatched, skipped: stock.skippedRows, snapshotDate };
}
