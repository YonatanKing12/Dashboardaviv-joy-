import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "כניסה" };

export default function LoginPage() {
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight text-ink">כניסה</h1>
      <p className="mt-2 mb-8 text-ink-muted">נכנסים עם החשבון האישי שקיבלתם מהמנהל.</p>
      <LoginForm />
      <p className="mt-8 text-sm text-ink-muted">שכחתם סיסמה? מנהל המערכת מאפס אותה.</p>
    </>
  );
}
