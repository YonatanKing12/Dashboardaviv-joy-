/**
 * קריאות מהמסד של מודול ההגדרות. שרת בלבד, בעלים בלבד.
 *
 * כל פונקציה מתחילה בשומר, קוראת דרך הלקוח של המשתמש (כפוף ל-RLS), ומחזירה
 * Loaded: נתונים, או הודעה בעברית למה אין. שמות העמודות צמודים לקובצי ההגירה
 * (ראו types.ts). אף שאילתה כאן לא הורצה מול מסד.
 */
import "server-only";

import type { PostgrestError } from "@supabase/supabase-js";
import { requireModule } from "@/lib/auth";
import { createServerSupabase } from "@/lib/supabase/server";
import { ROW_ACTIONS, SYSTEM_ACTOR, type AuditFilters } from "./domain/audit";
import { pendingAccounts } from "./domain/users";
import { pageRange, splitPage } from "./domain/employees";
import type {
  AppUserRow,
  AuditRow,
  AuthAccountRow,
  DataStatusRow,
  DirectoryRow,
  EmployeeRow,
  IngestRunRow,
  Loaded,
  Paged,
  PendingAccount,
  SettingRow,
  StoreRow,
} from "./types";

export const EMPLOYEES_PAGE_SIZE = 40;
export const AUDIT_PAGE_SIZE = 40;

const USER_COLUMNS = "user_id, role, store_id, employee_id, display_name, is_active, created_at, updated_at";
const STORE_COLUMNS =
  "id, comax_code, name, short_name, kind, counts_in_inventory, is_sales_point, parent_store_id, is_active, display_order";
const EMPLOYEE_COLUMNS = "id, full_name, job_role, store_id, is_active, comax_agent_code, hired_on, left_on, origin";
const RUN_COLUMNS =
  "id, trigger_source, status, started_at, finished_at, duration_seconds, business_date_from, business_date_to, " +
  "failed_step, error_message, files_expected, files_pulled, rows_raw, rows_core, rows_failed";
const AUDIT_COLUMNS = "id, occurred_at, actor_id, actor_role, action, entity, entity_id, summary";
const STATUS_COLUMNS =
  "last_run_at, last_run_status, last_success_at, sales_through, agent_sales_through, stock_through, receipts_through, unclassified_stores, refreshed_at";
const SETTING_COLUMNS =
  "key, value_type, value_number, value_text, value_bool, label, unit, min_value, max_value, updated_at";

function loaded<T>(data: T | null, error: PostgrestError | null, what: string): Loaded<T> {
  if (error || data === null) return { ok: false, message: `לא הצלחנו לקרוא את ${what}. נסה לרענן את העמוד.` };
  return { ok: true, data };
}

const toNumber = (value: unknown): number | null => (value === null || value === undefined ? null : Number(value));

// ───────────────────────── משתמשים ─────────────────────────

export async function getUsers(): Promise<Loaded<AppUserRow[]>> {
  await requireModule("settings");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .schema("app")
    .from("app_users")
    .select(USER_COLUMNS)
    .order("display_name")
    .limit(500)
    .overrideTypes<AppUserRow[], { merge: false }>();
  return loaded(data, error, "רשימת המשתמשים");
}

export async function getUser(userId: string): Promise<Loaded<AppUserRow | null>> {
  await requireModule("settings");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .schema("app")
    .from("app_users")
    .select(USER_COLUMNS)
    .eq("user_id", userId)
    .maybeSingle<AppUserRow>();
  if (error) return { ok: false, message: "לא הצלחנו לקרוא את המשתמש. נסה לרענן את העמוד." };
  return { ok: true, data };
}

/**
 * כל החשבונות במערכת הכניסה, דרך app.list_auth_accounts() (בעלים עם אימות דו-שלבי
 * בלבד; שישה שדות, בלי שום סוד). null כשהקריאה נכשלה: המסך מציג אז מה שהוא יודע
 * בלי הנתון הזה, ולא טוען שאין חשבונות.
 */
export async function getAuthAccounts(): Promise<AuthAccountRow[] | null> {
  await requireModule("settings");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.schema("app").rpc("list_auth_accounts");
  if (error || !Array.isArray(data)) return null;
  return data as AuthAccountRow[];
}

/**
 * חשבונות שנרשמו ועוד לא קיבלו גישה. null ("לא זמין") כשהקריאה נכשלה, ולא רשימה
 * ריקה, כדי שהמסך לא יטען שאין ממתינים; אז נשארת רק הדבקת המזהה ביד.
 */
export async function getPendingAccounts(): Promise<PendingAccount[] | null> {
  await requireModule("settings");
  const accounts = await getAuthAccounts();
  return accounts === null ? null : pendingAccounts(accounts);
}

/** שם ותפקיד לכל משתמש, כדי להציג ביומן מי עשה מה. */
export async function getDirectory(): Promise<Loaded<DirectoryRow[]>> {
  await requireModule("settings");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .schema("app")
    .from("user_directory")
    .select("user_id, display_name, role")
    .order("display_name")
    .limit(500)
    .overrideTypes<DirectoryRow[], { merge: false }>();
  return loaded(data, error, "שמות המשתמשים");
}

// ───────────────────────── סניפים ומחסנים ─────────────────────────

