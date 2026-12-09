"use server";

/**
 * פעולות השרת של מודול השכר.
 *
 * כל פעולה: שומר, אימות קלט ב-zod, בדיקה שהתקופה לא נסגרה, כתיבה, רישום ביומן
 * (בלי סכומי שכר בתקציר), ורענון המסכים. התוצאה היא הודעה בעברית, לא שגיאה גולמית.
 *
 * המסד הוא המקור היחיד לכללים ולתעריפים; אין כאן ערכי ברירת מחדל לשכר.
 * אף כתיבה כאן לא הורצה מול מסד. שלוש פעולות כותבות ליותר מטבלה אחת בלי
 * טרנזקציה (פתיחת תקופה, שמירת כלל, סגירת תקופה); הסדר נבחר כך שכישלון באמצע
 * לא ישאיר מצב שמשנה שכר בשקט, והן מסומנות בהערה. עדיף להעביר אותן לפונקציות במסד.
 */
import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { requireModule, requireRole } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { toResultColumns } from "./domain/frozen";
import { daysElapsedFor } from "./domain/payroll";
import { checkTiers, monthLabel, newPeriodFields } from "./domain/rules";
import { getPayrollScreen } from "./queries";
import { toNumber, type ActionResult, type BonusRuleRow, type PeriodRateRow, type PeriodRow } from "./types";

const id = z.coerce.number().int().positive();
const money = z.coerce.number().finite().min(0).max(10_000_000);
const optionalMoney = z.union([z.literal(""), z.null(), money]).transform((v) => (v === "" || v === null ? null : v));
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "תאריך לא תקין");
const scope = z.enum(["agent", "manager"]);

const fail = (message: string): ActionResult => ({ ok: false, message });
const INVALID = "הפרטים שהוזנו לא תקינים. בדקו את השדות ונסו שוב.";
const WRITE_FAILED = "השמירה נכשלה. נסו שוב; אם זה חוזר, פנו למנהל המערכת.";

function refresh() {
  revalidatePath("/payroll", "layout");
  revalidatePath("/portal");
}

async function readPeriod(supabase: SupabaseClient, periodId: number): Promise<PeriodRow | null> {
  const { data } = await supabase
    .schema("app")
    .from("payroll_periods")
    .select("id, month, days_in_month, days_elapsed, data_from, data_to, ratio_yellow, ratio_red, status, closed_at, notes")
    .eq("id", periodId)
    .maybeSingle<PeriodRow>();
  return data ?? null;
}

/** תקופה שאפשר לכתוב אליה: קיימת ולא נסגרה. */
async function openPeriod(supabase: SupabaseClient, periodId: number): Promise<PeriodRow | ActionResult> {
  const period = await readPeriod(supabase, periodId);
  if (!period) return fail("התקופה לא נמצאה.");
  if (period.status === "closed") return fail("התקופה נסגרה, והתוצאות שלה קפואות. אי אפשר לשנות אותה.");
  return period;
}

const isResult = (value: PeriodRow | ActionResult): value is ActionResult => "ok" in value;

// ───────────────────────── תקופות ─────────────────────────

const createPeriodSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "חודש לא תקין"),
  copyFromPrevious: z.boolean(),
});

/**
 * פותח תקופה חדשה כטיוטה. מספר הימים נגזר מהלוח ולא מועתק מהתקופה הקודמת.
 * עם copyFromPrevious מועתקים התעריפים, התקרות, ספי היחס, הכללים והמדרגות של
 * התקופה האחרונה שלפניה.
 * לא בטרנזקציה: אם ההעתקה נכשלת באמצע, התקופה החדשה נמחקת (והמחיקה גוררת את מה
 * שכבר הועתק), כך שלא נשארת תקופה עם חצי מהכללים.
 */
