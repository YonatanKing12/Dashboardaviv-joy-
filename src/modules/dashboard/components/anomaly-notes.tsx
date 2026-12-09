import Link from "next/link";
import type { ReactNode } from "react";
import { formatNumber, formatPercent } from "@/lib/format";
import { AlertIcon } from "@/ui/icons";
import type { Anomaly, CompassView } from "../domain/compass";
import { dayOfMonth, monthName } from "../domain/dates";
import { compassHref, type CompassLinks } from "./links";
import { Num } from "./num";

function dayList(days: number[]): string {
  const labels = days.map((d) => formatNumber(d));
  if (labels.length <= 1) return labels.join("");
  if (labels.length > 4) return `${labels.slice(0, 4).join(", ")} ועוד ${formatNumber(labels.length - 4)}`;
  return `${labels.slice(0, -1).join(", ")} ו-${labels.at(-1)}`;
}

function text(anomaly: Anomaly, view: CompassView, links: CompassLinks): ReactNode {
  switch (anomaly.kind) {
    case "missing_days": {
      const days = anomaly.dates.map(dayOfMonth);
      return (
        <>
          {days.length === 1 ? "יום אחד החודש בלי נתוני מכירות" : `${formatNumber(days.length)} ימים החודש בלי נתוני מכירות`}{" "}
          (<Num>{dayList(days)}</Num> בחודש).
          {view.forecast.status === "in_progress" ? " הצפי סופר אותם כימים בלי מכירות, ולכן הוא כנראה נמוך מדי." : ""}
        </>
      );
    }
    case "branch_drop":
      return (
        <>
          <Link
            href={compassHref(links, { month: view.month, branch: anomaly.storeId })}
            className="font-medium underline underline-offset-4"
          >
            {anomaly.name}
          </Link>{" "}
          מכר <Num>{formatPercent(Math.abs(anomaly.change), { digits: 0 })}</Num> פחות מאשר באותם ימים ב
          {monthName(view.previousMonth)}.
        </>
      );
    case "no_recent_sales":
      return (
        <>
          אין מכירות רשומות מאז ה-<Num>{formatNumber(dayOfMonth(anomaly.since))}</Num> בחודש (
          <Num>{formatNumber(anomaly.days)}</Num> ימים). אם הסניף היה פתוח, כדאי לבדוק שהנתונים נטענו.
        </>
      );
  }
}

/** מה חריג. מוצג רק כשיש מה לומר; בלי חריגים הרכיב לא מציג כלום. */
export function AnomalyNotes({ view, links }: { view: CompassView; links: CompassLinks }) {
  if (view.anomalies.length === 0) return null;
  return (
    <section aria-label="מה חריג" className="rounded-md bg-warning-soft px-4 py-3 text-sm text-ink">
      <ul className="flex flex-col gap-2">
        {view.anomalies.map((anomaly) => (
          <li key={anomaly.kind} className="flex gap-2.5">
            <AlertIcon className="mt-0.5 size-4 shrink-0 text-warning" />
            <p>{text(anomaly, view, links)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
