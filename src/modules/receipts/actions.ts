"use server";

/**
 * פעולות השרת של מודול קליטות.
 *
 * כל פונקציה מיוצאת מתחילה בשומר, מאמתת קלט ב-zod, בודקת את הכלל העסקי ב-domain,
 * כותבת, רושמת ביומן ומרעננת את המסכים. המערכת רק רושמת את ההחלטה ועוקבת אחרי
 * הביצוע; היא לא מפיקה מסמכים ולא שולחת הודעות (ARCHITECTURE סעיף 8).
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireModule, requireRole } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { createServerSupabase } from "@/lib/supabase/server";
import { ACTION_LABELS, rankTransferTargets, validateDecision } from "./domain/decision";
import { toReceiptLine } from "./domain/receipt-status";
import { MIN_SOLD_PCT_DEFINITION, SETTING_KEYS, readSettings, validateDeadline, validateSettings } from "./domain/settings";
import { RECEIPT_ALERT_COLUMNS, type ActionResult, type ReceiptAlertRow, type SettingRow, type StoreRow } from "./types";

const GENERIC_ERROR = "הפעולה לא נשמרה. נסו שוב, ואם זה חוזר פנו למנהל המערכת.";
const BAD_INPUT = "משהו בנתונים שנשלחו לא תקין. רעננו את המסך ונסו שוב.";

function refresh() {
  revalidatePath("/receipts", "layout");
}

const id = z.number().int().positive();

const decisionSchema = z.object({
  lineId: id,
  action: z.enum(["return_to_supplier", "discount", "transfer", "keep"]),
  targetStoreId: id.nullish(),
  discountPct: z.number().nullish(),
  note: z.string().max(1000).nullish(),
});

/** רושם החלטה על שורת קליטה. ההחלטה חלה על כל מה שנשאר בשורה. */
export async function decideOnLine(input: unknown): Promise<ActionResult> {
  await requireModule("receipts");
  const parsed = decisionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: BAD_INPUT };
  const data = parsed.data;

  try {
    const supabase = await createServerSupabase();
    const [line, settings, stores] = await Promise.all([
      supabase
        .schema("app")
        .from("receipt_alerts")
        .select(RECEIPT_ALERT_COLUMNS)
        .eq("receipt_line_id", data.lineId)
        .maybeSingle<ReceiptAlertRow>(),
      supabase.schema("app").from("settings").select("key, value_number").like("key", "receipts.%").returns<SettingRow[]>(),
      supabase.schema("mart").from("stores").select("id, name, kind, is_active, display_order").returns<StoreRow[]>(),
    ]);
    if (line.error || settings.error || stores.error) return { ok: false, message: GENERIC_ERROR };
    if (!line.data) return { ok: false, message: "השורה לא נמצאה. ייתכן שהרשימה התעדכנה; רעננו את המסך." };

    const current = toReceiptLine(line.data, readSettings(settings.data ?? []));
    const storeInfo = (stores.data ?? []).map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.kind,
      isActive: s.is_active,
      displayOrder: s.display_order,
    }));
    const checked = validateDecision(data, {
      status: current.status,
      lineStoreId: current.storeId,
      transferStoreIds: rankTransferTargets(current.productId, current.storeId, storeInfo, []).map((t) => t.storeId),
    });
    if (!checked.ok) return checked;

    const { data: inserted, error } = await supabase
      .schema("app")
      .from("receipt_decisions")
      .insert({
        receipt_line_id: current.lineId,
        action: checked.decision.action,
        target_store_id: checked.decision.targetStoreId,
        note: checked.decision.note,
      })
      .select("id")
      .single<{ id: number }>();
    if (error || !inserted) return { ok: false, message: GENERIC_ERROR };

    await writeAudit(supabase, {
      action: "receipt_decision.create",
      entity: "app.receipt_decisions",
      entityId: String(inserted.id),
      summary: `החלטה על שורת קליטה: ${ACTION_LABELS[checked.decision.action]}`,
      meta: { receipt_line_id: current.lineId, action: checked.decision.action },
    });
    refresh();
    return { ok: true };
  } catch {
    return { ok: false, message: GENERIC_ERROR };
  }
}

const executionSchema = z.object({ decisionId: id });

async function setExecution(input: unknown, execution: "done" | "canceled"): Promise<ActionResult> {
  const parsed = executionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: BAD_INPUT };

  try {
    const supabase = await createServerSupabase();
    // רק החלטה שעדיין ממתינה משתנה; שעת הביצוע ומי ביצע נקבעים במסד.
    const { data, error } = await supabase
      .schema("app")
      .from("receipt_decisions")
      .update({ execution })
      .eq("id", parsed.data.decisionId)
      .eq("execution", "pending")
      .select("id")
      .returns<Array<{ id: number }>>();
    if (error) return { ok: false, message: GENERIC_ERROR };
    if (!data || data.length === 0) {
      return { ok: false, message: "ההחלטה הזאת כבר לא ממתינה לביצוע. רעננו את המסך." };
    }

    await writeAudit(supabase, {
      action: execution === "done" ? "receipt_decision.done" : "receipt_decision.cancel",
      entity: "app.receipt_decisions",
      entityId: String(parsed.data.decisionId),
      summary: execution === "done" ? "החלטה על קליטה סומנה כבוצעה" : "החלטה על קליטה בוטלה",
    });
    refresh();
    return { ok: true };
  } catch {
    return { ok: false, message: GENERIC_ERROR };
  }
}