export async function createPeriod(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = createPeriodSchema.safeParse(input);
  if (!parsed.success) return fail(INVALID);
  const month = `${parsed.data.month}-01`;
  const supabase = await createServerSupabase();
  const app = supabase.schema("app");

  const existing = await app.from("payroll_periods").select("id").eq("month", month).maybeSingle();
  if (existing.data) return fail(`כבר קיימת תקופה ל${monthLabel(month)}.`);

  let previous: PeriodRow | null = null;
  if (parsed.data.copyFromPrevious) {
    const prev = await app
      .from("payroll_periods")
      .select("id, month, days_in_month, days_elapsed, data_from, data_to, ratio_yellow, ratio_red, status, closed_at, notes")
      .lt("month", month)
      .order("month", { ascending: false })
      .limit(1)
      .maybeSingle<PeriodRow>();
    if (prev.error) return fail(WRITE_FAILED);
    previous = prev.data ?? null;
    if (!previous) return fail("אין תקופה קודמת להעתיק ממנה. פתחו תקופה ריקה והגדירו כללים.");
  }

  const fields = newPeriodFields(
    month,
    previous ? { ratioYellow: toNumber(previous.ratio_yellow), ratioRed: toNumber(previous.ratio_red) } : null,
  );
  const created = await app.from("payroll_periods").insert(fields).select("id").single<{ id: number }>();
  if (created.error || !created.data) return fail(WRITE_FAILED);
  const periodId = created.data.id;

  let copiedRules = 0;
  if (previous) {
    const undo = async () => {
      await app.from("payroll_periods").delete().eq("id", periodId);
      return fail("העתקת הכללים מהתקופה הקודמת נכשלה, והתקופה החדשה לא נפתחה. נסו שוב.");
    };
    const [rates, rules] = await Promise.all([
      app.from("payroll_period_rates").select("period_id, pay_scope, hourly_rate, base_amount, cap_amount").eq("period_id", previous.id),
      app
        .from("bonus_rules")
        .select("id, period_id, pay_scope, store_id, category_key, min_profit_pct, sort_order, bonus_rule_tiers(threshold, payout)")
        .eq("period_id", previous.id),
    ]);
    if (rates.error || rules.error) return undo();

    const rateRows = (rates.data ?? []) as PeriodRateRow[];
    if (rateRows.length > 0) {
      const { error } = await app.from("payroll_period_rates").insert(
        rateRows.map((r) => ({
          period_id: periodId,
          pay_scope: r.pay_scope,
          hourly_rate: r.hourly_rate,
          base_amount: r.base_amount,
          cap_amount: r.cap_amount,
        })),
      );
      if (error) return undo();
    }

    for (const rule of (rules.data ?? []) as BonusRuleRow[]) {
      const inserted = await app
        .from("bonus_rules")
        .insert({
          period_id: periodId,
          pay_scope: rule.pay_scope,
          store_id: rule.store_id,
          category_key: rule.category_key,
          min_profit_pct: rule.min_profit_pct,
          sort_order: rule.sort_order,
        })
        .select("id")
        .single<{ id: number }>();
      if (inserted.error || !inserted.data) return undo();
      const tiers = rule.bonus_rule_tiers ?? [];
      if (tiers.length > 0) {
        const { error } = await app
          .from("bonus_rule_tiers")
          .insert(tiers.map((t) => ({ rule_id: inserted.data.id, threshold: t.threshold, payout: t.payout })));
        if (error) return undo();
      }
      copiedRules += 1;
    }
  }

  await writeAudit(supabase, {
    action: "payroll_period.create",
    entity: "app.payroll_periods",
    entityId: String(periodId),
    summary: previous
      ? `נפתחה תקופת שכר ל${monthLabel(month)}, עם העתקה מ${monthLabel(previous.month)}`
      : `נפתחה תקופת שכר ריקה ל${monthLabel(month)}`,
    meta: { copied_rules: copiedRules, days_in_month: fields.days_in_month },
  });
  refresh();
  return { ok: true };
}

