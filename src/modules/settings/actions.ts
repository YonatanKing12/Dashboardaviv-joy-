"use server";

/**
 * פעולות השרת של מודול ההגדרות. בעלים בלבד.
 *
 * כל פעולה: שומר, אימות קלט ב-zod, בדיקת הכללים ב-domain, כתיבה, רישום ביומן,
 * ורענון המסכים. מוחזרת תוצאה עם הודעה בעברית; שגיאה גולמית של המסד לא מגיעה לדפדפן.
 *
 * אין כאן יצירה של חשבון כניסה ואין שום נגיעה בסיסמאות: שתיהן דורשות את מפתח
 * השירות, שמותר רק במשימות המתוזמנות (ARCHITECTURE 5.4). המסך רק נותן גישה
 * (שורה ב-app.app_users) לחשבון שכבר קיים במערכת הכניסה. מי קיים שם ועוד מחכה
 * נקרא ב-queries.ts דרך app.list_auth_accounts().
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { writeAudit, type AuditEntry } from "@/lib/audit";
import { requireModule } from "@/lib/auth";
import { ROLE_LABELS, ROLES } from "@/lib/auth/roles";
import { createServerSupabase } from "@/lib/supabase/server";
import { explainDbError } from "./domain/db-errors";
import { checkEmployeeDraft, isJobRole, jobRoleLabel } from "./domain/employees";
import { checkSettingValue, isEditedHere } from "./domain/general-settings";
import { checkStoreDraft, isStoreKind, storeKindInfo, storeLabel } from "./domain/stores";
import { checkUserDraft, diffUser, isAccountId, normalizeUserDraft, type UserDraft } from "./domain/users";
import type { ActionResult, AppUserRow, EmployeeRow, JobRole, SettingRow, StoreKind, StoreRow } from "./types";

const INVALID_INPUT: ActionResult = { ok: false, message: "הפרטים שנשלחו לא תקינים. רענן את העמוד ונסה שוב." };
const LOAD_FAILED: ActionResult = { ok: false, message: "לא הצלחנו לקרוא את הנתונים הקיימים. נסה שוב." };
const AUDIT_FAILED: ActionResult = {
  ok: false,
  message: "השינוי נשמר, אבל הרישום ביומן נכשל. כדאי לבדוק את היומן ולדווח למי שמתחזק את המערכת.",
};

const id = z.number().int().positive();
const nullableId = id.nullable();

const userFields = {
  displayName: z.string().max(200),
  role: z.enum(ROLES),
  storeId: nullableId,
  employeeId: nullableId,
};

const grantSchema = z.object({ accountId: z.string().refine(isAccountId), ...userFields });
const updateUserSchema = z.object({ userId: z.string().refine(isAccountId), ...userFields, isActive: z.boolean() });
const employeeSchema = z.object({
  employeeId: nullableId,
  fullName: z.string().max(200),
  jobRole: z.string().refine(isJobRole),
  storeId: nullableId,
  isActive: z.boolean(),
  hiredOn: z.string().max(10).nullish(),
  leftOn: z.string().max(10).nullish(),
});
const storeSchema = z.object({
  storeId: id,
  kind: z.string().refine(isStoreKind),
  countsInInventory: z.boolean(),
  isSalesPoint: z.boolean(),
  parentStoreId: nullableId,
  shortName: z.string().max(200),
  isActive: z.boolean(),
});
const settingSchema = z.object({
  key: z.string().regex(/^[a-z]+(\.[a-z0-9_]+)+$/),
  value: z.union([z.string().max(600), z.boolean()]),
});

const USER_COLUMNS = "user_id, role, store_id, employee_id, display_name, is_active, created_at, updated_at";
const STORE_COLUMNS =
  "id, comax_code, name, short_name, kind, counts_in_inventory, is_sales_point, parent_store_id, is_active, display_order";

async function loadUserContext(supabase: SupabaseClient) {
  const [users, stores, employees] = await Promise.all([
    supabase.schema("app").from("app_users").select(USER_COLUMNS).limit(500).overrideTypes<AppUserRow[], { merge: false }>(),
    supabase.schema("mart").from("stores").select(STORE_COLUMNS).limit(500).overrideTypes<StoreRow[], { merge: false }>(),
    supabase
      .schema("mart")
      .from("employees")
      .select("id, full_name")
      .limit(1000)
      .overrideTypes<Array<Pick<EmployeeRow, "id" | "full_name">>, { merge: false }>(),
  ]);
  if (users.error || stores.error || employees.error || !users.data || !stores.data || !employees.data) return null;
  return { users: users.data, stores: stores.data, employees: employees.data };
}

async function audit(supabase: SupabaseClient, entries: AuditEntry[]): Promise<boolean> {
  try {
    await Promise.all(entries.map((entry) => writeAudit(supabase, entry)));
    return true;
  } catch {
    return false;
  }
}

function refresh() {
  revalidatePath("/settings", "layout");
}

/** נותן גישה לחשבון שכבר קיים במערכת הכניסה: תפקיד, סניף ועובד. */
export async function grantAccess(input: unknown): Promise<ActionResult> {
  const actor = await requireModule("settings");
  const parsed = grantSchema.safeParse(input);
  if (!parsed.success) return INVALID_INPUT;

  const supabase = await createServerSupabase();
  const ctx = await loadUserContext(supabase);
  if (!ctx) return LOAD_FAILED;

  const accountId = parsed.data.accountId.trim().toLowerCase();
  if (ctx.users.some((u) => u.user_id === accountId)) {
    return { ok: false, message: "לחשבון הזה כבר יש גישה למערכת. חפש אותו ברשימת המשתמשים." };
  }

  const draft: UserDraft = normalizeUserDraft({ ...parsed.data, isActive: true });
  const check = checkUserDraft(draft, {
    users: ctx.users,
    storeIds: ctx.stores.map((s) => s.id),
    employeeIds: ctx.employees.map((e) => e.id),
    actorId: actor.id,
    targetId: null,
  });
  if (!check.ok) return check;

  const { error } = await supabase.schema("app").from("app_users").insert({
    user_id: accountId,
    role: draft.role,
    store_id: draft.storeId,
    employee_id: draft.employeeId,
    display_name: draft.displayName,
    is_active: true,
  });
  if (error) return { ok: false, message: explainDbError(error) };

  const logged = await audit(supabase, [
    {
      action: "user.grant_access",
      entity: "app.app_users",
      entityId: accountId,
      summary: `${draft.displayName} קיבל גישה בתפקיד ${ROLE_LABELS[draft.role]}`,
      meta: { role: draft.role, store_id: draft.storeId, employee_id: draft.employeeId },
    },
  ]);
  refresh();
  return logged ? { ok: true } : AUDIT_FAILED;
}

