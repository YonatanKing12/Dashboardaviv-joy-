import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

/**
 * עמודת התוכן של מסך: רוחב קריא במחשב, ריווח אחיד בטלפון.
 * כל עמוד עוטף את התוכן שלו ב-Page, כך שהשוליים זהים בכל המערכת.
 */
export function Page({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx("mx-auto flex w-full max-w-content flex-col gap-8 px-4 pt-6 pb-12 md:px-10 md:pt-8", className)}>
      {children}
    </div>
  );
}

/** מקטע בתוך מסך: כותרת קטנה ותוכן. ההפרדה בין מקטעים היא ריווח, לא מסגרת. */
export function Section({
  title,
  aside,
  children,
  className,
}: {
  title: string;
  /** פעולה או קישור בקצה שורת הכותרת. */
  aside?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cx("flex flex-col gap-4", className)}>
      <div className="flex min-h-9 items-center justify-between gap-4">
        <h2 className="text-lg font-bold text-ink">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}
