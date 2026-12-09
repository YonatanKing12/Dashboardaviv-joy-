import { cx } from "@/lib/cx";

/** סימן המותג: מחט מצפן. הירוק היחיד במעטפת מלבד הפעולה הראשית. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cx("size-8", className)}>
      <circle cx="16" cy="16" r="14.25" fill="none" stroke="var(--color-line-strong)" strokeWidth="1.5" />
      <path d="M21.5 10.5 18 18l-7.5 3.5L14 14z" fill="var(--color-accent)" />
      <circle cx="16" cy="16" r="1.4" fill="var(--color-bg)" />
    </svg>
  );
}

export function Brand({ className }: { className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-2.5", className)}>
      <BrandMark />
      <span className="text-lg font-bold tracking-tight text-ink" lang="en" dir="ltr">
        Compass
      </span>
    </span>
  );
}
