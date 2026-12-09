import { LinkTabs } from "@/ui";

export type PayrollNavItem = { href: string; label: string };

/** הניווט הפנימי של מודול השכר. קישורים רגילים, כך שכל מסך נטען בשרת. */
export function PayrollNav({ items, current }: { items: PayrollNavItem[]; current: string }) {
  return <LinkTabs label="מסכי השכר" items={items} current={current} />;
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
