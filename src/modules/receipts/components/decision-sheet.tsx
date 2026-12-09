"use client";

import { useState, useTransition } from "react";
import { cx } from "@/lib/cx";
import { formatShekel } from "@/lib/format";
import { Button, Field, Input, Sheet, useToast } from "@/ui";
import { CheckIcon } from "@/ui/icons";
import {
  ACTION_LABELS,
  DISCOUNT_MAX_PCT,
  DISCOUNT_MIN_PCT,
  NOTE_MAX_LENGTH,
  allowedActions,
  type TransferTarget,
} from "../domain/decision";
import { daysLeftText, type ReceiptLine } from "../domain/receipt-status";
import type { DecisionAction } from "../types";
import type { DecideAction } from "./line-board";
import { formatQty } from "./qty";

type Props = {
  /** השורה שמחליטים עליה. null: הגיליון סגור. */
  line: ReceiptLine | null;
  targets: TransferTarget[];
  decideAction: DecideAction;
  onClose: () => void;
  onDecided: (lineId: number) => void;
};

const ORDER: DecisionAction[] = ["return_to_supplier", "discount", "transfer", "keep"];
const QUICK_DISCOUNTS = [10, 15, 20, 30];

function explain(action: DecisionAction, line: ReceiptLine): string {
  switch (action) {
    case "return_to_supplier":
      return `מחזירים את מה שנשאר ל${line.supplierName}`;
    case "discount":
      return "מורידים מחיר כדי שיימכר";
    case "transfer":
      return "לסניף שמוכר יותר מהמוצר הזה";
    case "keep":
      return "בלי פעולה. השורה יורדת מהרשימה";
  }
}

/** סימון בחירה: עיגול שמתמלא. */
function Mark({ selected }: { selected: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "grid size-6 shrink-0 place-items-center rounded-full border transition-colors duration-(--duration-fast)",
        selected ? "border-accent bg-accent text-on-accent" : "border-line-strong text-transparent",
      )}
    >
      <CheckIcon className="size-4" />
    </span>
  );
}

