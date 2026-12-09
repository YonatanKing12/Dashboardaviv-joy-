import type { Metadata } from "next";
import { getAuthState } from "@/lib/auth/current-user";
import { homePathFor } from "@/lib/auth/permissions";
import { Button, ButtonLink } from "@/ui";
import { signOut } from "../login/actions";

export const metadata: Metadata = { title: "אין הרשאה" };

/**
 * "אין לך הרשאה". מגיעים לכאן משני מצבים:
 * משתמש מורשה שניסה לפתוח מסך שאינו בתפקיד שלו, או חשבון שעוד לא שויך לו תפקיד.
 * העמוד לא קורא ל-requireUser, כי המצב השני הוא בדיוק מי שנכשל בו.
 */
export default async function ForbiddenPage() {
  const state = await getAuthState();
  const known = state.status === "authenticated";

  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight text-ink">אין לך הרשאה למסך הזה</h1>
      <p className="mt-2 text-ink-muted">
        {known
          ? "המסך שניסית לפתוח לא כלול בתפקיד שלך. אם זו טעות, בעל המערכת יכול לעדכן את ההרשאה."
          : "החשבון שלך מחובר, אבל עוד לא הוגדר לו תפקיד במערכת. בעל המערכת צריך להוסיף אותך ברשימת המשתמשים."}
      </p>
      <div className="mt-8 flex flex-col gap-3">
        {known ? (
          <ButtonLink href={homePathFor(state.user.role)} variant="primary" block>
            חזרה למסך הבית
          </ButtonLink>
        ) : null}
        <form action={signOut}>
          <Button type="submit" variant="secondary" block>
            התנתקות
          </Button>
        </form>
      </div>
    </>
  );
}