/** הופך טיוטה לתקופה הפעילה. רק אחת פעילה: קודם סוגרים את הקודמת. */
export async function activatePeriod(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = z.object({ periodId: id }).safeParse(input);
  if (!parsed.success) return fail(INVALID);
  const supabase = await createServerSupabase();
  const app = supabase.schema("app");

  const period = await readPeriod(supabase, parsed.data.periodId);
  if (!period) return fail("התקופה לא נמצאה.");
  if (period.status !== "draft") return fail("רק טיוטה אפשר להפעיל.");

  const [active, rules] = await Promise.all([
    app.from("payroll_periods").select("id, month").eq("status", "active").maybeSingle<{ id: number; month: string }>(),
    app.from("bonus_rules").select("id", { count: "exact", head: true }).eq("period_id", period.id),
  ]);
  if (active.data) return fail(`${monthLabel(active.data.month)} עדיין פעילה. סגרו אותה לפני שמפעילים תקופה חדשה.`);
  if (rules.error || (rules.count ?? 0) === 0) return fail("לתקופה אין כללי בונוס. הגדירו כללים לפני שמפעילים אותה.");

  const { error } = await app.from("payroll_periods").update({ status: "active" }).eq("id", period.id).eq("status", "draft");
  if (error) return fail(WRITE_FAILED);

  await writeAudit(supabase, {
    action: "payroll_period.activate",
    entity: "app.payroll_periods",
    entityId: String(period.id),
    summary: `תקופת השכר ${monthLabel(period.month)} הופעלה`,
  });
  refresh();
  return { ok: true };
}

/**
 * "הנתונים מעודכנים עד": המקום היחיד שקובע כמה ימים עברו בתקופה, וממנו הצפי.
 * (במערכת הישנה ארבעה מקומות כתבו את המספר הזה, אחד מהם בכל טעינת עמוד.)
 */
export async function setDataDate(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = z.object({ periodId: id, dataTo: isoDate }).safeParse(input);
  if (!parsed.success) return fail(INVALID);
  const supabase = await createServerSupabase();
  const period = await openPeriod(supabase, parsed.data.periodId);
  if (isResult(period)) return period;
  if (parsed.data.dataTo.slice(0, 7) !== period.month.slice(0, 7)) {
    return fail(`התאריך צריך להיות בתוך ${monthLabel(period.month)}.`);
  }

  const daysElapsed = daysElapsedFor(period.month, parsed.data.dataTo);
  const { error } = await supabase
    .schema("app")
    .from("payroll_periods")
    .update({ data_to: parsed.data.dataTo, days_elapsed: daysElapsed })
    .eq("id", period.id);
  if (error) return fail(WRITE_FAILED);

  await writeAudit(supabase, {
    action: "payroll_period.set_data_date",
    entity: "app.payroll_periods",
    entityId: String(period.id),
    summary: `עודכן התאריך שעד אליו יש נתונים ב${monthLabel(period.month)}`,
    meta: { data_to: parsed.data.dataTo, days_elapsed: daysElapsed },
  });
  refresh();
  return { ok: true };
}

/**
 * סוגר תקופה: מחשב פעם אחרונה, שומר את התוצאה של כל עובד כשורה קפואה, ומסמן
 * את התקופה כסגורה. מאותו רגע המסכים קוראים את השורות השמורות ולא מחשבים.
 * לא נסגרת תקופה שיש בה עובד שלא חושב.
 * לא בטרנזקציה: התוצאות נכתבות לפני שינוי הסטטוס. אם שינוי הסטטוס נכשל, התקופה
 * נשארת פתוחה והניסיון הבא כותב גרסה חדשה; המסכים קוראים תמיד את הגרסה האחרונה.
 */
