import Link from "next/link";
import { cx } from "@/lib/cx";
import { ChevronDownIcon } from "@/ui/icons";
import { monthLabel, type MonthKey } from "../domain/dates";
import { compassHref, type CompassLinks } from "./links";

type MonthPickerProps = {
  month: MonthKey;
  previous: MonthKey | null;
  next: MonthKey | null;
  branch: number | null;
  links: CompassLinks;
};

const STEP = "grid size-11 place-items-center rounded-full text-ink-muted";

function Step({ href, label, direction }: { href: string | null; label: string; direction: "older" | "newer" }) {
  // ציר הזמן מימין לשמאל: החודש הישן מימין, ולכן החץ אליו פונה ימינה.
  const icon = <ChevronDownIcon className={cx("size-5", direction === "older" ? "-rotate-90" : "rotate-90")} />;
  if (!href) {
    return (
      <span className={cx(STEP, "opacity-30")} aria-hidden="true">
        {icon}
      </span>
    );
  }
  return (
    <Link href={href} aria-label={label} className={cx(STEP, "hover:bg-sunken hover:text-ink")} scroll={false}>
      {icon}
    </Link>
  );
}

/** מעבר בין חודשים. קישורים רגילים, בלי JavaScript; אין קישור לחודש שאין לו נתונים. */
export function MonthPicker({ month, previous, next, branch, links }: MonthPickerProps) {
  return (
    <nav aria-label="בחירת חודש" className="flex items-center">
      <Step
        direction="older"
        label={previous ? `החודש הקודם, ${monthLabel(previous)}` : ""}
        href={previous ? compassHref(links, { month: previous, branch }) : null}
      />
      <span className="min-w-28 text-center font-medium text-ink" aria-current="date">
        {monthLabel(month)}
      </span>
      <Step
        direction="newer"
        label={next ? `החודש הבא, ${monthLabel(next)}` : ""}
        href={next ? compassHref(links, { month: next, branch }) : null}
      />
    </nav>
  );
}
