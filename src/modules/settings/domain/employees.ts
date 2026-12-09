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
 * 6. תאריך תחילת העבודה ותאריך הסיום נערכים כאן. app.save_employee (הגירה 0021) משאירה
 *    תאריך קיים כשהשדה נשלח ריק, ולכן אפשר לקבוע או לשנות תאריך אבל לא לרוקן אותו.
 *    המסך לא מציע ריקון.
 * 7. מקור הרשומה (קומקס או ידני) מגיע מהעמודה origin, לא מניחוש לפי מספר הסוכן.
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
  /** YYYY-MM-DD, או null: לא לשנות את מה ששמור (ובעובד חדש: בלי תאריך). */
  hiredOn: string | null;
  leftOn: string | null;
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** תאריך מהטופס: ריק הופך ל-null, ערך שאינו תאריך אמיתי נשאר כמו שהוא כדי להידחות בבדיקה. */
export function dateOrNull(value: string | null | undefined): string | null {
  const text = (value ?? "").trim();
  return text === "" ? null : text;
}

function isRealDay(value: string): boolean {
  if (!ISO_DAY.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value;
}

/**
 * האם מותר לשלוח את התאריך: אי אפשר לרוקן תאריך שכבר שמור (המסד היה משאיר אותו,
 * והמסך היה מראה שהוא נמחק).
 */
export function clearsStoredDate(stored: string | null, next: string | null): boolean {
  return stored !== null && next === null;
}

export type EmployeeCheck = { ok: true; draft: EmployeeDraft } | { ok: false; message: string };

export function checkEmployeeDraft(input: EmployeeDraft, storeIds: readonly number[]): EmployeeCheck {
  const fullName = input.fullName.trim().replace(/\s+/g, " ");
  if (fullName.length < 2) return { ok: false, message: "צריך שם מלא, שני תווים לפחות." };
  if (fullName.length > 80) return { ok: false, message: "השם ארוך מדי. עד 80 תווים." };
  if (input.storeId !== null && !storeIds.includes(input.storeId)) {
    return { ok: false, message: "הסניף שנבחר לא קיים. רענן את העמוד ובחר שוב." };
  }
  const hiredOn = dateOrNull(input.hiredOn);
  const leftOn = dateOrNull(input.leftOn);
  if (hiredOn !== null && !isRealDay(hiredOn)) return { ok: false, message: "תאריך תחילת העבודה לא תקין." };
  if (leftOn !== null && !isRealDay(leftOn)) return { ok: false, message: "תאריך סיום העבודה לא תקין." };
  if (hiredOn !== null && leftOn !== null && leftOn < hiredOn) {
    return { ok: false, message: "תאריך הסיום לא יכול להיות לפני תאריך תחילת העבודה." };
  }
  return { ok: true, draft: { ...input, fullName, hiredOn, leftOn } };
}

/** העובד מגיע מקומקס לפי מקור הרשומה במסד (core.employees.origin). */
export function isFromComax(employee: { origin: string }): boolean {
  return employee.origin === "comax";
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
