import Link from "next/link";
import { cx } from "@/lib/cx";

export type PayrollNavItem = { href: string; label: string };

/** הניווט הפנימי של מודול השכר. קישורים רגילים, כך שכל מסך נטען בשרת. */
export function PayrollNav({ items, current }: { items: PayrollNavItem[]; current: string }) {
  return (
    <nav aria-label="מסכי השכר" className="-mx-4 flex gap-1 overflow-x-auto border-b border-line px-4 [scrollbar-width:none] md:mx-0 md:px-0">
      {items.map((item) => {
        const selected = item.href === current;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={selected ? "page" : undefined}
            className={cx(
              "-mb-px inline-flex min-h-touch shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-sm",
              selected ? "border-ink font-bold text-ink" : "border-transparent font-medium text-ink-muted hover:text-ink",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

export const OWNER_NAV: PayrollNavItem[] = [
  { href: "/payroll", label: "שכר" },
  { href: "/payroll/targets", label: "יעדים יומיים" },
  { href: "/payroll/rules", label: "כללי בונוס" },
  { href: "/payroll/upload", label: "העלאת נתונים" },
];

export const MANAGER_NAV: PayrollNavItem[] = [
  { href: "/payroll", label: "הסניף שלי" },
  { href: "/payroll/targets", label: "יעדים יומיים" },
];