/** שינוי תפקיד, סניף, קישור לעובד, שם, והשבתה או הפעלה של משתמש. */
export async function updateUser(input: unknown): Promise<ActionResult> {
  const actor = await requireModule("settings");
  const parsed = updateUserSchema.safeParse(input);
  if (!parsed.success) return INVALID_INPUT;

  const supabase = await createServerSupabase();
  const ctx = await loadUserContext(supabase);
  if (!ctx) return LOAD_FAILED;

  const userId = parsed.data.userId.trim().toLowerCase();
  const before = ctx.users.find((u) => u.user_id === userId);
  if (!before) return { ok: false, message: "המשתמש לא נמצא. רענן את העמוד." };

  const draft = normalizeUserDraft(parsed.data);
  const check = checkUserDraft(draft, {
    users: ctx.users,
    storeIds: ctx.stores.map((s) => s.id),
    employeeIds: ctx.employees.map((e) => e.id),
    actorId: actor.id,
    targetId: userId,
  });
  if (!check.ok) return check;

  const changes = diffUser(before, draft);
  if (changes.length === 0) return { ok: true };

  const { error } = await supabase
    .schema("app")
    .from("app_users")
    .update({
      role: draft.role,
      store_id: draft.storeId,
      employee_id: draft.employeeId,
      display_name: draft.displayName,
      is_active: draft.isActive,
    })
    .eq("user_id", userId);
  if (error) return { ok: false, message: explainDbError(error) };

  const name = draft.displayName;
  const storeName = (storeId: number | null) => {
    const store = ctx.stores.find((s) => s.id === storeId);
    return store ? storeLabel(store) : "בלי סניף";
  };
  const employeeName = (employeeId: number | null) =>
    ctx.employees.find((e) => e.id === employeeId)?.full_name ?? "בלי עובד";
  const entity = { entity: "app.app_users", entityId: userId };

  const entries: AuditEntry[] = [];
  if (changes.includes("role")) {
    entries.push({
      ...entity,
      action: "user.role_change",
      summary: `התפקיד של ${name} שונה מ${ROLE_LABELS[before.role]} ל${ROLE_LABELS[draft.role]}`,
      meta: { from: before.role, to: draft.role },
    });
  }
  if (changes.includes("active")) {
    entries.push({
      ...entity,
      action: draft.isActive ? "user.activate" : "user.deactivate",
      summary: draft.isActive ? `${name} הופעל מחדש` : `${name} הושבת ולא יכול להיכנס`,
    });
  }
  if (changes.includes("store")) {
    entries.push({
      ...entity,
      action: "user.store_change",
      summary: `הסניף של ${name} שונה מ${storeName(before.store_id)} ל${storeName(draft.storeId)}`,
      meta: { from: before.store_id, to: draft.storeId },
    });
  }
  if (changes.includes("employee")) {
    entries.push({
      ...entity,
      action: "user.link_employee",
      summary:
        draft.employeeId === null
          ? `הקישור של ${name} לעובד בוטל`
          : `${name} קושר לעובד ${employeeName(draft.employeeId)}`,
      meta: { from: before.employee_id, to: draft.employeeId },
    });
  }

  const logged = await audit(supabase, entries);
  refresh();
  return logged ? { ok: true } : AUDIT_FAILED;
}

