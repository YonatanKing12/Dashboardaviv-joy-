import type { Metadata } from "next";
import { LOGIN_NOTICE_LINK } from "@/lib/auth/link";
import { Notice } from "@/ui";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "כניסה" };

/** ‎?notice=link: קישור הזמנה או איפוס שנדחה. אותה הודעה לכל סיבה, והטקסט קבוע. */
const LINK_REJECTED = "הקישור אינו תקף או שפג תוקפו. בקשו קישור חדש ממנהל המערכת.";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ notice?: string | string[] }> }) {
  const { notice } = await searchParams;

  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight text-ink">כניסה</h1>
      <p className="mt-2 mb-8 text-ink-muted">נכנסים עם החשבון האישי שקיבלתם מהמנהל.</p>
      {notice === LOGIN_NOTICE_LINK ? (
        <Notice role="alert" className="mb-5">
          {LINK_REJECTED}
        </Notice>
      ) : null}
      <LoginForm />
      <p className="mt-8 text-sm text-ink-muted">
        שכחתם סיסמה? בקשו ממנהל המערכת קישור לאיפוס. הקישור מגיע לאימייל שלכם, ואת הסיסמה החדשה קובעים לבד.
      </p>
    </>
  );
}
