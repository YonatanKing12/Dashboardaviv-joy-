import Link from "next/link";
import { formatDate, formatShekel } from "@/lib/format";
import { Badge, EmptyState, buttonClasses } from "@/ui";
import { ChevronDownIcon, ReceiptsIcon } from "@/ui/icons";
import { receiptStatusText, type ReceiptGroup } from "../domain/receipt-groups";
import { STATUS_LABELS, STATUS_TONES } from "../domain/receipt-status";
import { DeadlineEditor, type DeadlineAction } from "./deadline-editor";
import { formatQty } from "./qty";

type Props = {
  groups: ReceiptGroup[];
  offset: number;
  nextOffset: number | null;
  /** הנתיב של הרשימה, לקישורי הדפדוף. */
  path: string;
  deadlineAction: DeadlineAction;
};

/** כל התעודות שיש בהן שורה מעל סף העלות, מהחדשה לישנה. */
export function ReceiptsList({ groups, offset, nextOffset, path, deadlineAction }: Props) {
  if (groups.length === 0) {
    return (
      <EmptyState icon={<ReceiptsIcon />} title={offset > 0 ? "אין תעודות ישנות יותר" : "אין עדיין קליטות להציג"}>
        {offset > 0 ? (
          <p>הגעתם לסוף הרשימה.</p>
        ) : (
          <>
            <p>מוצגות כאן רק תעודות כניסה שיש בהן פריט שעלות היחידה שלו מעל הסף שבהגדרות.</p>
            <p>אם אמורות להיות כאלה, ייתכן שתעודות הכניסה מקומקס עוד לא נטענו.</p>
          </>
        )}
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <ul className="flex flex-col">
        {groups.map((group) => {
          const label = `${group.supplierName}${group.docNumber ? `, תעודה ${group.docNumber}` : ""}`;
          return (
            <li key={group.receiptId} className="flex flex-col gap-2 border-b border-line py-5 first:pt-0 last:border-b-0">
              <div className="flex flex-col items-start gap-2 md:flex-row md:justify-between md:gap-3">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <h3 className="font-medium text-ink [overflow-wrap:anywhere]">{group.supplierName}</h3>
                  <p className="text-sm text-ink-muted [overflow-wrap:anywhere]">
                    {group.docNumber ? (
                      <>
                        תעודה <span className="num">{group.docNumber}</span>,{" "}
                      </>
                    ) : null}
                    נכנסה ב-<span className="num">{formatDate(group.receivedOn)}</span> ל{group.storeName}
                  </p>
                </div>
                <Badge tone={STATUS_TONES[group.status]} className="shrink-0 md:mt-0.5">
                  {receiptStatusText(group)}
                </Badge>
              </div>

              <div className="flex items-center justify-between gap-x-4">
                <p className="text-sm text-ink-muted">
                  {group.returnDeadline ? (
                    <>
                      אחרון להחזרה: <span className="num text-ink">{formatDate(group.returnDeadline)}</span>
                      {group.deadlineOverridden ? " (שונה ידנית)" : ""}
                    </>
                  ) : (
                    "אין תאריך אחרון להחזרה: חסרה הגדרה"
                  )}
                </p>
                <DeadlineEditor
                  receiptId={group.receiptId}
                  receiptLabel={label}
                  receivedOn={group.receivedOn}
                  currentDeadline={group.returnDeadline}
                  deadlineAction={deadlineAction}
                />
              </div>

              <details className="group">
                <summary className="flex min-h-touch cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-ink [&::-webkit-details-marker]:hidden">
                  <ChevronDownIcon className="size-4 text-ink-muted transition-transform duration-(--duration-fast) group-open:rotate-180" />
                  {group.lines.length === 1 ? "שורה אחת מעל הסף" : <span><span className="num">{group.lines.length}</span> שורות מעל הסף</span>}
                  {group.openValue > 0 ? (
                    <span className="ms-auto font-normal text-ink-muted">
                      <span className="num text-ink">
                        <bdi>{formatShekel(group.openValue)}</bdi>
                      </span>{" "}
                      פתוחים
                    </span>
                  ) : null}
                </summary>
                <ul className="flex flex-col gap-3 pb-1 ps-5.5 pt-1">
                  {group.lines.map((line) => (
                    <li key={line.lineId} className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-col">
                        <span className="text-sm text-ink [overflow-wrap:anywhere]">{line.productName}</span>
                        <span className="text-sm text-ink-muted">
                          נכנסו <span className="num">{formatQty(line.qtyReceived)}</span>, נמכרו{" "}
                          <span className="num">{formatQty(line.qtySold)}</span>, נשארו{" "}
                          <span className="num">{formatQty(line.qtyRemaining)}</span>
                        </span>
                      </div>
                      <span className="shrink-0 text-sm text-ink-muted">{STATUS_LABELS[line.status]}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          );
        })}
      </ul>

      {offset > 0 || nextOffset !== null ? (
        <nav aria-label="דפדוף" className="flex flex-wrap items-center justify-between gap-3">
          {offset > 0 ? (
            <Link href={path} className={buttonClasses({ variant: "ghost", size: "sm" })}>
              חזרה לחדשות ביותר
            </Link>
          ) : (
            <span />
          )}
          {nextOffset !== null ? (
            <Link href={`${path}?from=${nextOffset}`} className={buttonClasses({ variant: "secondary", size: "sm" })}>
              תעודות ישנות יותר
            </Link>
          ) : null}
        </nav>
      ) : null}
    </div>
  );
}
