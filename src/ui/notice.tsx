import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { ButtonLink } from "./button";
import { AlertIcon } from "./icons";

export type NoticeTone = "warning" | "danger" | "neutral";

const TONES: Record<NoticeTone, string> = {
  warning: "bg-warning-soft text-warning",
  danger: "bg-danger-soft text-danger",
  neutral: "bg-sunken text-ink-muted",
};

type NoticeProps = {
  tone?: NoticeTone;
  /** שורה מודגשת עם אייקון. בלי כותרת זו הערה שקטה של משפט או שניים. */
  title?: string;
  children?: ReactNode;
  /** לאן הולכים כדי לטפל בזה. */
  action?: { href: string; label: string };
  /** alert להודעת שגיאה שמופיעה אחרי פעולה, כדי שקורא מסך יקריא אותה. */
  role?: "alert" | "status";
  className?: string;
};

/**
 * הודעה בתוך המסך: משהו שכדאי לדעת, אזהרה או שגיאה של פעולה. צבע רק כשיש מה לומר.
 * הודעה חולפת אחרי פעולה שהצליחה היא Toast; מסך ריק הוא EmptyState.
 */
export function Notice({ tone = "warning", title, children, action, role, className }: NoticeProps) {
  if (!title) {
    return (
      <div role={role} className={cx("rounded-md px-4 py-3 text-sm", TONES[tone], role === "alert" && "font-medium", className)}>
        {children}
      </div>
    );
  }
  return (
    <div
      role={role}
      className={cx("flex flex-col gap-3 rounded-md px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between", TONES[tone], className)}
    >
      <div className="flex min-w-0 gap-3">
        {tone === "neutral" ? null : <AlertIcon className="mt-0.5 size-5 shrink-0" />}
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="font-medium">{title}</p>
          {children ? <div className="text-sm text-ink">{children}</div> : null}
        </div>
      </div>
      {action ? (
        <ButtonLink href={action.href} size="sm" className="shrink-0 self-start bg-surface sm:self-auto">
          {action.label}
        </ButtonLink>
      ) : null}
    </div>
  );
}
