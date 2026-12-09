import Link from "next/link";
import { cx } from "@/lib/cx";

export type ProcurementTab = "order" | "orders" | "stuck" | "settings";

const TABS: Array<{ id: ProcurementTab; label: string; path: string }> = [
  { id: "order", label: "להזמין", path: "" },
  { id: "orders", label: "הזמנות שמורות", path: "/orders" },
  { id: "stuck", label: "עודפים", path: "/stuck" },
  { id: "settings", label: "הגדרות", path: "/settings" },
];

/** הניווט בתוך הרכש. קישורים ולא לשוניות: לכל מסך כתובת משלו. */
export function ProcurementNav({
  active,
  basePath = "/procurement",
  hrefFor,
}: {
  active: ProcurementTab;
  basePath?: string;
  /** לתצוגה המקדימה בלבד: כתובת אחרת לכל לשונית. */
  hrefFor?: (tab: ProcurementTab) => string;
}) {
  return (
    <nav aria-label="מסכי הרכש" className="-mx-4 flex gap-1 overflow-x-auto border-b border-line px-4 [scrollbar-width:none] md:mx-0 md:px-0 print:hidden">
      {TABS.map((tab) => (
        <Link
          key={tab.id}
          href={hrefFor ? hrefFor(tab.id) : `${basePath}${tab.path}`}
          aria-current={tab.id === active ? "page" : undefined}
          className={cx(
            "-mb-px inline-flex min-h-touch shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-sm",
            tab.id === active ? "border-ink font-bold text-ink" : "border-transparent font-medium text-ink-muted hover:text-ink",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
