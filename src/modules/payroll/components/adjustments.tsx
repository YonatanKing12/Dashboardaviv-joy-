"use client";

import { useState } from "react";
import { formatDate, formatShekel } from "@/lib/format";
import { Button, Dialog, Field, Input, Select } from "@/ui";
import { addAdjustment, deleteAdjustment } from "../actions";
import { ADJUSTMENT_LABELS, type AdjustmentKind } from "../domain/payroll";
import type { AdjustmentView } from "../types";
import { useAction } from "@/lib/use-action";

const KINDS: AdjustmentKind[] = ["travel", "food", "recreation", "other", "fine"];

/** התאמות ידניות של עובד בתקופה: רשימה, הוספה עם סיבה, ומחיקה. בעלים בלבד. */
export function Adjustments({
  periodId,
  employeeId,
  items,
  locked,
}: {
  periodId: number;
  employeeId: number;
  items: AdjustmentView[];
  /** תקופה שנסגרה: רק צפייה. */
  locked: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<AdjustmentKind>("travel");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const add = useAction("ההתאמה נוספה");
  const remove = useAction("ההתאמה נמחקה");

  function close() {
    setOpen(false);
    add.clearError();
  }

  return (
    <div className="flex flex-col gap-3">
      {items.length === 0 ? (
        <p className="text-ink-muted">אין תוספות או ניכויים ידניים בתקופה הזאת.</p>
      ) : (
        <ul className="divide-y divide-line">
          {items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <p className="text-ink">
                  {ADJUSTMENT_LABELS[item.kind]}{" "}
                  <span className={item.kind === "fine" ? "num text-danger" : "num"}>
                    <bdi>{formatShekel(item.kind === "fine" ? -item.amount : item.amount, { agorot: !Number.isInteger(item.amount) })}</bdi>
                  </span>
                </p>
                <p className="text-sm break-words text-ink-muted">
                  {item.note ?? "בלי סיבה"}, {formatDate(item.createdAt)}
                </p>
              </div>
              {locked ? null : (
                <Button
                  size="sm"
                  variant="ghost"
                  loading={remove.pending}
                  aria-label={`מחיקת ${ADJUSTMENT_LABELS[item.kind]}`}
                  onClick={() => remove.run(() => deleteAdjustment({ adjustmentId: item.id }))}
                >
                  מחיקה
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {remove.error ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {remove.error}
        </p>
      ) : null}

      {locked ? null : (
        <div>
          <Button variant="secondary" onClick={() => setOpen(true)}>
            הוספת התאמה
          </Button>
        </div>
      )}

      <Dialog
        open={open}
        onClose={close}
        title="התאמה ידנית"
        description="תוספת מתווספת לסכום, עד תקרת השכר. קנס מופחת אחרי התקרה, כך שהוא תמיד מקטין את הסכום. ההתאמה נרשמת ביומן."
        footer={
          <Button
            variant="primary"
            loading={add.pending}
            onClick={() =>
              add.run(
                () => addAdjustment({ periodId, employeeId, kind, amount, note }),
                {
                  onDone: () => {
                    setAmount("");
                    setNote("");
                    close();
                  },
                },
              )
            }
          >
            הוספת התאמה
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="סוג">
            <Select value={kind} onChange={(event) => setKind(event.target.value as AdjustmentKind)}>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {k === "fine" ? "קנס (ניכוי)" : `${ADJUSTMENT_LABELS[k]} (תוספת)`}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="סכום בשקלים">
            <Input numeric value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0" />
          </Field>
          <Field label="סיבה" error={add.error}>
            <Input value={note} onChange={(event) => setNote(event.target.value)} maxLength={200} />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}
