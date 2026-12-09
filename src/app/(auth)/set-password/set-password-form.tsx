"use client";

import { useActionState, useId, useState } from "react";
import { PASSWORD_RULES } from "@/lib/auth/password-policy";
import { Button, Field, Input } from "@/ui";
import type { SetPasswordState } from "./actions";

const INITIAL: SetPasswordState = { error: null };

type Props = {
  /** הפעולה מגיעה מהעמוד, כדי שהתצוגה המקדימה תוכל להעביר פעולת דמה. */
  action: (previous: SetPasswordState, formData: FormData) => Promise<SetPasswordState>;
  email: string | null;
};

export function SetPasswordForm({ action, email }: Props) {
  const [state, formAction, pending] = useActionState(action, INITIAL);
  const [visible, setVisible] = useState(false);
  const rulesId = useId();

  const errorFor = (name: "password" | "confirm") => (state.field?.name === name ? state.field.message : null);
  const type = visible ? "text" : "password";
  // בלי maxLength על השדות: דפדפן חותך בשקט סיסמה ארוכה שהודבקה, ואז מה שנשמר במנהל
  // הסיסמאות אינו מה שנשמר כאן. האורך נבדק בשרת, עם הודעה.

  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      {state.error ? (
        <p role="alert" className="rounded-md bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
          {state.error}
        </p>
      ) : null}

      {/* שדה מוסתר עם האימייל: כך מנהל הסיסמאות שומר את הסיסמה החדשה לחשבון הנכון. */}
      {email ? (
        <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      ) : null}

      <div id={rulesId} className="rounded-md bg-sunken px-4 py-3 text-sm text-ink-muted">
        <p className="font-medium text-ink">מה נדרש מהסיסמה</p>
        <ul className="mt-1.5 flex list-disc flex-col gap-1 ps-5">
          {PASSWORD_RULES.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
      </div>

      <Field label="סיסמה חדשה" error={errorFor("password")}>
        <Input
          name="password"
          type={type}
          dir="ltr"
          autoComplete="new-password"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-describedby={rulesId}
          autoFocus
          required
        />
      </Field>

      <Field label="הסיסמה שוב" hint="מקלידים פעם שנייה, כדי לוודא שאין טעות הקלדה." error={errorFor("confirm")}>
        <Input
          name="confirm"
          type={type}
          dir="ltr"
          autoComplete="new-password"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          required
        />
      </Field>

      <Button
        variant="ghost"
        size="sm"
        className="self-start"
        aria-pressed={visible}
        onClick={() => setVisible((shown) => !shown)}
      >
        {visible ? "הסתרת הסיסמה" : "הצגת הסיסמה"}
      </Button>

      <Button type="submit" variant="primary" block loading={pending} className="mt-2">
        שמירת הסיסמה וכניסה
      </Button>
    </form>
  );
}
