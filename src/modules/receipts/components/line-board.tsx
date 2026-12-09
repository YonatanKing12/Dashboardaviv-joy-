"use client";

import { useState } from "react";
import { cx } from "@/lib/cx";
import { formatDate, formatShekel } from "@/lib/format";
import { Button } from "@/ui";
import type { DecisionInput, TransferTarget } from "../domain/decision";
import { daysLeftText, urgencyTone, type ReceiptLine } from "../domain/receipt-status";
import type { ActionResult } from "../types";
import { DecisionSheet } from "./decision-sheet";
import { formatQty } from "./qty";

export type DecideAction = (input: DecisionInput & { lineId: number }) => Promise<ActionResult>;

type Props = {
  lines: ReceiptLine[];
  transferTargets: Record<number, TransferTarget[]>;
  decideAction: DecideAction;
  /** urgent: בתוך ימי ההתראה, עם ספירה לאחור. stuck: החלון נסגר, תצוגה שקטה. */
  variant: "urgent" | "stuck";
  /** כמה שורות מוצגות לפני "עוד". בלי ערך: כולן. */
  initialCount?: number;
};

const CHIP_TONES = {
  danger: "bg-danger-soft text-danger",
  warning: "bg-warning-soft text-warning",
  neutral: "bg-sunken text-ink-muted",
} as const;

/** הימים שנשארו, כמספר גדול שרואים בלי לקרוא. */
function Countdown({ daysLeft }: { daysLeft: number | null }) {
  const word = daysLeft === 0 ? "היום" : daysLeft === 1 ? "מחר" : null;
  return (
    <div
      role="img"
      aria-label={daysLeftText(daysLeft)}
      className={cx("flex size-14 shrink-0 flex-col items-center justify-center rounded-md", CHIP_TONES[urgencyTone(daysLeft)])}
    >
      {word ? (
        <>
          <span className="text-base font-bold leading-5">{word}</span>
          <span className="text-xs leading-4">אחרון</span>
        </>
      ) : (
        <>
          <span className="num text-xl font-medium leading-6">{daysLeft ?? "?"}</span>
          <span className="text-xs leading-4">ימים</span>
        </>
      )}
    </div>
  );
}

function Quantities({ line }: { line: ReceiptLine }) {
  return (
    <p className="text-sm text-ink-muted">
      נכנסו <span className="num text-ink">{formatQty(line.qtyReceived)}</span>, נמכרו{" "}
      <span className="num text-ink">{formatQty(line.qtySold)}</span>, נשארו{" "}
      <span className="num font-medium text-ink">{formatQty(line.qtyRemaining)}</span>
    </p>
  );
}

/** רשימת שורות שאפשר להחליט עליהן. לחיצה על "להחליט" פותחת את גיליון הבחירה. */
export function LineBoard({ lines, transferTargets, decideAction, variant, initialCount }: Props) {
  const [activeId, setActiveId] = useState<number | null>(null);
  const [decided, setDecided] = useState<ReadonlySet<number>>(new Set());
  const [expanded, setExpanded] = useState(false);

  const open = lines.filter((line) => !decided.has(line.lineId));
  const visible = initialCount && !expanded ? open.slice(0, initialCount) : open;
  const hiddenCount = open.length - visible.length;
  const active = lines.find((line) => line.lineId === activeId) ?? null;

  return (
    <>
      <ul className="flex flex-col">
        {visible.map((line) => (
          <li
            key={line.lineId}
            className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-4 gap-y-3 border-b border-line py-4 first:pt-0 last:border-b-0 md:grid-cols-[auto_minmax(0,1fr)_auto_auto] md:items-center"
          >
            {variant === "urgent" ? <Countdown daysLeft={line.daysLeft} /> : <span className="hidden" />}
            <div className={cx("flex min-w-0 flex-col gap-1", variant === "stuck" && "col-span-2 md:col-span-2")}>
              <h3 className="font-medium text-ink [overflow-wrap:anywhere]">{line.productName}</h3>
              <p className="text-sm text-ink-muted [overflow-wrap:anywhere]">
                {line.supplierName}
                {line.docNumber ? (
                  <>
                    , תעודה <span className="num">{line.docNumber}</span>
                  </>
                ) : null}
                {variant === "stuck" ? (
                  <>
                    , נכנסה ב-<span className="num">{formatDate(line.receivedOn)}</span>
                  </>
                ) : null}
              </p>
              <Quantities line={line} />
              {variant === "stuck" ? <p className="text-sm text-ink-muted">{daysLeftText(line.daysLeft)}</p> : null}
            </div>
            <div className="col-span-2 flex items-center justify-between gap-4 md:contents">
              <p className="flex items-baseline gap-2 md:flex-col md:items-end md:gap-0 md:text-end">
                <span className={cx("num font-medium text-ink", variant === "urgent" ? "text-xl" : "text-base")}>
                  <bdi>{formatShekel(line.remainingValue)}</bdi>
                </span>
                <span className="text-xs text-ink-muted">תקועים</span>
              </p>
              <Button
                variant={variant === "urgent" ? "primary" : "secondary"}
                size={variant === "urgent" ? "md" : "sm"}
                onClick={() => setActiveId(line.lineId)}
                aria-label={`להחליט על ${line.productName}`}
              >
                להחליט
              </Button>
            </div>
          </li>
        ))}
      </ul>
      {hiddenCount > 0 ? (
        <div>
          <Button variant="ghost" size="sm" onClick={() => setExpanded(true)} className="-ms-4">
            עוד {hiddenCount} שורות
          </Button>
        </div>
      ) : null}
      <DecisionSheet
        line={active}
        targets={active ? (transferTargets[active.lineId] ?? []) : []}
        decideAction={decideAction}
        onClose={() => setActiveId(null)}
        onDecided={(lineId) => setDecided((current) => new Set(current).add(lineId))}
      />
    </>
  );
}
