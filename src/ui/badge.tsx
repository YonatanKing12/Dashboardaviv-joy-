import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

export type BadgeTone = "neutral" | "positive" | "warning" | "danger";

const TONES: Record<BadgeTone, string> = {
  neutral: "bg-sunken text-ink-muted",
  positive: "bg-accent-soft text-accent-ink",
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
};

/** תג מצב קצר. צבע רק כשיש מה לומר; ברירת המחדל ניטרלית. */
export function Badge({ tone = "neutral", children, className }: { tone?: BadgeTone; children: ReactNode; className?: string }) {
  return (
    <span
      className={cx(
        // תג בתוך תא מספרי לא יורש את הגופן והריווח הצפוף של המספרים.
        "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 font-sans text-xs font-medium [word-spacing:normal]",
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
