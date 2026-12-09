import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MFA_PATH, requireLinkSession } from "@/lib/auth/guards";
import { MFA_NEXT_SET_PASSWORD } from "@/lib/auth/link";
import { createServerSupabase } from "@/lib/supabase/server";
import { Button } from "@/ui";
import { signOut } from "../login/actions";
import { setPassword } from "./actions";
import { mfaGate } from "./mfa-gate";
import { SetPasswordForm } from "./set-password-form";

export const metadata: Metadata = { title: "קביעת סיסמה" };

/**
 * קביעת סיסמה אחרי קישור הזמנה או איפוס. מגיעים לכאן רק מ-‎/auth/confirm:
 * requireLinkSession דוחה כל session שלא נפתח מקישור באימייל בחצי השעה האחרונה.
 * העמוד לא קורא ל-requireUser, כי מוזמן חדש עוד לא אושר ואין לו תפקיד.
 * אין כאן שום נתון מהמערכת, רק כתובת האימייל של החשבון עצמו.
 */
export default async function SetPasswordPage() {
  const session = await requireLinkSession();

  // מי שכבר הפעיל אימות דו-שלבי מקליד קוד קודם, ואז חוזר לכאן.
  const supabase = await createServerSupabase();
  if ((await mfaGate(supabase, session.assuranceLevel)) === "required") {
    redirect(`${MFA_PATH}?next=${MFA_NEXT_SET_PASSWORD}`);
  }

  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight text-ink">קביעת סיסמה</h1>
      <p className="mt-2 mb-8 text-ink-muted">
        {session.email ? (
          <>
            בוחרים סיסמה לחשבון:
            <bdi dir="ltr" className="block break-all text-right font-medium text-ink">
              {session.email}
            </bdi>
            רק אתם יודעים אותה.
          </>
        ) : (
          "בוחרים סיסמה לחשבון. רק אתם יודעים אותה."
        )}
      </p>
      <SetPasswordForm action={setPassword} email={session.email} />
      <form action={signOut} className="mt-4">
        <Button type="submit" variant="ghost" block>
          ביטול והתנתקות
        </Button>
      </form>
    </>
  );
}
