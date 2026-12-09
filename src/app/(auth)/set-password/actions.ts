"use server";

/**
 * קביעת סיסמה אחרי קישור הזמנה או איפוס (src/app/auth/confirm).
 *
 * הפעולה מתחילה ב-requireLinkSession: רק מי שנכנס מקישור באימייל בחצי השעה האחרונה.
 * היא לא נותנת גישה לנתונים. אחריה ממשיכים ל-"/", ושם requireUser מפנה כרגיל:
 * לאימות דו-שלבי, למסך הבית של התפקיד, או ל"אין הרשאה" למי שעוד לא אושר.
 */
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { writeAudit } from "@/lib/audit";
import { getAuthState } from "@/lib/auth/current-user";
import { MFA_PATH, requireLinkSession } from "@/lib/auth/guards";
import { MFA_NEXT_SET_PASSWORD } from "@/lib/auth/link";
import { checkNewPassword } from "@/lib/auth/password-policy";
import { requiresMfa } from "@/lib/auth/roles";
import { createServerSupabase } from "@/lib/supabase/server";
import { mfaGate } from "./mfa-gate";

export type SetPasswordState = {
  /** שגיאה כללית, מעל הטופס. */
  error: string | null;
  /** שגיאה של שדה אחד. הסיסמה עצמה לא חוזרת לדפדפן. */
  field?: { name: "password" | "confirm"; message: string };
};

const MFA_FIRST = `${MFA_PATH}?next=${MFA_NEXT_SET_PASSWORD}`;
const TRY_AGAIN = "לא הצלחנו לשמור את הסיסמה. נסו שוב בעוד רגע.";

/** תרגום שגיאת Supabase להודעה. לא מציגים את הטקסט המקורי. */
function explain(code: string | undefined): SetPasswordState {
  if (code === "same_password") {
    return { error: null, field: { name: "password", message: "זו הסיסמה הקודמת. בחרו סיסמה אחרת." } };
  }
  if (code === "weak_password") {
    return {
      error: null,
      field: { name: "password", message: "הסיסמה חלשה מדי או מוכרת מדליפות. בחרו סיסמה אחרת, ארוכה יותר." },
    };
  }
  if (code === "reauthentication_needed" || code === "session_not_found" || code === "session_expired") {
    return { error: "פג תוקף הקישור. בקשו קישור חדש ממנהל המערכת." };
  }
  return { error: TRY_AGAIN };
}

/**
 * רישום ביומן, כשאפשר. app.write_audit דורשת תפקיד פעיל ו-session מהימן, ולכן:
 * - מוזמן שעוד לא אושר (אין שורה ב-app_users): לא נרשם.
 * - בעלים או מנהל שעוד לא עברו אימות דו-שלבי ב-session הזה: לא נרשם.
 * בשני המקרים האירוע נשמר ביומן של Supabase Auth עצמו. הסיסמה כבר נשמרה, ולכן
 * כישלון ברישום לא מפיל את הפעולה ולא מוצג למשתמש.
 */
async function recordPasswordSet(supabase: SupabaseClient, userId: string): Promise<void> {
  try {
    const state = await getAuthState();
    if (state.status !== "authenticated") return;
    const { user } = state;
    if (requiresMfa(user.role) && user.assuranceLevel !== "aal2") return;
    await writeAudit(supabase, {
      action: "password.set",
      entity: "auth.users",
      entityId: userId,
      summary: "המשתמש קבע לעצמו סיסמה דרך קישור מהאימייל",
    });
  } catch {
    // בכוונה בלי פירוט: אין כאן מה לרשום שאינו מזהה או שגיאת מסד.
    console.error("set-password: רישום ביומן הביקורת נכשל");
  }
}

export async function setPassword(_previous: SetPasswordState, formData: FormData): Promise<SetPasswordState> {
  const session = await requireLinkSession();
  const supabase = await createServerSupabase();

  // מי שהפעיל אימות דו-שלבי מקליד קוד לפני שהוא מחליף סיסמה.
  const gate = await mfaGate(supabase, session.assuranceLevel);
  if (gate === "required") redirect(MFA_FIRST);
  if (gate === "unknown") return { error: TRY_AGAIN };

  const checked = checkNewPassword({
    password: formData.get("password"),
    confirm: formData.get("confirm"),
    email: session.email,
  });
  if (!checked.ok) return { error: null, field: { name: checked.field, message: checked.message } };

  const { error } = await supabase.auth.updateUser({ password: checked.password });
  if (error) {
    if (error.code === "insufficient_aal") redirect(MFA_FIRST);
    return explain(error.code);
  }

  // Supabase מנתק את שאר ה-sessions של המשתמש כשהסיסמה מוחלפת. הקריאה הזאת חוזרת
  // על כך במפורש, כדי שזה לא יהיה תלוי בברירת מחדל. ה-session הנוכחי נשאר.
  try {
    await supabase.auth.signOut({ scope: "others" });
  } catch {
    // הסיסמה כבר הוחלפה; ממשיכים.
  }

  await recordPasswordSet(supabase, session.userId);

  // העמוד הראשי מפנה כל תפקיד למסך הבית שלו, ואם צריך, לאימות דו-שלבי.
  redirect("/");
}
