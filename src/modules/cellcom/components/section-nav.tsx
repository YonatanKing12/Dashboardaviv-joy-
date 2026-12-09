import Link from "next/link";
import { cx } from "@/lib/cx";

export type CellcomView = "sales" | "stock" | "owed" | "settings";

const LABELS: Record<CellcomView, string> = {
  sales: "מכירות",
  stock: "מלאי",
  owed: "חייבים לנו",
  settings: "דגמים ועמלה",
};

/** הניווט בין מסכי סלקום. קישורים רגילים, כדי שכל מסך יהיה כתובת בפני עצמה. */
export function SectionNav({ current, hrefs }: { current: CellcomView; hrefs: Partial<Record<CellcomView, string>> }) {
  const views = (Object.keys(LABELS) as CellcomView[]).filter((view) => hrefs[view]);
  if (views.length < 2) return null;
  return (
    <nav aria-label="מסכי סלקום" className="-mx-4 flex gap-1 overflow-x-auto border-b border-line px-4 [scrollbar-width:none] md:mx-0 md:px-0">
      {views.map((view) => (
        <Link
          key={view}
          href={hrefs[view] ?? "#"}
          aria-current={view === current ? "page" : undefined}
          className={cx(
            "-mb-px inline-flex min-h-touch shrink-0 items-center whitespace-nowrap border-b-2 px-3 text-sm",
            view === current ? "border-ink font-bold text-ink" : "border-transparent font-medium text-ink-muted hover:text-ink",
          )}
        >
          {LABELS[view]}
        </Link>
      ))}
    </nav>
  );
}
