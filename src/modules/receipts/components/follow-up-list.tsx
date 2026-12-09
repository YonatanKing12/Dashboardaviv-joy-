"use client";

import { useState, useTransition } from "react";
import { formatDate, formatShekel } from "@/lib/format";
import { Button, useToast } from "@/ui";
import { CheckIcon } from "@/ui/icons";
import { decisionText } from "../domain/decision";
import type { FollowUp } from "../view-models";
import type { ActionResult } from "../types";
import { formatQty } from "./qty";

export type ExecutionAction = (input: { decisionId: number }) => Promise<ActionResult>;

type Props = {
  items: FollowUp[];
  doneAction: ExecutionAction;
  cancelAction: ExecutionAction;
};

/** החלטות שהתקבלו ועוד לא בוצעו. "בוצע" סוגר; "ביטול" מחזיר את השורה להחלטה. */
export function FollowUpList({ items, doneAction, cancelAction }: Props) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [busyId, setBusyId] = useState<number | null>(null);
  const [closed, setClosed] = useState<ReadonlySet<number>>(new Set());

  function run(item: FollowUp, kind: "done" | "cancel") {
    setBusyId(item.decisionId);
    startTransition(async () => {
      const result = await (kind === "done" ? doneAction : cancelAction)({ decisionId: item.decisionId });
      if (result.ok) {
        setClosed((current) => new Set(current).add(item.decisionId));
        toast({
          title: kind === "done" ? "סומן שבוצע" : "ההחלטה בוטלה",
          description: item.line.productName,
          tone: kind === "done" ? "positive" : "neutral",
        });
      } else {
        toast({ title: "לא נשמר", description: result.message, tone: "danger" });
      }
      setBusyId(null);
    });
  }

  const open = items.filter((item) => !closed.has(item.decisionId));
  if (open.length === 0) {
    return <p className="text-ink-muted">אין החלטות שממתינות לביצוע.</p>;
  }

  return (
    <ul className="flex flex-col">
      {open.map((item) => {
        const busy = pending && busyId === item.decisionId;
        return (
          <li
            key={item.decisionId}
            className="flex flex-col gap-3 border-b border-line py-4 first:pt-0 last:border-b-0 md:flex-row md:items-center md:justify-between md:gap-6"
          >
            <div className="flex min-w-0 flex-col gap-1">
              <p className="font-medium text-ink">{decisionText(item.action, item.targetStoreName, item.discountPct)}</p>
              <p className="text-sm text-ink [overflow-wrap:anywhere]">
                {item.line.productName}
                {item.line.qtyRemaining > 0 ? (
                  <>
                    , <span className="num">{formatQty(item.line.qtyRemaining)}</span> יחידות,{" "}
                    <span className="num">
                      <bdi>{formatShekel(item.line.remainingValue)}</bdi>
                    </span>
                  </>
                ) : null}
              </p>
              {item.note ? <p className="text-sm text-ink-muted [overflow-wrap:anywhere]">{item.note}</p> : null}
              <p className="text-xs text-ink-faint">
                {item.decidedByName ? `הוחלט על ידי ${item.decidedByName}` : "הוחלט"}
                {item.decidedAt ? (
                  <>
                    {" "}
                    ב-<span className="num">{formatDate(item.decidedAt)}</span>
                  </>
                ) : null}
                {item.line.qtyRemaining === 0 ? ". בינתיים כל היחידות נמכרו" : ""}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Button
                size="sm"
                icon={<CheckIcon className="size-[1.125rem]" />}
                loading={busy}
                disabled={pending}
                onClick={() => run(item, "done")}
                aria-label={`בוצע: ${decisionText(item.action, item.targetStoreName, item.discountPct)}, ${item.line.productName}`}
              >
                בוצע
              </Button>
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() => run(item, "cancel")}
                aria-label={`ביטול ההחלטה על ${item.line.productName}`}
              >
                ביטול
              </Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
