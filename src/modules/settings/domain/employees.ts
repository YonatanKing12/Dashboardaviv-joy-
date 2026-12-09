/**
 * עובדים: מה שהמסך משלים על מה שמגיע מקומקס.
 *
 * הכללים העסקיים, ומאיפה הם באים:
 * 1. עובדים מגיעים מקומקס. לעובד שמקורו בקומקס השם נשאר כפי שהגיע; המסך קובע רק
 *    תפקיד בעבודה, סניף ופעיל (app.save_employee, הגירה 0016).
 * 2. אפשר להוסיף עובד שאינו סוכן בקומקס, למשל מנקה או נהג (אותה פונקציה, מזהה ריק).
 * 3. שנים-עשר תפקידי עבודה: רשימת ה-CHECK על core.employees.job_role (הגירה 0002),
 *    שממשיכה את הרשימה של המערכת הישנה (legacy-mapping/04, admin/employees).
 * 4. תפקיד בעבודה הוא תיוג ואינו הרשאה. ההרשאה נקבעת למשתמש (הערה על העמודה, הגירה 0002).
 * 5. אין כאן שכר. תעריפים נמצאים במסך השכר (ARCHITECTURE 5.6).
 */
import type { JobRole } from "../types";

export const JOB_ROLES: ReadonlyArray<{ value: JobRole; label: string }> = [
  { value: "agent", label: "סוכן מכירות" },
  { value: "manager", label: "מנהל סניף" },
  { value: "shift_lead", label: "אחראי משמרת" },
  { value: "cashier", label: "קופאי" },
  { value: "technician", label: "טכנאי" },
  { value: "warehouse", label: "מחסנאי" },
  { value: "driver", label: "נהג" },
  { value: "admin", label: "משרד" },
  { value: "owner", label: "בעלים" },
  { value: "cleaner", label: "ניקיון" },
  { value: "security", label: "אבטחה" },
  { value: "other", label: "אחר" },
];

export function isJobRole(value: unknown): value is JobRole {
  return typeof value === "string" && JOB_ROLES.some((r) => r.value === value);
}

export function jobRoleLabel(role: JobRole): string {
  return JOB_ROLES.find((r) => r.value === role)?.label ?? "אחר";
}

export type EmployeeDraft = {
  fullName: string;
  jobRole: JobRole;
  storeId: number | null;
  isActive: boolean;
};

export type EmployeeCheck = { ok: true; draft: EmployeeDraft } | { ok: false; message: string };

export function checkEmployeeDraft(input: EmployeeDraft, storeIds: readonly number[]): EmployeeCheck {
  const fullName = input.fullName.trim().replace(/\s+/g, " ");
  if (fullName.length < 2) return { ok: false, message: "צריך שם מלא, שני תווים לפחות." };
  if (fullName.length > 80) return { ok: false, message: "השם ארוך מדי. עד 80 תווים." };
  if (input.storeId !== null && !storeIds.includes(input.storeId)) {
    return { ok: false, message: "הסניף שנבחר לא קיים. רענן את העמוד ובחר שוב." };
  }
  return { ok: true, draft: { ...input, fullName } };
}

/** העובד מגיע מקומקס אם יש לו מספר סוכן. זה הסימן היחיד שהמסך רואה. */
export function isFromComax(employee: { comax_agent_code: string | null }): boolean {
  return employee.comax_agent_code !== null && employee.comax_agent_code.trim() !== "";
}

/** מנקה טקסט חיפוש לפני שהוא נכנס לשאילתה: בלי תווים שיש להם משמעות בסינון. */
export function cleanSearch(value: string | undefined): string {
  return (value ?? "")
    .replace(/[%_,()\\*]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40);
}

/** מספר עמוד מכתובת: שלם, 1 ומעלה. כל ערך אחר הוא העמוד הראשון. */
export function parsePage(value: string | undefined): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 10_000 ? n : 1;
}

/** טווח השורות לעמוד. מבקשים שורה אחת יותר כדי לדעת אם יש עמוד הבא, בלי לספור הכול. */
export function pageRange(page: number, pageSize: number): { from: number; to: number } {
  const from = (page - 1) * pageSize;
  return { from, to: from + pageSize };
}

export function splitPage<T>(fetched: readonly T[], page: number, pageSize: number) {
  return { rows: fetched.slice(0, pageSize), page, hasNext: fetched.length > pageSize };
}
