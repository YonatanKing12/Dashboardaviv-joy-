import Link from "next/link";
import { cx } from "@/lib/cx";

export type WarehouseTab = "today" | "reports" | "minmax";

const TABS: Array<{ id: WarehouseTab; label: string; path: string }> = [
  { id: "today", label: "להיום", path: "" },
  { id: "reports", label: "דוחות", path: "/reports" },
  { id: "minmax", label: "מינימום ומקסימום", path: "/minmax" },
];

/** הניווט בין שלושת מסכי המודול. קישורים רגילים, כדי שכל מסך יהיה כתובת משלו. */
export function WarehouseNav({ basePath, active }: { basePath: string; active: WarehouseTab }) {
  return (
    <nav aria-label="מסכי המחסנים" className="-mb-2 flex gap-1 overflow-x-auto border-b border-line [scrollbar-width:none]">
      {TABS.map((tab) => (
        <Link
          key={tab.id}
          href={`${basePath}${tab.path}`}
          aria-current={tab.id === active ? "page" : undefined}
          className={cx(
            "-mb-px inline-flex min-h-touch shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-sm",
            tab.id === active
              ? "border-ink font-bold text-ink"
              : "border-transparent font-medium text-ink-muted hover:text-ink",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
