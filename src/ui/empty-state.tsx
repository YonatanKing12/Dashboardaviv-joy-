import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

type EmptyStateProps = {
  /** מה חסר, במשפט אחד. */
  title: string;
  /** למה זה ריק ומה עושים. "אין נתונים" בלי הסבר אינו מצב ריק תקין. */
  children: ReactNode;
  icon?: ReactNode;
  /** הפעולה שמוציאה מהמצב הריק, אם יש. */
  action?: ReactNode;
  className?: string;
};

export function EmptyState({ title, children, icon, action, className }: EmptyStateProps) {
  return (
    <section className={cx("flex max-w-prose flex-col items-start gap-3 py-10", className)}>
      {icon ? (
        <span className="mb-1 grid size-12 place-items-center rounded-full bg-sunken text-ink-muted [&>svg]:size-6">
          {icon}
        </span>
      ) : null}
      <h2 className="text-lg font-bold text-ink">{title}</h2>
      <div className="flex flex-col gap-2 text-ink-muted">{children}</div>
      {action ? <div className="mt-3">{action}</div> : null}
    </section>
  );
}
