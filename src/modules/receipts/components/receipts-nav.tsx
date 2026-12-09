import Link from "next/link";
import { cx } from "@/lib/cx";

export type ReceiptsView = "today" | "all" | "settings";

const VIEWS: Array<{ id: ReceiptsView; label: string; path: string }> = [
  { id: "today", label: "להחלטה", path: "" },
  { id: "all", label: "כל הקליטות", path: "/all" },
  { id: "settings", label: "הגדרות", path: "/settings" },
];

/** הניווט הפנימי של המודול. `base` מאפשר לתצוגה המקדימה להשתמש באותו רכיב. */
export function ReceiptsNav({ current, base = "/receipts" }: { current: ReceiptsView; base?: string }) {
  return (
    <nav aria-label="מסכי הקליטות" className="-mt-2 flex gap-1 border-b border-line">
      {VIEWS.map((view) => {
        const active = view.id === current;
        return (
          <Link
            key={view.id}
            href={`${base}${view.path}`}
            aria-current={active ? "page" : undefined}
            className={cx(
              "-mb-px inline-flex min-h-touch items-center whitespace-nowrap border-b-2 px-3 text-sm first:ps-0",
              active ? "border-ink font-bold text-ink" : "border-transparent font-medium text-ink-muted hover:text-ink",
            )}
          >
            {view.label}
          </Link>
        );
      })}
    </nav>
  );
}
