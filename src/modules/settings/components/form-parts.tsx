"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { useAction } from "@/lib/use-action";
import { Notice } from "@/ui";
import type { ActionResult } from "../types";

export type SaveAction = (input: unknown) => Promise<ActionResult>;

/**
 * שליחה של טופס הגדרות לפעולת שרת, מעל ה-hook המשותף (lib/use-action): הפעולה
 * נקבעת פעם אחת לטופס, ואחרי הצלחה חוזרים לרשימה, אם נמסרה.
 */
export function useSave(action: SaveAction, options: { done: string; backHref?: string }) {
  const router = useRouter();
  const { run, pending, error, clearError } = useAction(options.done);

  function save(input: unknown, after?: () => void) {
    run(() => action(input), {
      onDone: () => {
        after?.();
        if (options.backHref) router.push(options.backHref);
      },
    });
  }

  return { pending, error, save, clearError };
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <Notice tone="danger" role="alert">
      {message}
    </Notice>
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
