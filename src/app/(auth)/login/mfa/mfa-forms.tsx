"use client";

import { useActionState, useState, useTransition } from "react";
import { Button, Field, Input } from "@/ui";
import { startEnrollment, verifyCode, type EnrollState, type VerifyState } from "./actions";

const VERIFY_INITIAL: VerifyState = { error: null };

type CodeFormProps = {
  factorId: string;
  submitLabel: string;
  /** לאן ממשיכים אחרי הקוד, כשלא למסך הבית. הפעולה מקבלת רק ערך קבוע אחד. */
  next?: string | null;
};

function CodeForm({ factorId, submitLabel, next }: CodeFormProps) {
  const [state, action, pending] = useActionState(verifyCode, VERIFY_INITIAL);

  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      <input type="hidden" name="factorId" value={factorId} />
      {next ? <input type="hidden" name="next" value={next} /> : null}
      <Field label="קוד מאפליקציית האימות" hint="שש ספרות. הקוד מתחלף כל חצי דקה." error={state.error}>
        <Input
          name="code"
          numeric
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="\d{6}"
          maxLength={6}
          autoFocus
          required
          className="text-center text-xl tracking-[0.3em]"
        />
      </Field>
      <Button type="submit" variant="primary" block loading={pending}>
        {submitLabel}
      </Button>
    </form>
  );
}

/** כניסה רגילה: למשתמש כבר יש אפליקציית אימות רשומה. */
export function ChallengeForm({ factorId, next = null }: { factorId: string; next?: string | null }) {
  return <CodeForm factorId={factorId} submitLabel={next ? "אימות והמשך" : "אימות וכניסה"} next={next} />;
}

/** פעם ראשונה: סריקת קוד QR ואז אימות. */
export function EnrollForm() {
  const [state, setState] = useState<EnrollState>({ step: "idle", error: null });
  const [pending, startTransition] = useTransition();

  if (state.step === "idle") {
    return (
      <div className="flex flex-col gap-5">
        {state.error ? (
          <p role="alert" className="rounded-md bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
            {state.error}
          </p>
        ) : null}
        <ol className="flex list-decimal flex-col gap-2 ps-5 text-ink-muted">
          <li>התקינו בטלפון אפליקציית אימות, למשל Google Authenticator.</li>
          <li>לחצו כאן למטה וסרקו את הקוד שיופיע.</li>
          <li>הקלידו את שש הספרות שהאפליקציה מציגה.</li>
        </ol>
        <Button
          variant="primary"
          block
          loading={pending}
          onClick={() => startTransition(async () => setState(await startEnrollment()))}
        >
          הצגת קוד לסריקה
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col items-center gap-3">
        {/* Supabase מחזיר את הקוד כ-SVG בתוך data URI; אין כאן מה למטב עם next/image. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={state.qrCode} alt="קוד QR לסריקה באפליקציית האימות" className="size-48 rounded-md bg-white p-2" />
        <p className="text-center text-sm text-ink-muted">
          לא מצליחים לסרוק? הקלידו באפליקציה את המפתח:
          <br />
          <code className="num break-all text-ink" dir="ltr">
            {state.secret}
          </code>
        </p>
      </div>
      <CodeForm factorId={state.factorId} submitLabel="אימות וסיום ההגדרה" />
    </div>
  );
}
