"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Dialog, Field, Input, Select } from "@/ui";
import { activatePeriod, closePeriod, createPeriod, setDataDate } from "../actions";
import { monthLabel } from "../domain/rules";
import type { PeriodView } from "../types";
import { STATUS_LABELS } from "./display";
import { useAction } from "./use-action";

/** בורר תקופה: מחליף את הפרמטר ‎?period בכתובת, והמסך נטען מחדש בשרת. */
export function PeriodPicker({ periods, currentId, basePath }: { periods: PeriodView[]; currentId: number | null; basePath: string }) {
  const router = useRouter();
  if (periods.length < 2) return null;
  return (
    <div className="w-full max-w-56">
      <Select
        aria-label="תקופה"
        value={currentId ?? ""}
        onChange={(event) => router.push(`${basePath}?period=${event.target.value}`)}
      >
        {periods.map((p) => (
          <option key={p.id} value={p.id}>
            {monthLabel(p.month)} ({STATUS_LABELS[p.status]})
          </option>
        ))}
      </Select>
    </div>
  );
}

/** "הנתונים מעודכנים עד": קובע כמה ימים עברו בתקופה, וממנו נגזר הצפי. */
export function DataDateForm({ period }: { period: PeriodView }) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(period.dataTo ?? "");
  const { run, pending, error, clearError } = useAction("התאריך עודכן");
  const monthKey = period.month.slice(0, 7);

  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        עדכון התאריך
      </Button>
      <Dialog
        open={open}
        onClose={() => {
          setOpen(false);
          clearError();
        }}
        title="עד איזה תאריך יש נתונים?"
        description="לפי התאריך הזה מחושב הצפי לסוף החודש. עדכנו אותו אחרי כל העלאת נתונים."
        footer={
          <Button
            variant="primary"
            loading={pending}
            disabled={date === ""}
            onClick={() => run(() => setDataDate({ periodId: period.id, dataTo: date }), () => setOpen(false))}
          >
            שמירת התאריך
          </Button>
        }
      >
        <Field label="הנתונים מעודכנים עד" error={error}>
          <Input
            type="date"
            value={date}
            min={`${monthKey}-01`}
            max={`${monthKey}-${String(period.daysInMonth).padStart(2, "0")}`}
            onChange={(event) => setDate(event.target.value)}
          />
        </Field>
      </Dialog>
    </>
  );
}

/** סגירת תקופה, עם אישור. אחרי הסגירה התוצאות קפואות. */
export function ClosePeriodButton({ period, blockedReason }: { period: PeriodView; blockedReason: string | null }) {
  const [open, setOpen] = useState(false);
  const { run, pending, error, clearError } = useAction("התקופה נסגרה");
  const label = monthLabel(period.month);

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        סגירת התקופה
      </Button>
      <Dialog
        open={open}
        onClose={() => {
          setOpen(false);
          clearError();
        }}
        title={`לסגור את ${label}?`}
        footer={
          <>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              ביטול
            </Button>
            <Button
              variant="primary"
              loading={pending}
              disabled={blockedReason !== null}
              onClick={() => run(() => closePeriod({ periodId: period.id }), () => setOpen(false))}
            >
              סגירת התקופה
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-ink-muted">
          <p>הסכומים של כל העובדים יישמרו כמו שהם עכשיו. שינוי בכללים, ביעדים או בנתונים אחרי הסגירה לא ישנה אותם.</p>
          <p>אחרי הסגירה אי אפשר להוסיף התאמות או לתקן נתונים בתקופה הזאת.</p>
          {blockedReason ? <p className="rounded-md bg-warning-soft px-3.5 py-2.5 text-sm text-warning">{blockedReason}</p> : null}
          {error ? (
            <p role="alert" className="rounded-md bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
              {error}
            </p>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}

export function ActivatePeriodButton({ period }: { period: PeriodView }) {
  const { run, pending, error } = useAction("התקופה הופעלה");
  return (
    <div className="flex flex-col items-start gap-2">
      <Button variant="primary" loading={pending} onClick={() => run(() => activatePeriod({ periodId: period.id }))}>
        הפעלת {monthLabel(period.month)}
      </Button>
      {error ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** פתיחת תקופה חדשה, עם העתקת הכללים מהתקופה הקודמת. */
export function NewPeriodForm({ suggestedMonth, canCopy }: { suggestedMonth: string; canCopy: boolean }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(suggestedMonth.slice(0, 7));
  const [copy, setCopy] = useState(canCopy);
  const { run, pending, error, clearError } = useAction("התקופה נפתחה כטיוטה");

  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        תקופה חדשה
      </Button>
      <Dialog
        open={open}
        onClose={() => {
          setOpen(false);
          clearError();
        }}
        title="תקופה חדשה"
        description="התקופה נפתחת כטיוטה. עובדים לא רואים אותה עד שמפעילים אותה."
        footer={
          <Button
            variant="primary"
            loading={pending}
            onClick={() => run(() => createPeriod({ month, copyFromPrevious: copy }), () => setOpen(false))}
          >
            פתיחת התקופה
          </Button>
        }
      >
        <div className="flex flex-col gap-5">
          <Field label="חודש" hint="מספר הימים בחודש נקבע לפי הלוח." error={error}>
            <Input type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
          </Field>
          {canCopy ? (
            <label className="flex min-h-touch items-center gap-3">
              <input
                type="checkbox"
                className="size-5 accent-(--color-accent)"
                checked={copy}
                onChange={(event) => setCopy(event.target.checked)}
              />
              <span>להעתיק כללים, תעריפים ותקרות מהתקופה הקודמת</span>
            </label>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}
