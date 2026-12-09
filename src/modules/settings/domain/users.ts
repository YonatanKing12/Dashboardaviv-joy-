/**
 * משתמשים והרשאות: מי רשאי להיכנס, באיזה תפקיד ולאיזה סניף.
 *
 * הכללים העסקיים, ומאיפה הם באים:
 * 1. ארבעה תפקידים: בעלים, מנהל סניף, רכש, סוכן מכירות (ARCHITECTURE 5.2).
 * 2. מנהל חייב סניף. סוכן חייב סניף וגם רשומת עובד, כי הפורטל מציג לו את
 *    הנתונים של העובד הזה (אילוצי app.app_users, הגירה 0003).
 * 3. עובד מקושר למשתמש אחד לכל היותר (UNIQUE על employee_id).
 * 4. חייב להישאר בעלים פעיל אחד לפחות (טריגר guard_last_owner).
 * 5. בעלים ומנהל חייבים אימות דו-שלבי; בלי זה המסד לא מחזיר להם דבר
 *    (app.session_is_trusted). המסך מציג את הדרישה ואם האדם הפעיל אותו בפועל
 *    (app.list_auth_accounts, הגירה 0021); הוא לא אוכף אותה.
 * 6. בחירה של המודול, לא כלל מהמסמכים: משתמש לא משנה את התפקיד של עצמו ולא משבית
 *    את עצמו, גם כשיש בעלים נוסף. כך אי אפשר לנעול את עצמך בטעות.
 * 7. בחירה של המודול: לבעלים ולרכש לא נשמר סניף, כי הם רואים את כל הרשת.
 *
 * הבדיקות כאן חוזרות על האילוצים של המסד כדי לתת הודעה ברורה לפני הכתיבה.
 * המסד נשאר הקובע.
 */
import type { Role } from "../types";

export type UserDraft = {
  displayName: string;
  role: Role;
  storeId: number | null;
  employeeId: number | null;
  isActive: boolean;
};

export type UserLike = {
  user_id: string;
  role: Role;
  store_id: number | null;
  employee_id: number | null;
  display_name: string;
  is_active: boolean;
};

export type Check = { ok: true } | { ok: false; message: string };

const OK: Check = { ok: true };
const fail = (message: string): Check => ({ ok: false, message });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** מזהה חשבון כפי שהוא מופיע בלוח הבקרה של מערכת הכניסה. */
export function isAccountId(value: string): boolean {
  return UUID.test(value.trim());
}

/** תפקידים שעובדים בסניף אחד, ולכן הסניף נשמר להם. */
export function roleNeedsStore(role: Role): boolean {
  return role === "manager" || role === "agent";
}

export function roleNeedsEmployee(role: Role): boolean {
  return role === "agent";
}

/** מנקה את הטיוטה לפי התפקיד: בלי סניף למי שרואה את כל הרשת, ושם בלי רווחים מיותרים. */
export function normalizeUserDraft(draft: UserDraft): UserDraft {
  return {
    ...draft,
    displayName: draft.displayName.trim().replace(/\s+/g, " "),
    storeId: roleNeedsStore(draft.role) ? draft.storeId : null,
  };
}

export type UserCheckContext = {
  /** כל המשתמשים הקיימים. */
  users: readonly UserLike[];
  /** מזהי הסניפים שאפשר לשייך אליהם. */
  storeIds: readonly number[];
  employeeIds: readonly number[];
  /** מי מבצע את השינוי. */
  actorId: string;
  /** המשתמש שעורכים, או null כשנותנים גישה לחשבון חדש. */
  targetId: string | null;
};

export function checkUserDraft(input: UserDraft, ctx: UserCheckContext): Check {
  const draft = normalizeUserDraft(input);
  if (draft.displayName.length < 2) return fail("צריך שם מלא, שני תווים לפחות.");
  if (draft.displayName.length > 80) return fail("השם ארוך מדי. עד 80 תווים.");

  if (roleNeedsStore(draft.role) && draft.storeId === null) {
    return fail(draft.role === "manager" ? "מנהל סניף חייב סניף." : "סוכן מכירות חייב סניף.");
  }
  if (draft.storeId !== null && !ctx.storeIds.includes(draft.storeId)) {
    return fail("הסניף שנבחר לא קיים. רענן את העמוד ובחר שוב.");
  }
  if (roleNeedsEmployee(draft.role) && draft.employeeId === null) {
    return fail("סוכן מכירות חייב להיות מקושר לעובד, כדי שיראה את הנתונים של עצמו.");
  }
  if (draft.employeeId !== null) {
    if (!ctx.employeeIds.includes(draft.employeeId)) {
      return fail("העובד שנבחר לא קיים. רענן את העמוד ובחר שוב.");
    }
    const taken = ctx.users.find((u) => u.employee_id === draft.employeeId && u.user_id !== ctx.targetId);
    if (taken) return fail(`העובד הזה כבר מקושר למשתמש ${taken.display_name}. בטל שם את הקישור קודם.`);
  }

  const before = ctx.targetId ? ctx.users.find((u) => u.user_id === ctx.targetId) : undefined;
  if (ctx.targetId && !before) return fail("המשתמש לא נמצא. רענן את העמוד.");

  if (before) {
    const losesOwner = before.role === "owner" && before.is_active && (draft.role !== "owner" || !draft.isActive);
    if (ctx.targetId === ctx.actorId) {
      if (draft.role !== before.role) return fail("אי אפשר לשנות את התפקיד של עצמך. בעלים אחר צריך לעשות את זה.");
      if (!draft.isActive) return fail("אי אפשר להשבית את עצמך. בעלים אחר צריך לעשות את זה.");
    }
    if (losesOwner && countActiveOwners(ctx.users) <= 1) {
      return fail("זה הבעלים הפעיל האחרון. קודם תן תפקיד בעלים למישהו אחר.");
    }
  }
  return OK;
}

