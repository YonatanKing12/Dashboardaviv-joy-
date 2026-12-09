"use server";

/**
 * פעולות השרת של מודול השכר.
 *
 * כל פעולה: שומר, אימות קלט ב-zod, בדיקה שהתקופה לא נסגרה, כתיבה, רישום ביומן
 * (בלי סכומי שכר בתקציר), ורענון המסכים. התוצאה היא הודעה בעברית, לא שגיאה גולמית.
 *
 * המסד הוא המקור היחיד לכללים ולתעריפים; אין כאן ערכי ברירת מחדל לשכר.
 *
 * שלוש הפעולות שכותבות ליותר מטבלה אחת (פתיחת תקופה, שמירת כלל עם המדרגות,
 * סגירת תקופה) הן קריאה אחת לפונקציה במסד, שמבצעת הכול או כלום ורושמת ביומן
 * בעצמה, באותה טרנזקציה (0024_payroll_functions.sql). לכן אין בהן writeAudit,
 * ואין בהן מצב ביניים לנקות. האריזה לפרמטרים ותרגום השגיאות: domain/db-calls.ts.
 * אף כתיבה כאן לא הורצה מול מסד מחובר לאפליקציה.
 */
import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { writeAudit } from "@/lib/audit";
import { requireModule, requireRole } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { checkCategoryLabel, checkPayoutChange, metricFitsScope, nextCategoryKey, nextSortOrder, type MetricAppliesTo } from "./domain/categories";
import { closePeriodArgs, explainCloseError, explainOpenError, explainRuleError, openPeriodArgs, saveRuleArgs } from "./domain/db-calls";
import { daysElapsedFor, type PayoutKind } from "./domain/payroll";
import { checkTiers, monthLabel } from "./domain/rules";
import { getPayrollScreen } from "./queries";
import type { ActionResult, PeriodRow } from "./types";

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
 * פותח תקופה חדשה כטיוטה, בקריאה אחת ל-app.open_payroll_period: התקופה, ועם
 * copyFromPrevious גם ספי היחס, התעריפים, התקרות, הכללים והמדרגות של התקופה
 * האחרונה שלפניה, נכתבים יחד או לא נכתבים בכלל. מספר הימים נגזר במסד מהלוח.
 * הפונקציה רושמת ביומן בעצמה.
 */
