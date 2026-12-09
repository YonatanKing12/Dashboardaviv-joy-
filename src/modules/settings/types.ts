/**
 * טיפוסי השורות של מודול ההגדרות. נכתבו ידנית מול קובצי ההגירה:
 *   app.app_users      20261209000003_identity.sql
 *   app.audit_log      20261209000006_audit.sql
 *   app.settings       20261209000007_app_settings.sql
 *   mart.data_status   20261209000013_mart_tables.sql
 *   mart.stores, mart.employees, app.user_directory   20261209000015_views.sql
 */
import type { Role } from "@/lib/auth/roles";

/** התפקיד מוגדר במקום אחד (lib/auth/roles). מיוצא מכאן כדי שקובצי domain יקבלו אותו כטיפוס בלבד. */
export type { Role };

export type ActionResult = { ok: true } | { ok: false; message: string };

export type StoreKind =
  | "branch"
  | "backroom"
  | "online"
  | "lab"
  | "cellcom"
  | "staging"
  | "closed"
  | "unclassified";

/** mart.stores */
export type StoreRow = {
  id: number;
  comax_code: number;
  name: string;
  short_name: string | null;
  kind: StoreKind;
  counts_in_inventory: boolean;
  is_sales_point: boolean;
  parent_store_id: number | null;
  is_active: boolean;
  display_order: number;
};

export type JobRole =
  | "agent"
  | "manager"
  | "owner"
  | "technician"
  | "warehouse"
  | "cashier"
  | "admin"
  | "shift_lead"
  | "cleaner"
  | "security"
  | "driver"
  | "other";

/** mart.employees. ה-view אינו חושף origin, hired_on ו-left_on. */
export type EmployeeRow = {
  id: number;
  full_name: string;
  job_role: JobRole;
  store_id: number | null;
  is_active: boolean;
  comax_agent_code: string | null;
};

/** app.app_users */
export type AppUserRow = {
  user_id: string;
  role: Role;
  store_id: number | null;
  employee_id: number | null;
  display_name: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

/** app.user_directory */
export type DirectoryRow = { user_id: string; display_name: string; role: Role };

/** app.audit_log, בלי before_data ו-after_data: הרשימה לא טוענת תוכן של שורות. */
export type AuditRow = {
  id: number;
  occurred_at: string;
  actor_id: string | null;
  actor_role: string | null;
  action: string;
  entity: string;
  entity_id: string | null;
  summary: string | null;
};

/** mart.data_status, שורה אחת. */
export type DataStatusRow = {
  last_run_at: string | null;
  last_run_status: string | null;
  last_success_at: string | null;
  sales_through: string | null;
  agent_sales_through: string | null;
  stock_through: string | null;
  receipts_through: string | null;
  unclassified_stores: number;
  refreshed_at: string;
};

/** app.settings */
export type SettingRow = {
  key: string;
  value_type: "number" | "text" | "boolean";
  value_number: number | null;
  value_text: string | null;
  value_bool: boolean | null;
  label: string;
  unit: string | null;
  min_value: number | null;
  max_value: number | null;
  updated_at: string;
};

/**
 * חשבון שנרשם בכניסה ועוד אין לו שורה ב-app_users. היום אין למסך מקור לרשימה הזאת
 * (auth.users אינו נחשף); הטיפוס מגדיר מה המסך צריך כשהמקור ייבנה.
 */
export type PendingAccount = { user_id: string; email: string | null; created_at: string };

export type Paged<T> = { rows: T[]; page: number; hasNext: boolean };

/** תוצאת קריאה: נתונים, או הודעה בעברית למה אין. */
export type Loaded<T> = { ok: true; data: T } | { ok: false; message: string };