export function countActiveOwners(users: readonly UserLike[]): number {
  return users.filter((u) => u.role === "owner" && u.is_active).length;
}

export type UserChangeKind = "role" | "store" | "employee" | "active" | "name";

/** מה השתנה בין המצב הקיים לטיוטה. מזה נגזר מה נרשם ביומן. */
export function diffUser(before: UserLike, input: UserDraft): UserChangeKind[] {
  const draft = normalizeUserDraft(input);
  const changes: UserChangeKind[] = [];
  if (before.role !== draft.role) changes.push("role");
  if (before.store_id !== draft.storeId) changes.push("store");
  if (before.employee_id !== draft.employeeId) changes.push("employee");
  if (before.is_active !== draft.isActive) changes.push("active");
  if (before.display_name !== draft.displayName) changes.push("name");
  return changes;
}

const ROLE_ORDER: Record<Role, number> = { owner: 0, manager: 1, buyer: 2, agent: 3 };

/** פעילים קודם, אחר כך לפי תפקיד (בעלים ראשון), ואז לפי שם. */
export function sortUsers<T extends UserLike>(users: readonly T[]): T[] {
  return [...users].sort(
    (a, b) =>
      Number(b.is_active) - Number(a.is_active) ||
      ROLE_ORDER[a.role] - ROLE_ORDER[b.role] ||
      a.display_name.localeCompare(b.display_name, "he"),
  );
}

/**
 * מה לומר על אימות דו-שלבי. מי חייב נקבע במקום אחד, lib/auth/roles (requiresMfa),
 * והקורא מעביר את התשובה. verified: האם האדם הפעיל אותו בפועל, לפי מערכת הכניסה
 * (app.list_auth_accounts); null כשהנתון לא זמין, ואז מוצגת רק הדרישה.
 */
export function mfaNote(required: boolean, verified: boolean | null = null): string {
  if (verified === true) return required ? "הופעל. חובה לתפקיד הזה." : "הופעל, אף שאינו חובה לתפקיד הזה.";
  if (verified === false) {
    return required
      ? "עוד לא הופעל. חובה לתפקיד הזה: עד שיפעיל, המערכת לא מציגה לו שום נתון."
      : "לא הופעל. לא חובה לתפקיד הזה.";
  }
  return required ? "חובה. בלי אימות דו-שלבי המערכת לא מציגה לו שום נתון." : "לא חובה לתפקיד הזה.";
}

type AccountLike = {
  user_id: string;
  email: string | null;
  created_at: string | null;
  last_sign_in_at: string | null;
  has_verified_mfa: boolean;
  has_app_user: boolean;
};

/** מי נרשם במערכת הכניסה ועוד לא קיבל גישה, מהחדש לישן. */
export function pendingAccounts(
  accounts: readonly AccountLike[],
): Array<{ user_id: string; email: string | null; created_at: string | null; last_sign_in_at: string | null }> {
  return accounts
    .filter((account) => !account.has_app_user)
    .map((account) => ({
      user_id: account.user_id,
      email: account.email,
      created_at: account.created_at,
      last_sign_in_at: account.last_sign_in_at,
    }))
    .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
}

/**
 * השורה שמתחת לחשבון ממתין. חשבון שהוזמן באימייל מופיע ברשימה מרגע ההזמנה, גם לפני
 * שהאדם פתח את הקישור; "עוד לא נכנס" מבדיל אותו ממי שכבר קבע סיסמה ונכנס.
 */
export function pendingNote(createdOn: string | null, hasSignedIn: boolean): string {
  const created = createdOn ? `נוצר ב-${createdOn}` : "תאריך היצירה לא ידוע";
  return hasSignedIn ? `${created}. כבר נכנס, ומחכה לתפקיד.` : `${created}. עוד לא נכנס.`;
}

/** מה שמערכת הכניסה יודעת על כל חשבון, לפי מזהה המשתמש. */
export function accountInfoById(
  accounts: readonly AccountLike[],
): Map<string, { email: string | null; hasVerifiedMfa: boolean; lastSignInAt: string | null }> {
  return new Map(
    accounts.map((account) => [
      account.user_id,
      { email: account.email, hasVerifiedMfa: account.has_verified_mfa, lastSignInAt: account.last_sign_in_at },
    ]),
  );
}