export async function createPeriod(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = createPeriodSchema.safeParse(input);
  if (!parsed.success) return fail(INVALID);
  const args = openPeriodArgs(parsed.data.month, parsed.data.copyFromPrevious);
  const supabase = await createServerSupabase();

  const { error } = await supabase.schema("app").rpc("open_payroll_period", args);
  if (error) return fail(explainOpenError(error, monthLabel(args.p_month)));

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
 * סוגר תקופה: מחשב פעם אחרונה, ושולח את התוצאה של כל עובד ל-app.close_payroll_period,
 * שכותבת את השורות הקפואות ומסמנת את התקופה כסגורה יחד. אם שורה אחת נדחית, שום
 * שורה לא נשמרת והתקופה נשארת פעילה. מאותו רגע המסכים קוראים את השורות השמורות
 * ולא מחשבים. לא נסגרת תקופה שיש בה עובד שלא חושב.
 * התוצאות הן אותן שורות שמסך השכר והקובץ לרואה החשבון מציגים (getPayrollScreen).
 * הבדיקות כאן (פעילה, עד סוף החודש) נותנות הודעה ברורה לפני החישוב; המסד בודק
 * אותן שוב תחת נעילה. הפונקציה רושמת ביומן בעצמה.
 */
export async function closePeriod(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = z.object({ periodId: id }).safeParse(input);
  if (!parsed.success) return fail(INVALID);
  const supabase = await createServerSupabase();

  const period = await readPeriod(supabase, parsed.data.periodId);
  if (!period) return fail("התקופה לא נמצאה.");
  if (period.status !== "active") return fail("רק את התקופה הפעילה אפשר לסגור.");
  if (period.days_elapsed < period.days_in_month) {
    return fail("הנתונים עוד לא מגיעים עד סוף החודש. עדכנו את התאריך שעד אליו יש נתונים, ואז סגרו.");
  }

  const screen = await getPayrollScreen(period.id);
  // התקופה שחושבה חייבת להיות זו שנבדקה: אם היא נסגרה בינתיים, המסך כבר מחזיר שורות קפואות.
  if (screen.period?.id !== period.id || screen.period.status !== "active") {
    return fail("מצב התקופה השתנה בזמן הסגירה. רעננו את המסך ובדקו אם היא כבר נסגרה.");
  }
  if (screen.problem === "no_rules") return fail("לתקופה אין כללי בונוס, ולכן אין מה לסגור.");
  if (screen.rows.length === 0) return fail("אין עובדים בתקופה.");
  const packed = closePeriodArgs(period.id, screen.rows);
  if (!packed.ok) {
    return fail(`אי אפשר לסגור: ${packed.failed} עובדים לא חושבו. תקנו את מה שחסר להם וסגרו שוב.`);
  }

  const { error } = await supabase.schema("app").rpc("close_payroll_period", packed.args);
  if (error) return fail(explainCloseError(error));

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
 * שומר כלל בונוס אחד (תקופה, סוג שכר, סניף, קטגוריה) עם המדרגות שלו, בקריאה אחת
 * ל-app.save_bonus_rule: הכלל נוצר או מתעדכן ורשימת המדרגות מוחלפת כולה, יחד.
 * אין רגע שבו הכלל נשאר בלי מדרגות או עם ערבוב של ישנות וחדשות.
 * מה שנשאר בקוד: מנהל חייב סניף, והמדרגות נבדקות מול אופן התשלום של הקטגוריה
 * (כולל תקרת 50% בקטגוריית אחוז), כי המסד אינו בודק את התקרה הזאת.
 * תקופה סגורה נדחית במסד (P0001). הפונקציה רושמת ביומן בעצמה.
 */
export async function saveRule(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = ruleSchema.safeParse(input);
  if (!parsed.success) return fail(INVALID);
  const data = parsed.data;
  if (data.payScope === "manager" && data.storeId === null) return fail("כלל של מנהל חייב להיות של סניף מסוים.");

  const supabase = await createServerSupabase();
  const app = supabase.schema("app");

  const category = await app
    .from("bonus_categories")
    .select("key, payout")
    .eq("key", data.categoryKey)
    .eq("pay_scope", data.payScope)
    .maybeSingle<{ key: string; payout: PayoutKind }>();
  if (category.error) return fail(WRITE_FAILED);
  if (!category.data) return fail("הקטגוריה לא קיימת לסוג השכר הזה.");

  const checked = checkTiers(data.tiers, category.data.payout);
  if (!checked.ok) return fail(checked.message);

  const { error } = await app.rpc(
    "save_bonus_rule",
    saveRuleArgs({
      periodId: data.periodId,
      payScope: data.payScope,
      storeId: data.storeId,
      categoryKey: data.categoryKey,
      minProfitPct: data.minProfitPct,
      tiers: checked.tiers,
    }),
  );
  if (error) return fail(explainRuleError(error));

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

// ───────────────────────── קטגוריות בונוס ─────────────────────────

type CategoryKeyRow = { key: string; label: string; payout: PayoutKind; sort_order: number };

const categoryLabel = z.string().max(120);
const payoutKind = z.enum(["fixed", "percent"]);
const metricKey = z.string().regex(/^[a-z][a-z0-9_]*$/);

const addCategorySchema = z.object({ payScope: scope, label: categoryLabel, metricKey, payout: payoutKind });

/**
 * מוסיף קטגוריית בונוס: שם, המדד שמזין אותה, ואופן התשלום. בלי קטגוריות אי אפשר
 * להגדיר כללים. המפתח נגזר מהמדד ואינו מוקלד (domain/categories.ts).
 * כתיבה לטבלה אחת; RLS מרשה לבעלים בלבד (bonus_categories_owner). לטבלה אין
 * טריגר יומן, ולכן הרישום ביומן נעשה כאן.
 */
export async function addCategory(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = addCategorySchema.safeParse(input);
  if (!parsed.success) return fail(INVALID);
  const data = parsed.data;
  const supabase = await createServerSupabase();
  const app = supabase.schema("app");

  const [metric, existing] = await Promise.all([
    app.from("payroll_metric_defs").select("key, applies_to").eq("key", data.metricKey).maybeSingle<{ key: string; applies_to: MetricAppliesTo }>(),
    app.from("bonus_categories").select("key, label, payout, sort_order").eq("pay_scope", data.payScope).returns<CategoryKeyRow[]>(),
  ]);
  if (metric.error || existing.error) return fail(WRITE_FAILED);
  if (!metric.data) return fail("המדד שנבחר לא קיים. רעננו את המסך ובחרו שוב.");
  if (!metricFitsScope(metric.data.applies_to, data.payScope)) {
    return fail(
      data.payScope === "manager"
        ? "המדד הזה נמדד לעובד ולא לסניף, ובונוס של מנהל מחושב ממדדי הסניף. בחרו מדד אחר."
        : "המדד הזה נמדד לסניף ולא לעובד, ובונוס של סוכן מחושב מהמדדים שלו. בחרו מדד אחר.",
    );
  }
  const others = existing.data ?? [];
  const label = checkCategoryLabel(data.label, others.map((c) => c.label));
  if (!label.ok) return fail(label.message);
  const key = nextCategoryKey(data.metricKey, others.map((c) => c.key));

  const { error } = await app.from("bonus_categories").insert({
    key,
    pay_scope: data.payScope,
    label: label.label,
    metric_key: data.metricKey,
    payout: data.payout,
    sort_order: nextSortOrder(others.map((c) => c.sort_order)),
  });
  if (error) {
    return fail(error.code === "23505" ? "קטגוריה כזאת נוספה בדיוק עכשיו. רעננו את המסך ובדקו." : WRITE_FAILED);
  }

  await writeAudit(supabase, {
    action: "bonus_category.create",
    entity: "app.bonus_categories",
    entityId: `${key}:${data.payScope}`,
    summary: `נוספה קטגוריית בונוס "${label.label}" ל${data.payScope === "manager" ? "מנהלים" : "סוכנים"}`,
    meta: { metric: data.metricKey, payout: data.payout },
  });
  refresh();
  return { ok: true };
}

const updateCategorySchema = z.object({ key: metricKey, payScope: scope, label: categoryLabel, payout: payoutKind });

/**
 * משנה שם ואופן תשלום של קטגוריה קיימת. המדד וסוג השכר לא משתנים (הם הזהות שלה).
 * אופן התשלום ננעל ברגע שיש לקטגוריה כללים, בכל תקופה: המדרגות השמורות היו
 * מקבלות משמעות אחרת (domain/categories.ts, checkPayoutChange).
 */
export async function updateCategory(input: unknown): Promise<ActionResult> {
  await requireRole("owner");
  const parsed = updateCategorySchema.safeParse(input);
  if (!parsed.success) return fail(INVALID);
  const data = parsed.data;
  const supabase = await createServerSupabase();
  const app = supabase.schema("app");

  const [existing, rules] = await Promise.all([
    app.from("bonus_categories").select("key, label, payout, sort_order").eq("pay_scope", data.payScope).returns<CategoryKeyRow[]>(),
    app
      .from("bonus_rules")
      .select("id", { count: "exact", head: true })
      .eq("category_key", data.key)
      .eq("pay_scope", data.payScope),
  ]);
  if (existing.error || rules.error || rules.count === null) return fail(WRITE_FAILED);
  const current = (existing.data ?? []).find((c) => c.key === data.key);
  if (!current) return fail("הקטגוריה לא נמצאה. רעננו את המסך.");

  const label = checkCategoryLabel(
    data.label,
    (existing.data ?? []).filter((c) => c.key !== data.key).map((c) => c.label),
  );
  if (!label.ok) return fail(label.message);
  const change = checkPayoutChange(current.payout, data.payout, rules.count);
  if (!change.ok) return fail(change.message);
  if (label.label === current.label && data.payout === current.payout) return { ok: true };

  const updated = await app
    .from("bonus_categories")
    .update({ label: label.label, payout: data.payout })
    .eq("key", data.key)
    .eq("pay_scope", data.payScope)
    .select("key")
    .returns<Array<{ key: string }>>();
  if (updated.error) return fail(WRITE_FAILED);
  if ((updated.data ?? []).length === 0) return fail("הקטגוריה לא עודכנה. רעננו את המסך ונסו שוב.");

  await writeAudit(supabase, {
    action: "bonus_category.update",
    entity: "app.bonus_categories",
    entityId: `${data.key}:${data.payScope}`,
    summary: `עודכנה קטגוריית הבונוס "${label.label}" (${data.payScope === "manager" ? "מנהלים" : "סוכנים"})`,
    meta: { payout: data.payout, payout_changed: data.payout !== current.payout, renamed: label.label !== current.label },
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