/** עריכת עובד או הוספת עובד שאינו בקומקס. הכתיבה דרך app.save_employee. */
export async function saveEmployee(input: unknown): Promise<ActionResult> {
  await requireModule("settings");
  const parsed = employeeSchema.safeParse(input);
  if (!parsed.success) return INVALID_INPUT;

  const supabase = await createServerSupabase();
  const stores = await supabase
    .schema("mart")
    .from("stores")
    .select(STORE_COLUMNS)
    .limit(500)
    .overrideTypes<StoreRow[], { merge: false }>();
  if (stores.error || !stores.data) return LOAD_FAILED;

  const check = checkEmployeeDraft(
    {
      ...parsed.data,
      jobRole: parsed.data.jobRole as JobRole,
      hiredOn: parsed.data.hiredOn ?? null,
      leftOn: parsed.data.leftOn ?? null,
    },
    stores.data.map((s) => s.id),
  );
  if (!check.ok) return check;
  const { draft } = check;

  // תאריך שנשלח ריק משאיר את מה ששמור (הגירה 0021). אי אפשר לרוקן תאריך דרך הפונקציה.
  const { data: savedId, error } = await supabase.schema("app").rpc("save_employee", {
    p_employee_id: parsed.data.employeeId,
    p_full_name: draft.fullName,
    p_job_role: draft.jobRole,
    p_store_id: draft.storeId,
    p_is_active: draft.isActive,
    p_hired_on: draft.hiredOn,
    p_left_on: draft.leftOn,
  });
  if (error) return { ok: false, message: explainDbError(error) };

  const store = stores.data.find((s) => s.id === draft.storeId);
  const logged = await audit(supabase, [
    {
      action: parsed.data.employeeId === null ? "employee.create" : "employee.assign",
      entity: "core.employees",
      entityId: String(savedId ?? parsed.data.employeeId ?? ""),
      summary: `${draft.fullName}: ${jobRoleLabel(draft.jobRole)}, ${store ? storeLabel(store) : "בלי סניף"}, ${
        draft.isActive ? "פעיל" : "לא פעיל"
      }`,
      meta: { job_role: draft.jobRole, store_id: draft.storeId, is_active: draft.isActive },
    },
  ]);
  refresh();
  return logged ? { ok: true } : AUDIT_FAILED;
}

