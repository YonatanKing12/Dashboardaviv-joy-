/**
 * טיפוסי השורות של מודול ההגדרות. נכתבו ידנית מול קובצי ההגירה:
 *   app.app_users      20261209000003_identity.sql
 *   app.audit_log      20261209000006_audit.sql
 *   app.settings       20261209000007_app_settings.sql
 *   mart.data_status   20261209000013_mart_tables.sql
 *   mart.stores, app.user_directory   20261209000015_views.sql
 *   mart.employees, app.list_auth_accounts(), mart.ingest_runs_recent   20261209000021_settings_users.sql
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

export type EmployeeOrigin = "comax" | "manual";

/** mart.employees. התאריכים מוחזרים לבעלים ולעובד עצמו; אצל כל אחד אחר הם NULL. */
export type EmployeeRow = {
  id: number;
  full_name: string;
  job_role: JobRole;
  store_id: number | null;
  is_active: boolean;
  comax_agent_code: string | null;
  hired_on: string | null;
  left_on: string | null;
  /** מאיפה הרשומה: מקומקס, או נוספה ידנית במסך. */
  origin: EmployeeOrigin;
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

/** שורה מ-app.list_auth_accounts(): חשבון במערכת הכניסה. בעלים בלבד. */
export type AuthAccountRow = {
  user_id: string;
  email: string | null;
  created_at: string | null;
  last_sign_in_at: string | null;
  /** האם האדם הפעיל בפועל אימות דו-שלבי (יש לו גורם מאומת). */
  has_verified_mfa: boolean;
  /** האם יש לו שורה ב-app_users, כלומר כבר קיבל גישה (גם אם הושבת). */
  has_app_user: boolean;
};

/** חשבון שנרשם בכניסה ועוד אין לו שורה ב-app_users. */
export type PendingAccount = {
  user_id: string;
  email: string | null;
  created_at: string | null;
  /** null: עוד לא נכנס אף פעם. למשל מי שהוזמן ועוד לא פתח את הקישור שבאימייל. */
  last_sign_in_at: string | null;
};

/** מה שמערכת הכניסה יודעת על משתמש, להצגה לצד השורה שלו. */
export type AccountInfo = { email: string | null; hasVerifiedMfa: boolean; lastSignInAt: string | null };

/** mart.ingest_runs_recent: 14 הריצות האחרונות של הצינור. בעלים בלבד. */
export type IngestRunRow = {
  id: number;
  trigger_source: string;
  status: string;
  started_at: string;
  finished_at: string | null;
  duration_seconds: number | null;
  business_date_from: string;
  business_date_to: string;
  failed_step: string | null;
  error_message: string | null;
  files_expected: number;
  files_pulled: number;
  rows_raw: number;
  rows_core: number;
  rows_failed: number;
};

export type Paged<T> = { rows: T[]; page: number; hasNext: boolean };

/** תוצאת קריאה: נתונים, או הודעה בעברית למה אין. */
export type Loaded<T> = { ok: true; data: T } | { ok: false; message: string };