export async function getStores(): Promise<Loaded<StoreRow[]>> {
  await requireModule("settings");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .schema("mart")
    .from("stores")
    .select(STORE_COLUMNS)
    .order("display_order")
    .order("name")
    .limit(500)
    .overrideTypes<StoreRow[], { merge: false }>();
  return loaded(data, error, "רשימת הסניפים והמחסנים");
}

// ───────────────────────── עובדים ─────────────────────────

/** כל העובדים, לרשימות בחירה ולשמות. הרשת קטנה; הגבול הוא רשת ביטחון. */
export async function getEmployeeOptions(): Promise<Loaded<EmployeeRow[]>> {
  await requireModule("settings");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .schema("mart")
    .from("employees")
    .select(EMPLOYEE_COLUMNS)
    .order("full_name")
    .limit(1000)
    .overrideTypes<EmployeeRow[], { merge: false }>();
  return loaded(data, error, "רשימת העובדים");
}

export type EmployeesFilter = { search: string; showInactive: boolean; page: number };

export async function getEmployeesPage(filter: EmployeesFilter): Promise<Loaded<Paged<EmployeeRow>>> {
  await requireModule("settings");
  const supabase = await createServerSupabase();
  const { from, to } = pageRange(filter.page, EMPLOYEES_PAGE_SIZE);

  let query = supabase.schema("mart").from("employees").select(EMPLOYEE_COLUMNS);
  if (!filter.showInactive) query = query.eq("is_active", true);
  if (filter.search) query = query.ilike("full_name", `%${filter.search}%`);

  const { data, error } = await query
    .order("is_active", { ascending: false })
    .order("full_name")
    .order("id")
    .range(from, to)
    .overrideTypes<EmployeeRow[], { merge: false }>();
  if (error || !data) return { ok: false, message: "לא הצלחנו לקרוא את רשימת העובדים. נסה לרענן את העמוד." };
  return { ok: true, data: splitPage(data, filter.page, EMPLOYEES_PAGE_SIZE) };
}

export async function getEmployee(employeeId: number): Promise<Loaded<EmployeeRow | null>> {
  await requireModule("settings");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .schema("mart")
    .from("employees")
    .select(EMPLOYEE_COLUMNS)
    .eq("id", employeeId)
    .maybeSingle<EmployeeRow>();
  if (error) return { ok: false, message: "לא הצלחנו לקרוא את העובד. נסה לרענן את העמוד." };
  return { ok: true, data };
}

// ───────────────────────── מצב הנתונים ─────────────────────────

/** השורה היחידה של mart.data_status. null כשהצינור עוד לא יצר אותה. */
export async function getDataStatus(): Promise<Loaded<DataStatusRow | null>> {
  await requireModule("settings");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .schema("mart")
    .from("data_status")
    .select(STATUS_COLUMNS)
    .maybeSingle<DataStatusRow>();
  if (error) return { ok: false, message: "לא הצלחנו לקרוא את מצב הנתונים. נסה לרענן את העמוד." };
  return { ok: true, data };
}

/** 14 הריצות האחרונות של הצינור, מהחדשה לישנה (mart.ingest_runs_recent, בעלים בלבד). */
export async function getIngestRuns(): Promise<Loaded<IngestRunRow[]>> {
  await requireModule("settings");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .schema("mart")
    .from("ingest_runs_recent")
    .select(RUN_COLUMNS)
    .order("started_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(14)
    .overrideTypes<IngestRunRow[], { merge: false }>();
  return loaded(data, error, "רשימת הריצות האחרונות");
}

// ───────────────────────── יומן ─────────────────────────

export async function getAuditPage(filters: AuditFilters): Promise<Loaded<Paged<AuditRow>>> {
  await requireModule("settings");
  const supabase = await createServerSupabase();
  const { from, to } = pageRange(filters.page, AUDIT_PAGE_SIZE);

  let query = supabase.schema("app").from("audit_log").select(AUDIT_COLUMNS);
  if (filters.actor === SYSTEM_ACTOR) query = query.is("actor_id", null);
  else if (filters.actor) query = query.eq("actor_id", filters.actor);

  if (filters.action === "business") query = query.not("action", "in", `(${ROW_ACTIONS.join(",")})`);
  else if (filters.action !== "all") query = query.eq("action", filters.action.toUpperCase());

  const { data, error } = await query
    .order("occurred_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, to)
    .overrideTypes<AuditRow[], { merge: false }>();
  if (error || !data) return { ok: false, message: "לא הצלחנו לקרוא את היומן. נסה לרענן את העמוד." };
  return { ok: true, data: splitPage(data, filters.page, AUDIT_PAGE_SIZE) };
}

// ───────────────────────── הגדרות כלליות ─────────────────────────

export async function getSettings(): Promise<Loaded<SettingRow[]>> {
  await requireModule("settings");
  const supabase = await createServerSupabase();
  const { data, error } = await supabase
    .schema("app")
    .from("settings")
    .select(SETTING_COLUMNS)
    .order("key")
    .limit(500)
    .overrideTypes<SettingRow[], { merge: false }>();
  if (error || !data) return { ok: false, message: "לא הצלחנו לקרוא את ההגדרות. נסה לרענן את העמוד." };
  // numeric מגיע מ-PostgREST כמספר או כמחרוזת, לפי הגודל. ממירים במקום אחד.
  return {
    ok: true,
    data: data.map((row) => ({
      ...row,
      value_number: toNumber(row.value_number),
      min_value: toNumber(row.min_value),
      max_value: toNumber(row.max_value),
    })),
  };
}
