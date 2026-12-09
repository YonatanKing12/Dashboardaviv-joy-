"use client";

import { useState, useTransition } from "react";
import { formatDate } from "@/lib/format";
import { Button, Dialog, Field, Input } from "@/ui";
import { useToast } from "@/ui";
import type { ActionResult } from "../types";

export type DeadlineAction = (input: { receiptId: number; deadline: string; reason: string }) => Promise<ActionResult>;

type Props = {
  receiptId: number;
  /** תיאור התעודה לכותרת החלון: ספק ומספר. */
  receiptLabel: string;
  receivedOn: string;
  currentDeadline: string | null;
  deadlineAction: DeadlineAction;
};

/** שינוי התאריך האחרון להחזרה בתעודה אחת, למשל כשסוכם עם הספק על חלון ארוך יותר. */
export function DeadlineEditor({ receiptId, receiptLabel, receivedOn, currentDeadline, deadlineAction }: Props) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [deadline, setDeadline] = useState(currentDeadline ?? "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  function save() {
    startTransition(async () => {
      const result = await deadlineAction({ receiptId, deadline, reason });
      if (result.ok) {
        toast({ title: "התאריך נשמר", description: `אחרון להחזרה: ${formatDate(deadline)}`, tone: "positive" });
        setOpen(false);
        setReason("");
        setError(null);
      } else {
        setError(result.message);
      }
    });
  }

  return (
    <>
      <Button variant="ghost" size="sm" className="shrink-0 whitespace-nowrap" onClick={() => setOpen(true)} aria-label={`שינוי תאריך ההחזרה: ${receiptLabel}`}>
        שינוי תאריך
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="תאריך אחרון להחזרה"
        description={`${receiptLabel}. נכנסה ב-${formatDate(receivedOn)}.`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={pending}>
              ביטול
            </Button>
            <Button variant="primary" onClick={save} loading={pending} disabled={deadline === "" || reason.trim() === ""}>
              שמירת התאריך
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="אפשר להחזיר עד">
            <Input type="date" min={receivedOn} value={deadline} onChange={(event) => setDeadline(event.target.value)} />
          </Field>
          <Field label="למה התאריך שונה" hint="למשל: סוכם עם הספק על 30 יום." error={error}>
            <Input value={reason} maxLength={200} onChange={(event) => setReason(event.target.value)} />
          </Field>
        </div>
      </Dialog>
    </>
  );
}