export async function closePeriod(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = z.object({ periodId: id }).safeParse(input);
  if (!parsed.success) return fail(INVALID);
  const supabase = await createServerSupabase();
  const app = supabase.schema("app");

  const period = await readPeriod(supabase, parsed.data.periodId);
  if (!period) return fail("התקופה לא נמצאה.");
  if (period.status !== "active") return fail("רק את התקופה הפעילה אפשר לסגור.");
  if (period.days_elapsed < period.days_in_month) {
    return fail("הנתונים עוד לא מגיעים עד סוף החודש. עדכנו את התאריך שעד אליו יש נתונים, ואז סגרו.");
  }

  const screen = await getPayrollScreen(period.id);
  if (screen.problem === "no_rules") return fail("לתקופה אין כללי בונוס, ולכן אין מה לסגור.");
  if (screen.rows.length === 0) return fail("אין עובדים בתקופה.");
  const failed = screen.rows.filter((row) => !row.outcome.ok);
  if (failed.length > 0) {
    return fail(`אי אפשר לסגור: ${failed.length} עובדים לא חושבו. תקנו את מה שחסר להם וסגרו שוב.`);
  }

  const last = await app
    .from("payroll_results")
    .select("version")
    .eq("period_id", period.id)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle<{ version: number }>();
  if (last.error) return fail(WRITE_FAILED);
  const version = (last.data?.version ?? 0) + 1;

  const rows = screen.rows.flatMap((row) =>
    row.outcome.ok
      ? [{ period_id: period.id, employee_id: row.employeeId, version, pay_scope: row.payScope, ...toResultColumns(row.outcome) }]
      : [],
  );
  const written = await app.from("payroll_results").insert(rows);
  if (written.error) return fail("שמירת התוצאות נכשלה, והתקופה נשארה פתוחה. נסו שוב.");

  const closed = await app
    .from("payroll_periods")
    .update({ status: "closed", closed_at: new Date().toISOString() })
    .eq("id", period.id)
    .eq("status", "active");
  if (closed.error) return fail("התוצאות נשמרו, אבל סימון התקופה כסגורה נכשל. נסו לסגור שוב.");

  await writeAudit(supabase, {
    action: "payroll_period.close",
    entity: "app.payroll_periods",
    entityId: String(period.id),
    summary: `תקופת השכר ${monthLabel(period.month)} נסגרה והתוצאות הוקפאו`,
    meta: { employees: rows.length, version },
  });
  refresh();
  return { ok: true };
}

// ───────────────────────── תעריפים וכללים ─────────────────────────

const ratesSchema = z.object({
  periodId: id,
  payScope: scope,
  hourlyRate: optionalMoney,
  baseAmount: optionalMoney,
  capAmount: optionalMoney,
});

/** תעריף שעתי, בסיס חודשי ותקרה לסוג שכר בתקופה. שדה ריק = לא מוגדר (ותקרה ריקה = בלי תקרה). */
export async function saveRates(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = ratesSchema.safeParse(input);
  if (!parsed.success) return fail(INVALID);
  const data = parsed.data;
  if (data.capAmount !== null && data.capAmount <= 0) return fail("תקרה חייבת להיות גדולה מאפס. כדי לבטל תקרה, השאירו את השדה ריק.");
  const supabase = await createServerSupabase();
  const period = await openPeriod(supabase, data.periodId);
  if (isResult(period)) return period;

  const { error } = await supabase.schema("app").from("payroll_period_rates").upsert(
    {
      period_id: period.id,
      pay_scope: data.payScope,
      hourly_rate: data.hourlyRate,
      base_amount: data.baseAmount,
      cap_amount: data.capAmount,
    },
    { onConflict: "period_id,pay_scope" },
  );
  if (error) return fail(WRITE_FAILED);

  await writeAudit(supabase, {
    action: "payroll_rates.save",
    entity: "app.payroll_period_rates",
    entityId: `${period.id}:${data.payScope}`,
    summary: `עודכנו תעריף ותקרה ל${data.payScope === "manager" ? "מנהלים" : "סוכנים"} ב${monthLabel(period.month)}`,
  });
  refresh();
  return { ok: true };
}

const ruleSchema = z.object({
  periodId: id,
  payScope: scope,
  storeId: z.union([z.null(), id]),
  categoryKey: z.string().regex(/^[a-z][a-z0-9_]*$/),
  minProfitPct: z.coerce.number().min(0).max(1),
  tiers: z.array(z.object({ threshold: z.coerce.number(), payout: z.coerce.number() })).max(12),
});

/**
 * שומר כלל בונוס אחד (תקופה, סוג שכר, סניף, קטגוריה) עם המדרגות שלו.
 * לא בטרנזקציה: המדרגות החדשות נכתבות לפני שהישנות נמחקות, כך שכישלון באמצע
 * משאיר כלל עם מדרגות (ישנות וחדשות יחד) ולא כלל ריק שמשלם אפס.
 */
