/**
 * נתוני דוגמה לתצוגה המקדימה (/dev/preview/settings). הכול מומצא וגנרי: אין כאן שם
 * של עובד, סניף או סכום אמיתי. כולל את המקרים הקשים: שם ארוך, מחסן שלא סווג,
 * משתמש מושבת, עובד בלי סניף, ריצה שנכשלה ונתון חסר.
 */
import type {
  AppUserRow,
  AuditRow,
  DataStatusRow,
  DirectoryRow,
  EmployeeRow,
  PendingAccount,
  SettingRow,
  StoreRow,
} from "./types";

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export const FIXTURE_NOW = new Date("2026-12-10T06:30:00Z");
export const FIXTURE_ACTOR_ID = uid(1);

const store = (id: number, over: Partial<StoreRow>): StoreRow => ({
  id,
  comax_code: id,
  name: `מחסן ${id}`,
  short_name: null,
  kind: "branch",
  counts_in_inventory: true,
  is_sales_point: true,
  parent_store_id: null,
  is_active: true,
  display_order: id * 10,
  ...over,
});

export const fixtureStores: StoreRow[] = [
  store(1, { name: "סניף א", short_name: "סניף א" }),
  store(2, { name: "סניף ב" }),
  store(3, { name: "סניף ג עם שם ארוך במיוחד כפי שהוא מגיע מקומקס", short_name: "סניף ג" }),
  store(4, { name: "מחסן מרכזי", kind: "backroom", is_sales_point: false }),
  store(5, { name: "סלקום סניף א", kind: "cellcom", counts_in_inventory: false, is_sales_point: false, parent_store_id: 1 }),
  store(6, { name: "מעבדה", kind: "lab", counts_in_inventory: false, is_sales_point: false }),
  store(7, { name: "אונליין", kind: "online", counts_in_inventory: false }),
  store(8, { name: "מחסן חדש 108", comax_code: 108, kind: "unclassified", counts_in_inventory: false, is_sales_point: false }),
  store(9, { name: "מחסן חדש 109", comax_code: 109, kind: "unclassified", counts_in_inventory: false, is_sales_point: false }),
  store(10, { name: "סניף ישן", kind: "closed", counts_in_inventory: false, is_sales_point: false, is_active: false }),
];

const employee = (id: number, over: Partial<EmployeeRow> = {}): EmployeeRow => ({
  id,
  full_name: `עובד ${id}`,
  job_role: "agent",
  store_id: ((id - 1) % 3) + 1,
  is_active: true,
  comax_agent_code: String(100 + id),
  ...over,
});

export const fixtureEmployees: EmployeeRow[] = [
  employee(1, { job_role: "manager" }),
  employee(2),
  employee(3),
  employee(4, { full_name: "עובד 4 עם שם משפחה כפול וארוך מאוד" }),
  employee(5, { job_role: "cashier" }),
  employee(6, { job_role: "technician", store_id: null }),
  employee(7, { job_role: "driver", store_id: null, comax_agent_code: null }),
  employee(8, { is_active: false }),
  employee(9, { job_role: "shift_lead" }),
];

const user = (n: number, over: Partial<AppUserRow>): AppUserRow => ({
  user_id: uid(n),
  role: "agent",
  store_id: null,
  employee_id: null,
  display_name: `משתמש ${n}`,
  is_active: true,
  created_at: "2026-12-01T08:00:00Z",
  updated_at: "2026-12-08T09:30:00Z",
  ...over,
});

export const fixtureUsers: AppUserRow[] = [
  user(1, { role: "owner", display_name: "בעלים לדוגמה" }),
  user(2, { role: "buyer", display_name: "קניינית לדוגמה" }),
  user(3, { role: "manager", display_name: "מנהל סניף א", store_id: 1, employee_id: 1 }),
  user(4, { role: "manager", display_name: "מנהלת סניף ב", store_id: 2 }),
  user(5, { role: "agent", display_name: "עובד 2", store_id: 2, employee_id: 2 }),
  user(6, { role: "agent", display_name: "עובד 4 עם שם משפחה כפול וארוך מאוד", store_id: 1, employee_id: 4 }),
  user(7, { role: "agent", display_name: "עובד 8", store_id: 2, employee_id: 8, is_active: false }),
];

