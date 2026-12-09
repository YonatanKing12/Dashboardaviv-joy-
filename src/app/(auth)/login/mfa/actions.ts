"use server";

/**
 * אימות דו-שלבי (TOTP) דרך Supabase Auth MFA.
 * כל הפעולות כאן דורשות משתמש שכבר עבר סיסמה (allowPendingMfa),
 * כי זה בדיוק השלב שבין סיסמה לקוד.
 */
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireUser } from "@/lib/auth/guards";
import { MFA_NEXT_SET_PASSWORD, SET_PASSWORD_PATH } from "@/lib/auth/link";
import { homePathFor } from "@/lib/auth/permissions";
import { createServerSupabase } from "@/lib/supabase/server";

export type EnrollState =
  | { step: "idle"; error: string | null }
  | { step: "scan"; factorId: string; qrCode: string; secret: string; error: string | null };

export type VerifyState = { error: string | null };

const codeSchema = z.object({
  factorId: z.string().min(1),
  code: z.string().regex(/^\d{6}$/),
});

/** מתחיל רישום של אפליקציית אימות ומחזיר קוד QR לסריקה. */
export async function startEnrollment(): Promise<EnrollState> {
  await requireUser({ allowPendingMfa: true });
  const supabase = await createServerSupabase();

  // ניסיון רישום קודם שלא הושלם משאיר גורם לא מאומת; מנקים אותו לפני רישום חדש.
  const { data: existing } = await supabase.auth.mfa.listFactors();
  for (const factor of existing?.all ?? []) {
    if (factor.factor_type === "totp" && factor.status === "unverified") {
      await supabase.auth.mfa.unenroll({ factorId: factor.id });
    }
  }

  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", issuer: "Compass" });
  if (error || !data) {
    return { step: "idle", error: "לא הצלחנו להתחיל את ההגדרה. נסו שוב בעוד רגע." };
  }
  return { step: "scan", factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret, error: null };
}

/** מאמת קוד בן שש ספרות. משמש גם לסיום רישום וגם לכניסה רגילה. */
export async function verifyCode(_previous: VerifyState, formData: FormData): Promise<VerifyState> {
  const user = await requireUser({ allowPendingMfa: true });

  const rawCode = formData.get("code");
  const parsed = codeSchema.safeParse({
    factorId: formData.get("factorId"),
    code: typeof rawCode === "string" ? rawCode.replace(/\s/g, "") : rawCode,
  });
  if (!parsed.success) return { error: "הקוד הוא שש ספרות." };

  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.mfa.challengeAndVerify(parsed.data);
  if (error) return { error: "הקוד לא התקבל. בדקו שהשעון בטלפון מדויק ונסו את הקוד הבא." };

  // מי שהגיע לכאן מקישור איפוס חוזר לקביעת הסיסמה. הערך היחיד שמתקבל הוא הקבוע הזה,
  // והיעד שמור בעצמו (requireLinkSession), כך ששדה מזויף לא פותח שום דבר.
  if (formData.get("next") === MFA_NEXT_SET_PASSWORD) redirect(SET_PASSWORD_PATH);

  redirect(homePathFor(user.role));
}