export function DecisionSheet({ line, targets, decideAction, onClose, onDecided }: Props) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [action, setAction] = useState<DecisionAction | null>(null);
  const [discount, setDiscount] = useState("");
  const [targetStoreId, setTargetStoreId] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  // כל סגירה מנקה, כך שהפתיחה הבאה מתחילה נקי.
  function close() {
    setAction(null);
    setDiscount("");
    setTargetStoreId(null);
    setNote("");
    setError(null);
    onClose();
  }

  const allowed = line ? allowedActions(line.status) : [];
  const discountPct = /^\d{1,2}$/.test(discount.trim()) ? Number(discount.trim()) : null;
  const discountValid = discountPct !== null && discountPct >= DISCOUNT_MIN_PCT && discountPct <= DISCOUNT_MAX_PCT;
  const ready =
    action !== null &&
    (action !== "discount" || discountValid) &&
    (action !== "transfer" || targetStoreId !== null);

  function choose(next: DecisionAction) {
    setAction(next);
    setError(null);
    // ברירת המחדל בהעברה: הסניף שמכר הכי הרבה, אם יש כזה.
    if (next === "transfer" && targetStoreId === null) {
      const best = targets[0];
      if (best && best.sold90d > 0) setTargetStoreId(best.storeId);
    }
  }

  function save() {
    if (!line || !action || !ready) return;
    startTransition(async () => {
      const result = await decideAction({
        lineId: line.lineId,
        action,
        targetStoreId: action === "transfer" ? targetStoreId : null,
        discountPct: action === "discount" ? discountPct : null,
        note: note.trim() || null,
      });
      if (result.ok) {
        toast({ title: "ההחלטה נשמרה", description: `${ACTION_LABELS[action]}: ${line.productName}`, tone: "positive" });
        onDecided(line.lineId);
        close();
      } else {
        setError(result.message);
      }
    });
  }

  return (
    <Sheet
      open={line !== null}
      onClose={close}
      title={line?.productName ?? ""}
      description={
        line
          ? `נשארו ${formatQty(line.qtyRemaining)} מתוך ${formatQty(line.qtyReceived)}, ${formatShekel(line.remainingValue)}. ${daysLeftText(line.daysLeft)}.`
          : undefined
      }
      footer={
        <>
          <Button variant="ghost" onClick={close} disabled={pending}>
            לא עכשיו
          </Button>
          <Button variant="primary" onClick={save} disabled={!ready} loading={pending}>
            שמירת ההחלטה
          </Button>
        </>
      }
    >
      {line ? (
        <div className="flex flex-col gap-5">
          <div role="radiogroup" aria-label="מה עושים עם הסחורה" className="flex flex-col">
            {ORDER.map((option) => {
              const enabled = allowed.includes(option);
              const selected = action === option;
              return (
                <div key={option} className="border-b border-line last:border-b-0">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={!enabled || pending}
                    onClick={() => choose(option)}
                    className="flex min-h-14 w-full items-center gap-3 py-2.5 text-start disabled:opacity-50"
                  >
                    <Mark selected={selected} />
                    <span className="flex min-w-0 flex-col">
                      <span className="font-medium text-ink">{ACTION_LABELS[option]}</span>
                      <span className="text-sm text-ink-muted [overflow-wrap:anywhere]">
                        {enabled ? explain(option, line) : "חלון ההחזרה כבר נסגר"}
                      </span>
                    </span>
                  </button>

                  {selected && option === "discount" ? (
                    <div className="flex flex-col gap-3 pb-4 ps-9">
                      <div className="flex flex-wrap gap-2" role="group" aria-label="אחוזי הנחה מהירים">
                        {QUICK_DISCOUNTS.map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => setDiscount(String(pct))}
                            aria-pressed={discountPct === pct}
                            className={cx(
                              "num min-h-touch min-w-14 rounded-full px-4 text-sm font-medium",
                              discountPct === pct ? "bg-ink text-bg" : "bg-sunken text-ink",
                            )}
                          >
                            {pct}%
                          </button>
                        ))}
                      </div>
                      <Field
                        label="אחוז הנחה"
                        error={discount.trim() !== "" && !discountValid ? `מספר שלם בין ${DISCOUNT_MIN_PCT} ל-${DISCOUNT_MAX_PCT}` : null}
                      >
                        <Input
                          numeric
                          inputMode="numeric"
                          maxLength={2}
                          value={discount}
                          onChange={(event) => setDiscount(event.target.value)}
                          className="max-w-28"
                        />
                      </Field>
                    </div>
                  ) : null}

                  {selected && option === "transfer" ? (
                    <div className="flex flex-col gap-1 pb-4 ps-9">
                      {targets.length === 0 ? (
                        <p className="text-sm text-ink-muted">לא נמצא סניף אחר שאפשר להעביר אליו.</p>
                      ) : (
                        <>
                          <p className="text-sm text-ink-muted">הסניפים, מזה שמכר הכי הרבה מהמוצר ב-90 הימים האחרונים:</p>
                          <div role="radiogroup" aria-label="לאיזה סניף" className="flex flex-col">
                            {targets.map((target) => {
                              const picked = targetStoreId === target.storeId;
                              return (
                                <button
                                  key={target.storeId}
                                  type="button"
                                  role="radio"
                                  aria-checked={picked}
                                  onClick={() => setTargetStoreId(target.storeId)}
                                  className={cx(
                                    "flex min-h-touch items-center justify-between gap-3 rounded-md px-3 py-2 text-start",
                                    picked ? "bg-accent-soft text-accent-ink" : "hover:bg-sunken",
                                  )}
                                >
                                  <span className={cx("min-w-0 [overflow-wrap:anywhere]", picked && "font-medium")}>{target.storeName}</span>
                                  <span className="shrink-0 text-sm">
                                    {target.sold90d > 0 ? (
                                      <>
                                        מכר <span className="num">{formatQty(target.sold90d)}</span>
                                      </>
                                    ) : (
                                      "לא מכר"
                                    )}
                                    , במלאי <span className="num">{formatQty(target.stockQty)}</span>
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>

          {action ? (
            <Field label="הערה (לא חובה)">
              <textarea
                value={note}
                onChange={(event) => setNote(event.target.value)}
                maxLength={NOTE_MAX_LENGTH}
                rows={2}
                className="block w-full rounded-md border border-line-strong bg-surface px-3.5 py-2.5 text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
              />
            </Field>
          ) : null}

          {error ? (
            <p role="alert" className="rounded-md bg-danger-soft px-3.5 py-2.5 text-sm font-medium text-danger">
              {error}
            </p>
          ) : null}
        </div>
      ) : null}
    </Sheet>
  );
}