export async function saveRule(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = ruleSchema.safeParse(input);
  if (!parsed.success) return fail(INVALID);
  const data = parsed.data;
  if (data.payScope === "manager" && data.storeId === null) return fail("כלל של מנהל חייב להיות של סניף מסוים.");

  const supabase = await createServerSupabase();
  const app = supabase.schema("app");
  const period = await openPeriod(supabase, data.periodId);
  if (isResult(period)) return period;

  const category = await app
    .from("bonus_categories")
    .select("key, payout, label")
    .eq("key", data.categoryKey)
    .eq("pay_scope", data.payScope)
    .maybeSingle<{ key: string; payout: "fixed" | "percent"; label: string }>();
  if (!category.data) return fail("הקטגוריה לא קיימת לסוג השכר הזה.");

  const checked = checkTiers(data.tiers, category.data.payout);
  if (!checked.ok) return fail(checked.message);

  const rule = await app
    .from("bonus_rules")
    .upsert(
      {
        period_id: period.id,
        pay_scope: data.payScope,
        store_id: data.storeId,
        category_key: data.categoryKey,
        min_profit_pct: data.minProfitPct,
      },
      { onConflict: "period_id,pay_scope,store_id,category_key" },
    )
    .select("id")
    .single<{ id: number }>();
  if (rule.error || !rule.data) return fail(WRITE_FAILED);
  const ruleId = rule.data.id;

  const upserted = await app
    .from("bonus_rule_tiers")
    .upsert(
      checked.tiers.map((t) => ({ rule_id: ruleId, threshold: t.threshold, payout: t.payout })),
      { onConflict: "rule_id,threshold" },
    );
  if (upserted.error) return fail(WRITE_FAILED);
  const removed = await app
    .from("bonus_rule_tiers")
    .delete()
    .eq("rule_id", ruleId)
    .not("threshold", "in", `(${checked.tiers.map((t) => t.threshold).join(",")})`);
  if (removed.error) return fail("המדרגות החדשות נשמרו, אבל מחיקת הישנות נכשלה. פתחו את הכלל ושמרו שוב.");

  await writeAudit(supabase, {
    action: "bonus_rule.save",
    entity: "app.bonus_rules",
    entityId: String(ruleId),
    summary: `עודכן כלל הבונוס "${category.data.label}" ל${data.payScope === "manager" ? "מנהלים" : "סוכנים"} ב${monthLabel(period.month)}`,
    meta: { store_id: data.storeId, tiers: checked.tiers.length },
  });
  refresh();
  return { ok: true };
}

/** מוחק כלל בונוס מתקופה פתוחה. הקטגוריה מפסיקה לשלם בתקופה הזאת. */
export async function deleteRule(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = z.object({ ruleId: id }).safeParse(input);
  if (!parsed.success) return fail(INVALID);
  const supabase = await createServerSupabase();
  const app = supabase.schema("app");

  const rule = await app
    .from("bonus_rules")
    .select("id, period_id, category_key, pay_scope")
    .eq("id", parsed.data.ruleId)
    .maybeSingle<{ id: number; period_id: number; category_key: string; pay_scope: string }>();
  if (!rule.data) return fail("הכלל לא נמצא.");
  const period = await openPeriod(supabase, rule.data.period_id);
  if (isResult(period)) return period;

  const { error } = await app.from("bonus_rules").delete().eq("id", rule.data.id);
  if (error) return fail(WRITE_FAILED);

  await writeAudit(supabase, {
    action: "bonus_rule.delete",
    entity: "app.bonus_rules",
    entityId: String(rule.data.id),
    summary: `נמחק כלל בונוס (${rule.data.category_key}) מ${monthLabel(period.month)}`,
  });
  refresh();
  return { ok: true };
}

// ───────────────────────── התאמות ידניות ─────────────────────────

const adjustmentSchema = z.object({
  periodId: id,
  employeeId: id,
  kind: z.enum(["food", "recreation", "travel", "other", "fine"]),
  amount: z.coerce.number().finite().positive().max(100_000),
  note: z.string().trim().min(2, "חסרה סיבה").max(200),
});

