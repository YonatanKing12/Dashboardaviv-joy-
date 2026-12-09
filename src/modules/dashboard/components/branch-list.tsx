import Link from "next/link";
import { formatShekel } from "@/lib/format";
import { ChevronDownIcon } from "@/ui/icons";
import type { BranchRow, CompassView } from "../domain/compass";
import { compassHref, type CompassLinks } from "./links";
import { Num } from "./num";

function Row({ branch, max, view, links }: { branch: BranchRow; max: number; view: CompassView; links: CompassLinks }) {
  const share = branch.revenue !== null && max > 0 ? Math.max(branch.revenue, 0) / max : 0;
  return (
    <li>
      <Link
        href={compassHref(links, { month: view.month, branch: branch.storeId })}
        className="group grid min-h-touch grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3 py-3.5 hover:bg-sunken md:-mx-3 md:rounded-md md:px-3"
      >
        <span className="flex min-w-0 flex-col gap-2">
          <span className="font-medium text-ink [overflow-wrap:anywhere]">{branch.name}</span>
          <span className="block h-1 rounded-full bg-sunken group-hover:bg-line" aria-hidden="true">
            <span className="block h-full rounded-full bg-line-strong" style={{ width: `${share * 100}%` }} />
          </span>
        </span>
        {branch.revenue === null ? (
          <span className="text-sm text-ink-muted">אין מכירות החודש</span>
        ) : (
          <span className="flex flex-col items-end">
            <Num className="font-medium text-ink">{formatShekel(branch.revenue)}</Num>
            {branch.forecast.status === "in_progress" ? (
              <span className="text-xs text-ink-muted">
                צפי <Num>{formatShekel(branch.forecast.forecast)}</Num>
              </span>
            ) : null}
          </span>
        )}
        <ChevronDownIcon className="size-4 rotate-90 text-ink-faint" />
      </Link>
    </li>
  );
}

/** הסניפים, מהגבוה לנמוך. שורה לסניף; לחיצה פותחת את הפירוט שלו. */
export function BranchList({ view, links }: { view: CompassView; links: CompassLinks }) {
  const max = Math.max(0, ...view.branches.map((b) => b.revenue ?? 0));
  return (
    <div className="flex flex-col">
      <ul className="divide-y divide-line">
        {view.branches.map((branch) => (
          <Row key={branch.storeId} branch={branch} max={max} view={view} links={links} />
        ))}
      </ul>
      {view.otherStoresRevenue !== null ? (
        <p className="border-t border-line pt-3.5 text-sm text-ink-muted">
          ועוד <Num>{formatShekel(view.otherStoresRevenue)}</Num> ממכירות שלא בסניפים (אונליין ומחסנים אחרים). הן כלולות
          בסכום שלמעלה.
        </p>
      ) : null}
    </div>
  );
}