/** סיווג מחסן: סוג, נספר במלאי, נקודת מכירה, סניף אם ושם לתצוגה. דרך app.set_store_config. */
export async function saveStore(input: unknown): Promise<ActionResult> {
  await requireModule("settings");
  const parsed = storeSchema.safeParse(input);
  if (!parsed.success) return INVALID_INPUT;

  const supabase = await createServerSupabase();
  const stores = await supabase
    .schema("mart")
    .from("stores")
    .select(STORE_COLUMNS)
    .limit(500)
    .overrideTypes<StoreRow[], { merge: false }>();
  if (stores.error || !stores.data) return LOAD_FAILED;

  const before = stores.data.find((s) => s.id === parsed.data.storeId);
  if (!before) return { ok: false, message: "המחסן לא נמצא. רענן את העמוד." };

  const check = checkStoreDraft(before.id, { ...parsed.data, kind: parsed.data.kind as StoreKind }, stores.data);
  if (!check.ok) return check;
  const { draft } = check;

  const { error } = await supabase.schema("app").rpc("set_store_config", {
    p_store_id: before.id,
    p_kind: draft.kind,
    p_counts_in_inventory: draft.countsInInventory,
    p_is_sales_point: draft.isSalesPoint,
    p_parent_store_id: draft.parentStoreId,
    p_short_name: draft.shortName,
    p_display_order: null,
    p_is_active: draft.isActive,
  });
  if (error) return { ok: false, message: explainDbError(error) };

  const label = draft.shortName || before.name;
  const logged = await audit(supabase, [
    {
      action: "store.classify",
      entity: "core.stores",
      entityId: String(before.id),
      summary: `${label}: ${storeKindInfo(draft.kind).label}, ${
        draft.countsInInventory ? "נספר במלאי" : "לא נספר במלאי"
      }${draft.isActive ? "" : ", לא פעיל"}`,
      meta: {
        kind_from: before.kind,
        kind_to: draft.kind,
        counts_from: before.counts_in_inventory,
        counts_to: draft.countsInInventory,
      },
    },
  ]);
  refresh();
  return logged ? { ok: true } : AUDIT_FAILED;
}

/** שינוי ערך של הגדרה כללית. הטריגר של app.settings רושם את השינוי ביומן. */
export async function saveSetting(input: unknown): Promise<ActionResult> {
  await requireModule("settings");
  const parsed = settingSchema.safeParse(input);
  if (!parsed.success) return INVALID_INPUT;
  if (!isEditedHere(parsed.data.key)) {
    return { ok: false, message: "ההגדרה הזאת נערכת במסך של המודול שלה, לא כאן." };
  }

  const supabase = await createServerSupabase();
  const current = await supabase
    .schema("app")
    .from("settings")
    .select("key, value_type, value_number, value_text, value_bool, label, unit, min_value, max_value, updated_at")
    .eq("key", parsed.data.key)
    .maybeSingle<SettingRow>();
  if (current.error) return LOAD_FAILED;
  if (!current.data) return { ok: false, message: "ההגדרה לא נמצאה. רענן את העמוד." };

  const setting: SettingRow = {
    ...current.data,
    min_value: current.data.min_value === null ? null : Number(current.data.min_value),
    max_value: current.data.max_value === null ? null : Number(current.data.max_value),
  };
  const check = checkSettingValue(setting, parsed.data.value);
  if (!check.ok) return check;

  const { error } = await supabase.schema("app").from("settings").update(check.value).eq("key", setting.key);
  if (error) return { ok: false, message: explainDbError(error) };

  refresh();
  return { ok: true };
}
