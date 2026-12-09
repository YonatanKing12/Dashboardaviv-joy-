"use client";

import { useState, useTransition } from "react";
import { Button, Dialog, Field, Input, useToast } from "@/ui";
import { voidSale } from "../actions";
import { checkVoidReason } from "../domain/sale";

const QUICK_REASONS = ["הלקוח ביטל את העסקה", "נרשם פעמיים", "טעות בהקלדה"];

/** ביטול מכירה: חלון שמבקש סיבה. המכירה לא נמחקת; היא נשארת ברשימה כמבוטלת. */
export function VoidSaleButton({ saleId, description }: { saleId: number; description: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();

  function close() {
    setOpen(false);
    setError(null);
  }

  function confirm() {
    const checked = checkVoidReason(reason);
    if (!checked.ok) {
      setError(checked.message);
      return;
    }
    startTransition(async () => {
      const result = await voidSale({ id: saleId, reason: checked.reason });
      if (result.ok) {
        setOpen(false);
        setReason("");
        toast({ title: "המכירה בוטלה", description, tone: "positive" });
      } else setError(result.message);
    });
  }

  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        ביטול
      </Button>
      <Dialog
        open={open}
        onClose={close}
        title="ביטול מכירה"
        description={description}
        footer={
          <>
            <Button onClick={close}>השארת המכירה</Button>
            <Button variant="danger" loading={pending} onClick={confirm}>
              ביטול המכירה
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <p className="text-sm text-ink-muted">
            המכירה תישאר ברשימה ותסומן כמבוטלת. היא לא תיספר בסיכום, והמכשיר יוכל להירשם מחדש.
          </p>
          <Field label="למה מבטלים?" error={error}>
            <Input
              value={reason}
              maxLength={200}
              onChange={(e) => {
                setReason(e.target.value);
                setError(null);
              }}
            />
          </Field>
          <div className="flex flex-wrap gap-2">
            {QUICK_REASONS.map((quick) => (
              <button
                key={quick}
                type="button"
                onClick={() => {
                  setReason(quick);
                  setError(null);
                }}
                className="min-h-touch rounded-full bg-sunken px-4 text-sm text-ink-muted hover:text-ink"
              >
                {quick}
              </button>
            ))}
          </div>
        </div>
      </Dialog>
    </>
  );
}
