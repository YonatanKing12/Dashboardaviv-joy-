"use client";

import { useActionState } from "react";
import { Button, Field, Input } from "@/ui";
import { signIn, type SignInState } from "./actions";

const INITIAL: SignInState = { error: null, email: "" };

export function LoginForm() {
  const [state, action, pending] = useActionState(signIn, INITIAL);

  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      {state.error ? (
        <p role="alert" className="rounded-md bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
          {state.error}
        </p>
      ) : null}

      <Field label="אימייל">
        <Input
          name="email"
          type="email"
          dir="ltr"
          autoComplete="username"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          defaultValue={state.email}
          required
        />
      </Field>

      <Field label="סיסמה">
        <Input name="password" type="password" dir="ltr" autoComplete="current-password" required />
      </Field>

      <Button type="submit" variant="primary" block loading={pending} className="mt-2">
        כניסה
      </Button>
    </form>
  );
}
