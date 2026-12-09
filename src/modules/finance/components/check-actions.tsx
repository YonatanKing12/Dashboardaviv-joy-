"use client";

import { useState } from "react";
import { formatDate, formatShekel } from "@/lib/format";
import { Button, Dialog, Field, Input, Select } from "@/ui";
import { MoreIcon } from "@/ui/icons";
import { addManualCheck, cancelCheck, deferCheck, markCheckCleared, restoreCheck, setCheckNote } from "../actions";
import type { CheckView, SupplierOption } from "../types";
import { Notice } from "./parts";
import { useAction } from "./use-action";

type Mode = "menu" | "defer" | "note" | "cancel";

/** כפתור "פעולות" לשיק אחד: נפרע, דחייה, ביטול, הערה. נפתח כגיליון תחתון בטלפון. */
export function CheckActions({ check }: { check: CheckView }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("menu");
  const [dueDate, setDueDate] = useState(check.dueDate);
  const [notes, setNotes] = useState(check.notes ?? "");
  const { run, pending, error, clearError } = useAction();

  function close() {
    setOpen(false);
    setMode("menu");
    clearError();
  }
  const done = { onDone: close };
  const input = { id: check.id };
  const summary = `${check.partyName}, ${formatShekel(check.amount)}, פירעון ${formatDate(check.dueDate)}`;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`פעולות לשיק של ${check.partyName}`}
        className="grid size-11 shrink-0 place-items-center rounded-full text-ink-muted hover:bg-sunken hover:text-ink"
      >
        <MoreIcon className="size-5" />
      </button>
      <Dialog
        open={open}
        onClose={close}
        title={mode === "defer" ? "דחיית השיק" : mode === "note" ? "הערה על השיק" : mode === "cancel" ? "לבטל את השיק?" : "מה לעשות עם השיק"}
        description={summary}
        footer={
          mode === "defer" ? (
            <>
              <Button onClick={() => setMode("menu")}>חזרה</Button>
              <Button variant="primary" loading={pending} onClick={() => run(() => deferCheck({ ...input, dueDate }), { done: "השיק נדחה", ...done })}>
                דחיית השיק
              </Button>
            </>
          ) : mode === "note" ? (
            <>
              <Button onClick={() => setMode("menu")}>חזרה</Button>
              <Button variant="primary" loading={pending} onClick={() => run(() => setCheckNote({ ...input, notes }), { done: "ההערה נשמרה", ...done })}>
                שמירת ההערה
              </Button>
            </>
          ) : mode === "cancel" ? (
            <>
              <Button onClick={() => setMode("menu")}>חזרה</Button>
              <Button variant="danger" loading={pending} onClick={() => run(() => cancelCheck(input), { done: "השיק בוטל", ...done })}>
                ביטול השיק
              </Button>
            </>
          ) : undefined
        }
      >
        <div className="flex flex-col gap-3">
          {mode === "menu" ? (
            <>
              {check.state === "open" ? (
                <>
                  <Button block loading={pending} onClick={() => run(() => markCheckCleared(input), { done: "השיק סומן כנפרע", ...done })}>
                    השיק נפרע
                  </Button>
                  <Button block onClick={() => setMode("defer")}>
                    דחיית תאריך הפירעון
                  </Button>
                </>
              ) : null}
              {check.state === "canceled" ? (
                <Button block loading={pending} onClick={() => run(() => restoreCheck(input), { done: "הביטול הוחזר", ...done })}>
                  החזרת השיק לפעיל
                </Button>
              ) : null}
              <Button block onClick={() => setMode("note")}>
                {check.notes ? "עריכת ההערה" : "הוספת הערה"}
              </Button>
              {check.state === "open" || check.state === "paid" ? (
                <Button block variant="ghost" className="text-danger hover:text-danger" onClick={() => setMode("cancel")}>
                  ביטול השיק
                </Button>
              ) : null}
              {check.source === "import" ? (
                <p className="text-sm text-ink-muted">שיק שמשנים כאן נשמר כמו שהוא גם אחרי הייבוא הבא מקומקס.</p>
              ) : null}
            </>
          ) : null}
          {mode === "defer" ? (
            <Field label="תאריך פירעון חדש" hint="אם השיק חזר או עוכב, קובעים לו כאן תאריך חדש והוא חוזר להיספר בחוב.">
              <Input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </Field>
          ) : null}
          {mode === "note" ? (
            <Field label="הערה">
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} autoComplete="off" />
            </Field>
          ) : null}
          {mode === "cancel" ? <p className="text-ink-muted">שיק מבוטל נשאר ברשימת המבוטלים ולא נספר בחוב לספק. אפשר להחזיר אותו משם.</p> : null}
          {error ? <Notice tone="danger">{error}</Notice> : null}
        </div>
      </Dialog>
    </>
  );
}

/** כפתור וטופס להוספת שיק ידני. */
export function AddCheck({ suppliers, today }: { suppliers: SupplierOption[]; today: string }) {
  const [open, setOpen] = useState(false);
  const [supplier, setSupplier] = useState("");
  const [partyName, setPartyName] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState(today);
  const [checkNumber, setCheckNumber] = useState("");
  const [bankName, setBankName] = useState("");
  const [notes, setNotes] = useState("");
  const { run, pending, error, clearError } = useAction();

  function close() {
    setOpen(false);
    clearError();
  }

  function submit() {
    run(
      () =>
        addManualCheck({
          supplierId: supplier === "" || supplier === "other" ? null : Number(supplier),
          partyName: supplier === "other" ? partyName : "",
          amount,
          dueDate,
          checkNumber,
          bankName,
          notes,
        }),
      {
        done: "השיק נוסף",
        onDone: () => {
          setAmount("");
          setCheckNumber("");
          setNotes("");
          setOpen(false);
        },
      },
    );
  }

  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>
        הוספת שיק
      </Button>
      <Dialog
        open={open}
        onClose={close}
        title="הוספת שיק"
        description="שיק שנכתב ביד ולא יגיע מקומקס. ייבוא מקומקס לא נוגע בו."
        footer={
          <>
            <Button onClick={close}>ביטול</Button>
            <Button variant="primary" loading={pending} onClick={submit}>
              הוספת שיק
            </Button>
          </>
        }
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Field label="למי השיק">
            <Select value={supplier} onChange={(e) => setSupplier(e.target.value)} required>
              <option value="" disabled>
                בחירת ספק
              </option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
              <option value="other">מישהו שאינו ברשימת הספקים</option>
            </Select>
          </Field>
          {supplier === "other" ? (
            <Field label="שם המוטב" hint="שיק בלי ספק מקושר לא נספר ביתרה של אף ספק.">
              <Input value={partyName} onChange={(e) => setPartyName(e.target.value)} maxLength={200} autoComplete="off" />
            </Field>
          ) : null}
          <Field label="סכום בשקלים">
            <Input numeric required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" autoComplete="off" />
          </Field>
          <Field label="תאריך פירעון">
            <Input type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
          <Field label="מספר שיק">
            <Input numeric inputMode="numeric" required value={checkNumber} onChange={(e) => setCheckNumber(e.target.value)} maxLength={40} autoComplete="off" />
          </Field>
          <Field label="בנק" hint="לא חובה.">
            <Input value={bankName} onChange={(e) => setBankName(e.target.value)} maxLength={200} autoComplete="off" />
          </Field>
          <Field label="הערה" hint="לא חובה.">
            <Input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={200} autoComplete="off" />
          </Field>
          {error ? <Notice tone="danger">{error}</Notice> : null}
          <button type="submit" hidden />
        </form>
      </Dialog>
    </>
  );
}
