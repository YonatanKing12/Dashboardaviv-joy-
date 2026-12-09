import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { ButtonLink, EmptyState } from "@/ui";
import { AlertIcon, ChevronDownIcon } from "@/ui/icons";

/** חץ "קדימה" בכיוון הקריאה (שמאלה בעברית). */
function ForwardIcon({ className }: { className?: string }) {
  return <ChevronDownIcon className={cx("size-5 shrink-0 rotate-90 text-ink-faint", className)} />;
}

/** קישור חזרה לעמוד שמעל. בטלפון זה הניווט היחיד בין עמודי המשנה. */
export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="-my-2 inline-flex min-h-touch items-center gap-1 self-start text-sm font-medium text-ink-muted hover:text-ink"
    >
      <ChevronDownIcon className="size-4 -rotate-90" />
      {children}
    </Link>
  );
}

/** רשימת שורות שכל אחת מהן נפתחת לעמוד. קו דק בין שורות, בלי כרטיסים. */
export function RowList({ children, label, className }: { children: ReactNode; label: string; className?: string }) {
  return (
    <ul aria-label={label} className={cx("flex flex-col divide-y divide-line border-y border-line", className)}>
      {children}
    </ul>
  );
}

export function RowLink({
  href,
  title,
  detail,
  aside,
  muted = false,
}: {
  href: string;
  title: string;
  detail?: ReactNode;
  /** תג או הערה קצרה בקצה השורה. */
  aside?: ReactNode;
  /** שורה של רשומה לא פעילה. */
  muted?: boolean;
}) {
  return (
    <li>
      <Link
        href={href}
        className="group flex min-h-touch items-center gap-3 py-3.5 transition-colors duration-(--duration-fast) hover:bg-sunken/60"
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={cx("font-medium break-words", muted ? "text-ink-muted" : "text-ink")}>{title}</span>
          {detail ? <span className="text-sm break-words text-ink-muted">{detail}</span> : null}
        </span>
        {aside ? <span className="flex shrink-0 items-center gap-2">{aside}</span> : null}
        <ForwardIcon />
      </Link>
    </li>
  );
}

/** הודעה שדורשת תשומת לב. צבע רק כשיש מה לומר. */
export function Notice({
  tone = "warning",
  title,
  children,
  action,
}: {
  tone?: "warning" | "danger" | "neutral";
  title: string;
  children?: ReactNode;
  action?: { href: string; label: string };
}) {
  const tones = {
    warning: "bg-warning-soft text-warning",
    danger: "bg-danger-soft text-danger",
    neutral: "bg-sunken text-ink-muted",
  } as const;
  return (
    <div className={cx("flex flex-col gap-3 rounded-md px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between", tones[tone])}>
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

/** מעבר בין עמודים של רשימה ארוכה. מוצג רק כשיש לאן לעבור. */
export function Pager({ page, hasNext, hrefFor }: { page: number; hasNext: boolean; hrefFor: (page: number) => string }) {
  if (page === 1 && !hasNext) return null;
  return (
    <nav aria-label="עמודים" className="flex items-center justify-between gap-4">
      {page > 1 ? (
        <ButtonLink href={hrefFor(page - 1)} size="sm">
          הקודם
        </ButtonLink>
      ) : (
        <span />
      )}
      <span className="text-sm text-ink-muted">
        עמוד <span className="num">{page}</span>
      </span>
      {hasNext ? (
        <ButtonLink href={hrefFor(page + 1)} size="sm">
          הבא
        </ButtonLink>
      ) : (
        <span />
      )}
    </nav>
  );
}

/** קריאה מהמסד שנכשלה: מה קרה ומה עושים. */
export function LoadError({ message, retryHref }: { message: string; retryHref: string }) {
  return (
    <EmptyState
      icon={<AlertIcon />}
      title="הנתונים לא נטענו"
      action={
        <ButtonLink href={retryHref} variant="secondary">
          לנסות שוב
        </ButtonLink>
      }
    >
      <p>{message}</p>
    </EmptyState>
  );
}

/** פסקת פתיחה קצרה לעמוד משנה: מה עושים כאן. */
export function Lede({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex max-w-prose flex-col gap-1.5">
      <h2 className="text-2xl font-bold text-ink">{title}</h2>
      {children ? <p className="text-ink-muted">{children}</p> : null}
    </div>
  );
}
