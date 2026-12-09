"use client";

import { useState, useTransition, type ReactNode } from "react";
import { cx } from "@/lib/cx";
import { useToast } from "@/ui";
import { CheckIcon } from "@/ui/icons";
import type { SetLineDoneAction } from "../types";

/**
 * שורת העברה שאפשר לסמן כבוצעה. כל השורה היא אזור הלחיצה, כי מסמנים אותה
 * ביד אחת, עם הטלפון, תוך כדי איסוף. הסימון מוצג מיד ונשמר במסד; אם השמירה
 * נכשלה הוא חוזר אחורה עם הודעה.
 */
export function DoneToggle({
  lineId,
  done,
  label,
  action,
  children,
}: {
  lineId: number;
  done: boolean;
  /** מה מסמנים, לקורא מסך: שם הפריט והכמות. */
  label: string;
  action: SetLineDoneAction;
  children: ReactNode;
}) {
  const [checked, setChecked] = useState(done);
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();

  function toggle() {
    const next = !checked;
    setChecked(next);
    startTransition(async () => {
      const result = await action({ lineId, done: next });
      if (!result.ok) {
        setChecked(!next);
        toast({ title: "הסימון לא נשמר", description: result.message, tone: "danger" });
      }
    });
  }

  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={`${label}, בוצע`}
      aria-busy={pending || undefined}
      onClick={toggle}
      data-done={checked ? "" : undefined}
      className="group grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 py-3 text-start"
    >
      <span
        aria-hidden="true"
        className={cx(
          "grid size-7 place-items-center rounded-sm border-2 transition-colors duration-(--duration-fast)",
          checked ? "border-accent bg-accent text-on-accent" : "border-line-strong bg-surface text-transparent",
        )}
      >
        <CheckIcon className="size-5" />
      </span>
      {children}
    </button>
  );
}
