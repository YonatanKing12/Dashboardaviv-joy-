"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { Button, Field, Input, Sheet, useToast } from "@/ui";
import type { RemoveMinMaxAction, SaveMinMaxAction } from "../types";

type Props = {
  storeId: number;
  /** null = ברירת המחדל של המחסן. */
  productId: number | null;
  /** כותרת הגיליון: על מה ההגדרה. */
  title: string;
  description?: string;
  /** הערכים שמוצגים בפתיחה: ההגדרה הקיימת, או ברירת המחדל כנקודת התחלה. */
  initial: { min: number; max: number } | null;
  /** מחסן מרכזי: שדה אחד, כמה להשאיר בו. */
  central?: boolean;
  /** טקסט כפתור המחיקה. ריק = אין מה למחוק. */
  removeLabel?: string;
  buttonLabel?: string;
  saveAction: SaveMinMaxAction;
  removeAction: RemoveMinMaxAction;
};

function parseQty(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d{1,6}$/.test(trimmed)) return null;
  return Number(trimmed);
}

/** כפתור "עריכה" שפותח גיליון קצר: מינימום, מקסימום, שמירה. */
export function MinMaxEditor({
  storeId,
  productId,
  title,
  description,
  initial,
  central = false,
  removeLabel,
  buttonLabel = "עריכה",
  saveAction,
  removeAction,
}: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [min, setMin] = useState(String(initial?.min ?? ""));
  const [max, setMax] = useState(String(initial?.max ?? ""));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function show() {
    setMin(String(initial?.min ?? ""));
    setMax(String(initial?.max ?? ""));
    setError(null);
    setOpen(true);
  }

  function finish(message: string) {
    setOpen(false);
    toast({ title: message, tone: "positive" });
    router.refresh();
  }

  function save(event: FormEvent) {
    event.preventDefault();
    const minValue = parseQty(min);
    const maxValue = central ? minValue : parseQty(max);
    if (minValue === null || maxValue === null) {
      setError("צריך מספר שלם, 0 ומעלה.");
      return;
    }
    if (maxValue < minValue) {
      setError("המקסימום חייב להיות לפחות כמו המינימום.");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await saveAction({ storeId, productId, min: minValue, max: maxValue });
      if (result.ok) finish("נשמר");
      else setError(result.message);
    });
  }

  function remove() {
    startTransition(async () => {
      const result = await removeAction({ storeId, productId });
      if (result.ok) finish("ההגדרה נמחקה");
      else setError(result.message);
    });
  }

  const formId = `minmax-${storeId}-${productId ?? "default"}`;

  return (
    <>
      <Button size="sm" onClick={show} aria-label={`${buttonLabel}: ${title}`}>
        {buttonLabel}
      </Button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={title}
        description={description}
        footer={
          <>
            <Button type="submit" form={formId} variant="primary" loading={pending}>
              שמירה
            </Button>
            {removeLabel ? (
              <Button variant="ghost" disabled={pending} onClick={remove}>
                {removeLabel}
              </Button>
            ) : null}
          </>
        }
      >
        <form id={formId} onSubmit={save} className="grid grid-cols-2 gap-3">
          {central ? (
            <Field
              label="כמה להשאיר במחסן"
              hint="רק מה שמעל הכמות הזאת מחולק לסניפים."
              error={error}
              className="col-span-2"
            >
              <Input numeric inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value)} autoFocus />
            </Field>
          ) : (
            <>
              <Field label="מינימום" hint="מתחת לזה משלימים." error={error}>
                <Input numeric inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value)} autoFocus />
              </Field>
              <Field label="מקסימום" hint="עד כמה ממלאים.">
                <Input numeric inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} />
              </Field>
            </>
          )}
        </form>
      </Sheet>
    </>
  );
}