export const fixtureDirectory: DirectoryRow[] = fixtureUsers.map((u) => ({
  user_id: u.user_id,
  display_name: u.display_name,
  role: u.role,
}));

/** איך תיראה רשימת הממתינים כשיהיה לה מקור. היום המסך האמיתי מקבל null. */
export const fixturePending: PendingAccount[] = [
  { user_id: uid(21), email: "new.person@example.com", created_at: "2026-12-09T14:20:00Z" },
  { user_id: uid(22), email: null, created_at: "2026-12-08T10:05:00Z" },
];

export const fixtureStatusOk: DataStatusRow = {
  last_run_at: "2026-12-10T01:00:00Z",
  last_run_status: "success",
  last_success_at: "2026-12-10T01:12:00Z",
  sales_through: "2026-12-09",
  agent_sales_through: "2026-12-09",
  stock_through: "2026-12-09",
  receipts_through: "2026-12-07",
  unclassified_stores: 2,
  refreshed_at: "2026-12-10T01:12:00Z",
};

export const fixtureStatusFailed: DataStatusRow = {
  ...fixtureStatusOk,
  last_run_status: "failed",
  last_success_at: "2026-12-08T01:11:00Z",
  sales_through: "2026-12-07",
  agent_sales_through: "2026-12-07",
  stock_through: "2026-12-06",
  receipts_through: null,
};

const audit = (id: number, over: Partial<AuditRow>): AuditRow => ({
  id,
  occurred_at: "2026-12-09T12:00:00Z",
  actor_id: uid(1),
  actor_role: "owner",
  action: "UPDATE",
  entity: "app.app_users",
  entity_id: null,
  summary: null,
  ...over,
});

export const fixtureAudit: AuditRow[] = [
  audit(112, { occurred_at: "2026-12-10T05:41:00Z", action: "store.classify", entity: "core.stores", summary: "מחסן חדש 107: סלקום, לא נספר במלאי" }),
  audit(111, { occurred_at: "2026-12-10T05:41:00Z", entity: "core.stores" }),
  audit(110, { occurred_at: "2026-12-09T16:02:00Z", action: "user.role_change", summary: "התפקיד של מנהלת סניף ב שונה מסוכן מכירות למנהל סניף" }),
  audit(109, { occurred_at: "2026-12-09T16:02:00Z" }),
  audit(108, { occurred_at: "2026-12-09T11:15:00Z", actor_id: uid(2), actor_role: "buyer", action: "INSERT", entity: "app.receipt_decisions" }),
  audit(107, { occurred_at: "2026-12-09T09:30:00Z", action: "user.deactivate", summary: "עובד 8 הושבת ולא יכול להיכנס" }),
  audit(106, { occurred_at: "2026-12-09T01:10:00Z", actor_id: null, actor_role: null, action: "INSERT", entity: "app.check_import_batches" }),
  audit(105, { occurred_at: "2026-12-08T18:44:00Z", action: "DELETE", entity: "app.checks" }),
  audit(104, { occurred_at: "2026-12-08T13:20:00Z", actor_id: uid(99), action: "UPDATE", entity: "app.settings" }),
];

export const fixtureSettings: SettingRow[] = [
  {
    key: "dashboard.gross_profit_target_pct",
    value_type: "number",
    value_number: 13,
    value_text: null,
    value_bool: null,
    label: "יעד רווח גולמי",
    unit: "%",
    min_value: 0,
    max_value: 100,
    updated_at: "2026-12-09T00:00:00Z",
  },
  {
    key: "receipts.return_window_days",
    value_type: "number",
    value_number: 14,
    value_text: null,
    value_bool: null,
    label: "חלון ההחזרה לספק, בימים מיום הכניסה",
    unit: "ימים",
    min_value: 1,
    max_value: 365,
    updated_at: "2026-12-09T00:00:00Z",
  },
  {
    key: "procurement.horizon_days",
    value_type: "number",
    value_number: 14,
    value_text: null,
    value_bool: null,
    label: "אופק הזמנה",
    unit: "ימים",
    min_value: 1,
    max_value: 180,
    updated_at: "2026-12-09T00:00:00Z",
  },
];
