import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { homePathFor } from "@/lib/auth/permissions";
import { createServerSupabase } from "@/lib/supabase/server";
import { Button } from "@/ui";
import { signOut } from "../actions";
import { ChallengeForm, EnrollForm } from "./mfa-forms";

export const metadata: Metadata = { title: "אימות דו-שלבי" };

/**
 * השלב שבין סיסמה לכניסה, לבעלים ולמנהלים (ARCHITECTURE סעיף 5.1).
 * requireUser מפנה לכאן כל עוד ה-session ברמת aal1.
 */
export default async function MfaPage() {
  const user = await requireUser({ allowPendingMfa: true });
  if (user.assuranceLevel === "aal2") redirect(homePathFor(user.role));

  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.mfa.listFactors();
  const factor = data?.totp.find((f) => f.status === "verified");

  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight text-ink">אימות דו-שלבי</h1>
      <p className="mt-2 mb-8 text-ink-muted">
        {factor
          ? "הקלידו את הקוד מאפליקציית האימות בטלפון."
          : "התפקיד שלך רואה מידע רגיש, ולכן נדרש שלב אימות נוסף. ההגדרה חד-פעמית ולוקחת דקה."}
      </p>
      {factor ? <ChallengeForm factorId={factor.id} /> : <EnrollForm />}
      <form action={signOut} className="mt-4">
        <Button type="submit" variant="ghost" block>
          התנתקות
        </Button>
      </form>
    </>
  );
}
