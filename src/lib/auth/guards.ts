/**
 * שומרי ההרשאה. שכבת הגנה 2 מתוך 3 (ARCHITECTURE סעיף 5.3).
 *
 * כל עמוד, כל קריאה ב-queries.ts וכל פעולה ב-actions.ts מתחילים באחד מאלה:
 *
 *   const user = await requireModule("finance");      // לפי מפת ההרשאות, המועדף
 *   const user = await requireRole("owner", "buyer"); // כשפעולה צרה יותר מהמודול
 *   const user = await requireUser();                 // כל משתמש מורשה
 *
 * ושומר אחד נוסף, למסך קביעת הסיסמה בלבד:
 *
 *   const session = await requireLinkSession();       // נכנס מקישור באימייל, לאחרונה
 *
 * בדיקת lint (scripts/check-actions.mjs) נכשלת על פעולת שרת שלא מתחילה כך.
 */
import "server-only";

import { redirect } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { getAuthState, type CurrentUser } from "./current-user";
import { isRecentLinkSession } from "./link";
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

/** מי שנכנס מקישור הזמנה או איפוס. עוד לא בהכרח משתמש מורשה: ייתכן שאין לו תפקיד. */
export type LinkSession = {
  userId: string;
  email: string | null;
  assuranceLevel: "aal1" | "aal2";
};

/**
 * למסך קביעת הסיסמה ולפעולה שלו בלבד. עובר רק session שנפתח מקישור באימייל
 * בחצי השעה האחרונה (lib/auth/link.ts). כניסה רגילה בסיסמה לא עוברת, גם אחרי
 * אימות דו-שלבי: כך אי אפשר להחליף סיסמה מדפדפן שנשאר פתוח, בלי הקישור.
 *
 * השומר לא דורש שורה ב-app_users: מוזמן חדש קובע סיסמה לפני שהבעלים אישר אותו.
 * הוא לא נותן גישה לשום נתון; אחרי קביעת הסיסמה ממשיכים ל-requireUser כרגיל.
 */
export async function requireLinkSession(): Promise<LinkSession> {
  const supabase = await createServerSupabase();

  // getClaims מאמת את חתימת ה-JWT. כישלון באימות חוסם, לא פותח.
  let claims: { sub?: unknown; email?: unknown; aal?: unknown; amr?: unknown } | null = null;
  try {
    const { data, error } = await supabase.auth.getClaims();
    if (!error && data?.claims) claims = data.claims;
  } catch {
    claims = null;
  }

  if (!claims || typeof claims.sub !== "string" || claims.sub === "") redirect(LOGIN_PATH);
  // מחובר, אבל לא מקישור טרי: ממשיך למסלול הרגיל, שם requireUser מחליט.
  if (!isRecentLinkSession(claims.amr, Math.floor(Date.now() / 1000))) redirect("/");

  return {
    userId: claims.sub,
    email: typeof claims.email === "string" ? claims.email : null,
    assuranceLevel: claims.aal === "aal2" ? "aal2" : "aal1",
  };
}