/** תוספת או ניכוי לעובד בתקופה, עם סיבה. הסכום תמיד חיובי; "קנס" מופחת. */
export async function addAdjustment(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = adjustmentSchema.safeParse(input);
  if (!parsed.success) return fail("צריך סכום גדול מאפס וסיבה קצרה.");
  const data = parsed.data;
  const supabase = await createServerSupabase();
  const period = await openPeriod(supabase, data.periodId);
  if (isResult(period)) return period;

  const inserted = await supabase
    .schema("app")
    .from("payroll_adjustments")
    .insert({
      period_id: period.id,
      employee_id: data.employeeId,
      kind: data.kind,
      amount: Math.round(data.amount * 100) / 100,
      note: data.note,
    })
    .select("id")
    .single<{ id: number }>();
  if (inserted.error || !inserted.data) return fail(WRITE_FAILED);

  await writeAudit(supabase, {
    action: "payroll_adjustment.add",
    entity: "app.payroll_adjustments",
    entityId: String(inserted.data.id),
    summary: `נוספה ${data.kind === "fine" ? "הפחתה" : "תוספת"} ידנית לעובד ב${monthLabel(period.month)}`,
    meta: { employee_id: data.employeeId, kind: data.kind },
  });
  refresh();
  return { ok: true };
}

export async function deleteAdjustment(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = z.object({ adjustmentId: id }).safeParse(input);
  if (!parsed.success) return fail(INVALID);
  const supabase = await createServerSupabase();
  const app = supabase.schema("app");

  const row = await app
    .from("payroll_adjustments")
    .select("id, period_id, employee_id, kind")
    .eq("id", parsed.data.adjustmentId)
    .maybeSingle<{ id: number; period_id: number; employee_id: number; kind: string }>();
  if (!row.data) return fail("ההתאמה לא נמצאה.");
  const period = await openPeriod(supabase, row.data.period_id);
  if (isResult(period)) return period;

  const { error } = await app.from("payroll_adjustments").delete().eq("id", row.data.id);
  if (error) return fail(WRITE_FAILED);

  await writeAudit(supabase, {
    action: "payroll_adjustment.delete",
    entity: "app.payroll_adjustments",
    entityId: String(row.data.id),
    summary: `נמחקה התאמה ידנית של עובד ב${monthLabel(period.month)}`,
    meta: { employee_id: row.data.employee_id, kind: row.data.kind },
  });
  refresh();
  return { ok: true };
}

// ───────────────────────── יעדים יומיים ─────────────────────────

const dailyTargetSchema = z.object({
  storeId: id,
  date: isoDate,
  employeeId: z.union([z.null(), z.literal("").transform(() => null), id]),
  metricKey: z.string().regex(/^[a-z][a-z0-9_]*$/),
  value: z.coerce.number().finite().min(0).max(100_000_000),
  note: z.string().trim().max(200).optional(),
});

/**
 * יעד יומי לסניף או לעובד. מנהל קובע רק לסניף שלו: הסניף נלקח מהמשתמש ולא
 * מהטופס, וה-RLS אוכף את אותו דבר במסד. יעד קיים לאותו יום, עובד ומדד מוחלף.
 */
export async function saveDailyTarget(input: unknown): Promise<ActionResult> {
  const user = await requireModule("payroll");
  const parsed = dailyTargetSchema.safeParse(input);
  if (!parsed.success) return fail(INVALID);
  const data = parsed.data;
  const storeId = user.role === "owner" ? data.storeId : user.branchId;
  if (storeId === null || (user.role !== "owner" && data.storeId !== storeId)) {
    return fail("אפשר לקבוע יעד רק לסניף שלך.");
  }

  const supabase = await createServerSupabase();
  const { error } = await supabase
    .schema("app")
    .from("daily_targets")
    .upsert(
      {
        store_id: storeId,
        target_date: data.date,
        employee_id: data.employeeId,
        metric_key: data.metricKey,
        target_value: data.value,
        note: data.note || null,
      },
      { onConflict: "store_id,target_date,employee_id,metric_key" },
    );
  if (error) return fail(WRITE_FAILED);

  await writeAudit(supabase, {
    action: "daily_target.save",
    entity: "app.daily_targets",
    entityId: `${storeId}:${data.date}:${data.metricKey}`,
    summary: `נקבע יעד יומי ל-${data.date}`,
    meta: { store_id: storeId, employee_id: data.employeeId, metric: data.metricKey },
  });
  refresh();
  return { ok: true };
}

