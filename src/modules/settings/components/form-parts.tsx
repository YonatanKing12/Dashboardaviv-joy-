"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { cx } from "@/lib/cx";
import { useToast } from "@/ui";
import type { ActionResult } from "../types";

export type SaveAction = (input: unknown) => Promise<ActionResult>;

/**
 * שליחה של טופס לפעולת שרת: מצב המתנה, הודעת שגיאה מתחת לטופס, והודעת הצלחה
 * באותן מילים של הכפתור. אחרי הצלחה חוזרים לרשימה, אם נמסרה.
 */
export function useSave(action: SaveAction, options: { done: string; backHref?: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function save(input: unknown, after?: () => void) {
    setError(null);
    startTransition(async () => {
      let result: ActionResult;
      try {
        result = await action(input);
      } catch {
        result = { ok: false, message: "אין תשובה מהשרת. בדוק את החיבור ונסה שוב." };
      }
      if (!result.ok) {
        setError(result.message);
        return;
      }
      toast({ title: options.done, tone: "positive" });
      after?.();
      if (options.backHref) router.push(options.backHref);
      router.refresh();
    });
  }

  return { pending, error, save, clearError: () => setError(null) };
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
      {message}
    </p>
  );
}

/** תיבת סימון עם תווית והסבר. כל השורה היא אזור המגע. */
export function CheckRow({
  label,
  hint,
  checked,
  onChange,
  disabled = false,
}: {
  label: string;
  hint?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className={cx("flex min-h-touch items-start gap-3 py-1.5", disabled ? "cursor-not-allowed" : "cursor-pointer")}>
      <input
        type="checkbox"
        className="mt-0.5 size-5 shrink-0 accent-accent"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="flex min-w-0 flex-col">
        <span className={cx("font-medium", disabled ? "text-ink-faint" : "text-ink")}>{label}</span>
        {hint ? <span className="text-sm text-ink-muted">{hint}</span> : null}
      </span>
    </label>
  );
}

export type Option = { id: number; label: string; note?: string; disabled?: boolean };

export function parseId(value: string): number | null {
  return value === "" ? null : Number(value);
}
