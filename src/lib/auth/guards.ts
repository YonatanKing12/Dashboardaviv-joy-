/**
 * שומרי ההרשאה. שכבת הגנה 2 מתוך 3 (ARCHITECTURE סעיף 5.3).
 *
 * כל עמוד, כל קריאה ב-queries.ts וכל פעולה ב-actions.ts מתחילים באחד מאלה:
 *
 *   const user = await requireModule("finance");      // לפי מפת ההרשאות, המועדף
 *   const user = await requireRole("owner", "buyer"); // כשפעולה צרה יותר מהמודול
 *   const user = await requireUser();                 // כל משתמש מורשה
 *
 * בדיקת lint (scripts/check-actions.mjs) נכשלת על פעולת שרת שלא מתחילה כך.
 */
import "server-only";

import { redirect } from "next/navigation";
import { getAuthState, type CurrentUser } from "./current-user";
import { rolesFor, type ModuleKey } from "./permissions";
import { requiresMfa, type Role } from "./roles";

export const LOGIN_PATH = "/login";
export const MFA_PATH = "/login/mfa";
export const FORBIDDEN_PATH = "/forbidden";

type RequireUserOptions = {
  /**
   * רק למסך האימות הדו-שלבי עצמו: מאפשר משתמש שעבר סיסמה אבל עוד לא קוד.
   * בכל מקום אחר משאירים כבוי.
   */
  allowPendingMfa?: boolean;
};

/** משתמש מחובר ומורשה. אחרת מפנה לכניסה, לאימות דו-שלבי או ל"אין הרשאה". */
export async function requireUser(options: RequireUserOptions = {}): Promise<CurrentUser> {
  const state = await getAuthState();

  if (state.status === "anonymous") redirect(LOGIN_PATH);
  if (state.status === "unprovisioned") redirect(FORBIDDEN_PATH);

  const { user } = state;
  if (!options.allowPendingMfa && requiresMfa(user.role) && user.assuranceLevel !== "aal2") {
    redirect(MFA_PATH);
  }
  return user;
}

/** משתמש שתפקידו אחד מהרשומים. תפקיד אחר מופנה ל"אין לך הרשאה". */
export async function requireRole(...roles: Role[]): Promise<CurrentUser> {
  const user = await requireUser();
  if (!roles.includes(user.role)) redirect(FORBIDDEN_PATH);
  return user;
}

/** משתמש שרשאי לראות את המודול, לפי מפת ההרשאות. */
export async function requireModule(key: ModuleKey): Promise<CurrentUser> {
  return requireRole(...rolesFor(key));
}
