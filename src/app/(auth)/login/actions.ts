"use server";

/**
 * פעולות הכניסה וההתנתקות. אלה הפעולות היחידות במערכת שרצות בלי משתמש מחובר,
 * ולכן הקובץ הזה הוא החריג היחיד ב-scripts/check-actions.mjs.
 */
import { redirect } from "next/navigation";
import { z } from "zod";
import { LOGIN_PATH } from "@/lib/auth/guards";
import { createServerSupabase } from "@/lib/supabase/server";

export type SignInState = { error: string | null; email: string };

const credentialsSchema = z.object({
  email: z.email(),
  password: z.string().min(1),
});

export async function signIn(_previous: SignInState, formData: FormData): Promise<SignInState> {
  const rawEmail = formData.get("email");
  const email = typeof rawEmail === "string" ? rawEmail.trim() : "";

  const parsed = credentialsSchema.safeParse({ email, password: formData.get("password") });
  if (!parsed.success) {
    return { error: "צריך למלא אימייל תקין וסיסמה.", email };
  }

  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);

  if (error) {
    // אותה הודעה לאימייל שלא קיים ולסיסמה שגויה, כדי לא לחשוף מי רשום.
    const unreachable = !error.status || error.status >= 500;
    return {
      error: unreachable
        ? "לא הצלחנו להגיע לשרת הכניסה. בדקו את החיבור ונסו שוב."
        : "האימייל או הסיסמה לא נכונים.",
      email,
    };
  }

  // העמוד הראשי מפנה כל תפקיד למסך הבית שלו, ואם צריך, לאימות דו-שלבי.
  redirect("/");
}

export async function signOut(): Promise<void> {
  const supabase = await createServerSupabase();
  await supabase.auth.signOut();
  redirect(LOGIN_PATH);
}
