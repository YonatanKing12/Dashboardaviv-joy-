/**
 * המשתמש הנוכחי: זהות מ-Supabase Auth, תפקיד וסניף מטבלת app_users.
 *
 * התפקיד נקרא מהמסד ולא מה-JWT או מ-metadata, שהמשתמש יכול לערוך.
 * התוצאה נשמרת לאורך בקשה אחת (React cache), כך ש-layout, עמוד ופעולה
 * שקוראים כולם ל-requireUser עולים קריאה אחת למסד.
 */
import "server-only";

import { cache } from "react";
import { createServerSupabase } from "@/lib/supabase/server";
import { isRole, type Role } from "./roles";

/**
 * החוזה מול הסכמה: app.app_users (supabase/migrations/20261209000003_identity.sql).
 * מדיניות ה-RLS מאפשרת לכל משתמש לקרוא את השורה של עצמו, גם לפני אימות דו-שלבי.
 * אם שם הטבלה או העמודות משתנים, מעדכנים כאן בלבד.
 */
const APP_USERS = {
  schema: "app",
  table: "app_users",
  columns: "user_id, role, store_id, employee_id, display_name, is_active",
} as const;

export type CurrentUser = {
  id: string;
  email: string | null;
  name: string;
  role: Role;
  /** הסניף של מנהל או סוכן (app_users.store_id, מזהה ב-core.stores). null למי שאינו משויך לסניף. */
  branchId: number | null;
  /** העובד שמאחורי המשתמש (core.employees). חובה לסוכן; לפיו הפורטל מציג את הנתונים שלו. */
  employeeId: number | null;
  /** רמת האימות של ה-session: aal2 אחרי אימות דו-שלבי. */
  assuranceLevel: "aal1" | "aal2";
};

export type AuthState =
  | { status: "anonymous" }
  /** מחובר ב-Supabase, אבל אין לו שורה פעילה ב-app_users. אין גישה לכלום. */
  | { status: "unprovisioned"; email: string | null }
  | { status: "authenticated"; user: CurrentUser };

type AppUserRow = {
  user_id: string;
  role: unknown;
  store_id: number | null;
  employee_id: number | null;
  display_name: string | null;
  is_active: boolean | null;
};

export const getAuthState = cache(async (): Promise<AuthState> => {
  const supabase = await createServerSupabase();

  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return { status: "anonymous" };

  const email = typeof claims.email === "string" ? claims.email : null;

  const { data: row, error: rowError } = await supabase
    .schema(APP_USERS.schema)
    .from(APP_USERS.table)
    .select(APP_USERS.columns)
    .eq("user_id", claims.sub)
    .maybeSingle<AppUserRow>();

  // שגיאה בקריאה, שורה חסרה, משתמש מושבת או תפקיד לא מוכר: כולם נחסמים.
  if (rowError || !row || row.is_active !== true || !isRole(row.role)) {
    return { status: "unprovisioned", email };
  }

  return {
    status: "authenticated",
    user: {
      id: row.user_id,
      email,
      name: row.display_name?.trim() || email || "משתמש",
      role: row.role,
      branchId: row.store_id,
      employeeId: row.employee_id,
      assuranceLevel: claims.aal === "aal2" ? "aal2" : "aal1",
    },
  };
});

/** המשתמש המחובר עם תפקיד וסניף, או null אם אין משתמש מורשה. לא מפנה לשום מקום. */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  const state = await getAuthState();
  return state.status === "authenticated" ? state.user : null;
}
