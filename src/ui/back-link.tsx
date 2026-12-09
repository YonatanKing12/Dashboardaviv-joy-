import Link from "next/link";
import type { ReactNode } from "react";
import { cx } from "@/lib/cx";
import { ChevronDownIcon } from "./icons";

/**
 * קישור חזרה לעמוד שמעל, בראש עמוד משנה. בטלפון זה הניווט היחיד בין עמודי המשנה.
 * החץ פונה לתחילת השורה (ימינה בעברית). מוסתר בהדפסה.
 */
export function BackLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <Link
      href={href}
      className={cx(
        "-my-2 inline-flex min-h-touch items-center gap-1 self-start text-sm font-medium text-ink-muted hover:text-ink print:hidden",
        className,
      )}
    >
      <ChevronDownIcon className="size-4 -rotate-90" />
      {children}
    </Link>
  );
}