export async function deleteDailyTarget(input: unknown): Promise<ActionResult> {
  const user = await requireModule("payroll");
  const parsed = z.object({ targetId: id }).safeParse(input);
  if (!parsed.success) return fail(INVALID);
  const supabase = await createServerSupabase();
  const app = supabase.schema("app");

  const row = await app
    .from("daily_targets")
    .select("id, store_id, target_date")
    .eq("id", parsed.data.targetId)
    .maybeSingle<{ id: number; store_id: number; target_date: string }>();
  if (!row.data) return fail("היעד לא נמצא.");
  if (user.role !== "owner" && row.data.store_id !== user.branchId) return fail("אפשר למחוק רק יעד של הסניף שלך.");

  const { error } = await app.from("daily_targets").delete().eq("id", row.data.id);
  if (error) return fail(WRITE_FAILED);

  await writeAudit(supabase, {
    action: "daily_target.delete",
    entity: "app.daily_targets",
    entityId: String(row.data.id),
    summary: `נמחק יעד יומי של ${row.data.target_date}`,
    meta: { store_id: row.data.store_id },
  });
  refresh();
  return { ok: true };
}

// ───────────────────────── העלאת מדדים ─────────────────────────

const importSchema = z.object({
  periodId: id,
  target: z.enum(["employee", "store"]),
  dataTo: z.union([z.literal("").transform(() => null), z.null(), isoDate]),
  rows: z
    .array(z.object({ id, values: z.record(z.string().regex(/^[a-z][a-z0-9_]*$/), z.number().finite()) }))
    .min(1)
    .max(200),
});

/**
 * שומר מדדים שהועלו ידנית לתקופה פתוחה (source = 'import'). כל ערך מחליף את
 * הערך הקודם של אותו עובד ומדד; מדדים שלא בקובץ לא נוגעים בהם.
 * אם נמסר תאריך "מעודכן עד", הוא נשמר באותה פעולה ומעדכן את ימי התקופה.
 */
export async function importMetrics(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = importSchema.safeParse(input);
  if (!parsed.success) return fail(INVALID);
  const data = parsed.data;
  const supabase = await createServerSupabase();
  const app = supabase.schema("app");
  const period = await openPeriod(supabase, data.periodId);
  if (isResult(period)) return period;
  if (data.dataTo !== null && data.dataTo.slice(0, 7) !== period.month.slice(0, 7)) {
    return fail(`התאריך צריך להיות בתוך ${monthLabel(period.month)}.`);
  }

  const defs = await app.from("payroll_metric_defs").select("key, applies_to");
  if (defs.error) return fail(WRITE_FAILED);
  const allowed = new Set(
    ((defs.data ?? []) as Array<{ key: string; applies_to: string }>)
      .filter((d) => d.applies_to === "both" || d.applies_to === data.target)
      .map((d) => d.key),
  );

  const idColumn = data.target === "employee" ? "employee_id" : "store_id";
  const records: Array<Record<string, string | number>> = [];
  for (const row of data.rows) {
    for (const [key, value] of Object.entries(row.values)) {
      if (!allowed.has(key)) return fail(`המדד ${key} לא מוכר. שום דבר לא נשמר.`);
      records.push({ period_id: period.id, [idColumn]: row.id, metric_key: key, value, source: "import" });
    }
  }
  if (records.length === 0) return fail("אין ערכים לשמור.");

  const { error } = await app
    .from(data.target === "employee" ? "employee_period_metrics" : "store_period_metrics")
    .upsert(records, { onConflict: `period_id,${idColumn},metric_key` });
  if (error) return fail(WRITE_FAILED);

  if (data.dataTo !== null) {
    const updated = await app
      .from("payroll_periods")
      .update({ data_to: data.dataTo, days_elapsed: daysElapsedFor(period.month, data.dataTo) })
      .eq("id", period.id);
    if (updated.error) return fail("המדדים נשמרו, אבל עדכון התאריך נכשל. עדכנו אותו במסך השכר.");
  }

  await writeAudit(supabase, {
    action: "payroll_metrics.import",
    entity: data.target === "employee" ? "app.employee_period_metrics" : "app.store_period_metrics",
    entityId: String(period.id),
    summary: `הועלו מדדי ${data.target === "employee" ? "עובדים" : "סניפים"} ל${monthLabel(period.month)}`,
    meta: { rows: data.rows.length, values: records.length, data_to: data.dataTo },
  });
  refresh();
  return { ok: true };
}
