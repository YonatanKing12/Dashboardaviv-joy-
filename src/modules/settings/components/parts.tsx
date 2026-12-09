import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { ButtonLink, EmptyState } from "@/ui";
import { AlertIcon, ChevronDownIcon } from "@/ui/icons";

/** חץ "קדימה" בכיוון הקריאה (שמאלה בעברית). */
function ForwardIcon({ className }: { className?: string }) {
  return <ChevronDownIcon className={cx("size-5 shrink-0 rotate-90 text-ink-faint", className)} />;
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
