import type { SetPasswordState } from "../../../(auth)/set-password/actions";
import { SetPasswordForm } from "../../../(auth)/set-password/set-password-form";
import AuthLayout from "../../../(auth)/layout";

/** בתצוגה המקדימה שום דבר לא נשמר: הפעולה מחזירה שגיאה לדוגמה, לפי מה שהוקלד. */
async function fakeSetPassword(_previous: SetPasswordState, formData: FormData): Promise<SetPasswordState> {
  "use server";
  const password = String(formData.get("password") ?? "");
  if (password.length < 12) {
    return { error: null, field: { name: "password", message: "הסיסמה קצרה מדי. צריך לפחות 12 תווים." } };
  }
  if (password !== formData.get("confirm")) {
    return { error: null, field: { name: "confirm", message: "שתי ההקלדות לא זהות. הקלידו שוב." } };
  }
  return { error: "תצוגה מקדימה: כאן הסיסמה הייתה נשמרת, והייתם ממשיכים למערכת." };
}

/**
 * תצוגה מקדימה של מסך קביעת הסיסמה, בלי session ובלי Supabase. בהרצת פיתוח בלבד.
 * ‎/dev/preview/set-password
 */
export default function SetPasswordPreviewPage() {
  return (
    <AuthLayout>
      <h1 className="text-2xl font-bold tracking-tight text-ink">קביעת סיסמה</h1>
      <p className="mt-2 mb-8 text-ink-muted">
        בוחרים סיסמה לחשבון:
        <bdi dir="ltr" className="block break-all text-right font-medium text-ink">
          new.person@example.com
        </bdi>
        רק אתם יודעים אותה.
      </p>
      <SetPasswordForm action={fakeSetPassword} email="new.person@example.com" />
    </AuthLayout>
  );
}