/** מסמן שהחלטה בוצעה בפועל. */
export async function markDecisionDone(input: unknown): Promise<ActionResult> {
  await requireModule("receipts");
  return setExecution(input, "done");
}

/** מבטל החלטה שעוד לא בוצעה. השורה חוזרת למצב שלפני ההחלטה. */
export async function cancelDecision(input: unknown): Promise<ActionResult> {
  await requireModule("receipts");
  return setExecution(input, "canceled");
}

const deadlineSchema = z.object({
  receiptId: id,
  deadline: z.string().max(10),
  reason: z.string().max(1000),
});

/** קובע תאריך אחרון להחזרה לתעודה אחת, במקום ברירת המחדל. */
export async function setReturnDeadline(input: unknown): Promise<ActionResult> {
  await requireModule("receipts");
  const parsed = deadlineSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: BAD_INPUT };
  const { receiptId, deadline, reason } = parsed.data;

  try {
    const supabase = await createServerSupabase();
    const { data: line, error: lineError } = await supabase
      .schema("app")
      .from("receipt_alerts")
      .select("receipt_id, received_on")
      .eq("receipt_id", receiptId)
      .limit(1)
      .maybeSingle<{ receipt_id: number; received_on: string }>();
    if (lineError) return { ok: false, message: GENERIC_ERROR };
    if (!line) return { ok: false, message: "התעודה לא נמצאה. רעננו את המסך." };

    const checked = validateDeadline(line.received_on, deadline, reason);
    if (!checked.ok) return checked;

    const { error } = await supabase
      .schema("app")
      .from("receipt_overrides")
      .upsert({ receipt_id: receiptId, return_deadline: deadline, reason: reason.trim() }, { onConflict: "receipt_id" });
    if (error) return { ok: false, message: GENERIC_ERROR };

    await writeAudit(supabase, {
      action: "receipt_override.set",
      entity: "app.receipt_overrides",
      entityId: String(receiptId),
      summary: "שונה התאריך האחרון להחזרה של תעודת כניסה",
      meta: { return_deadline: deadline },
    });
    refresh();
    return { ok: true };
  } catch {
    return { ok: false, message: GENERIC_ERROR };
  }
}

const settingsSchema = z.object({
  returnWindowDays: z.number(),
  alertDaysBefore: z.number(),
  minUnitCost: z.number(),
  minSoldPct: z.number(),
});

/** שומר את הגדרות המודול. בעלים בלבד, כמו מדיניות הכתיבה של app.settings. */
export async function saveReceiptSettings(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "ממלאים מספר בכל אחד מהשדות." };
  const checked = validateSettings(parsed.data);
  if (!checked.ok) return checked;

  try {
    const supabase = await createServerSupabase();
    const settings = () => supabase.schema("app").from("settings");
    const update = (key: string, value: number) =>
      settings().update({ value_number: value }).eq("key", key).select("key").returns<Array<{ key: string }>>();

    // שלושת הערכים שאושרו קיימים במסד מההגירה. לאחוז המכירה אין עדיין שורה, ולכן upsert.
    const results = await Promise.all([
      update(SETTING_KEYS.returnWindowDays, parsed.data.returnWindowDays),
      update(SETTING_KEYS.alertDaysBefore, parsed.data.alertDaysBefore),
      update(SETTING_KEYS.minUnitCost, parsed.data.minUnitCost),
      settings()
        .upsert(
          {
            key: SETTING_KEYS.minSoldPct,
            value_type: "number",
            value_number: parsed.data.minSoldPct,
            label: MIN_SOLD_PCT_DEFINITION.label,
            unit: MIN_SOLD_PCT_DEFINITION.unit,
            min_value: MIN_SOLD_PCT_DEFINITION.min,
            max_value: MIN_SOLD_PCT_DEFINITION.max,
            read_roles: ["owner", "buyer"],
          },
          { onConflict: "key" },
        )
        .select("key")
        .returns<Array<{ key: string }>>(),
    ]);
    if (results.some((result) => result.error)) return { ok: false, message: GENERIC_ERROR };
    if (results.some((result) => !result.data || result.data.length === 0)) {
      return { ok: false, message: "אחת ההגדרות חסרה במסד ולכן לא נשמרה. פנו למנהל המערכת." };
    }

    await writeAudit(supabase, {
      action: "receipt_settings.update",
      entity: "app.settings",
      entityId: "receipts",
      summary: "עודכנו הגדרות מודול הקליטות",
      meta: {
        return_window_days: parsed.data.returnWindowDays,
        alert_days_before: parsed.data.alertDaysBefore,
        min_unit_cost: parsed.data.minUnitCost,
        min_sold_pct: parsed.data.minSoldPct,
      },
    });
    refresh();
    return { ok: true };
  } catch {
    return { ok: false, message: GENERIC_ERROR };
  }
}
