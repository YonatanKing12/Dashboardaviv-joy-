"use client";

import { useState } from "react";
import { Button, Dialog, Field, Input, Select } from "@/ui";
import { addLedgerEntry, deleteLedgerEntry } from "../actions";
import { Notice } from "./parts";
import { useAction } from "./use-action";

const KINDS = [
  { value: "bank_transfer", label: "העברה בנקאית" },
  { value: "cash", label: "מזומן" },
  { value: "credit_card", label: "כרטיס אשראי" },
  { value: "credit_note", label: "זיכוי מהספק" },
  { value: "opening_balance", label: "יתרת פתיחה" },
] as const;
type Kind = (typeof KINDS)[number]["value"];

/** כפתור וטופס להוספת תנועה ידנית לכרטסת של ספק. */
export function AddLedgerEntry({ supplierId, supplierName, today }: { supplierId: number; supplierName: string; today: string }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("bank_transfer");
  const [weOwe, setWeOwe] = useState(true);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [ref, setRef] = useState("");
  const { run, pending, error, clearError } = useAction();

  function close() {
    setOpen(false);
    clearError();
  }

  function submit() {
    run(() => addLedgerEntry({ supplierId, kind, weOwe, amount, date, note, ref }), {
      done: "התנועה נוספה",
      onDone: () => {
        setAmount("");
        setNote("");
        setRef("");
        setOpen(false);
      },
    });
  }

  const effect =
    kind === "opening_balance"
      ? weOwe
        ? "מגדיל את החוב לספק."
        : "מקטין את החוב לספק."
      : "מקטין את החוב לספק בסכום הזה.";

  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}>
        הוספת תנועה
      </Button>
      <Dialog
        open={open}
        onClose={close}
        title="הוספת תנועה"
        description={supplierName}
        footer={
          <>
            <Button onClick={close}>ביטול</Button>
            <Button variant="primary" loading={pending} onClick={submit}>
              הוספת תנועה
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
          <Field label="מה קרה">
            <Select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
              {KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </Select>
          </Field>
          {kind === "opening_balance" ? (
            <Field label="מי חייב למי">
              <Select value={weOwe ? "we" : "they"} onChange={(e) => setWeOwe(e.target.value === "we")}>
                <option value="we">אנחנו חייבים לספק</option>
                <option value="they">הספק חייב לנו</option>
              </Select>
            </Field>
          ) : null}
          <Field label="סכום בשקלים" hint={effect}>
            <Input numeric required value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" autoComplete="off" />
          </Field>
          <Field label="תאריך">
            <Input type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="אסמכתא" hint="לא חובה. מספר העברה או קבלה.">
            <Input value={ref} onChange={(e) => setRef(e.target.value)} maxLength={200} autoComplete="off" />
          </Field>
          <Field label="הערה" hint="לא חובה.">
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} autoComplete="off" />
          </Field>
          {error ? <Notice tone="danger">{error}</Notice> : null}
          <button type="submit" hidden />
        </form>
      </Dialog>
    </>
  );
}

/** מחיקה של תנועה ידנית, עם אישור. */
export function DeleteLedgerEntry({ id, supplierId, title }: { id: string; supplierId: number; title: string }) {
  const [open, setOpen] = useState(false);
  const { run, pending, error, clearError } = useAction();

  function close() {
    setOpen(false);
    clearError();
  }

  return (
    <>
      <Button variant="ghost" size="sm" onClick={() => setOpen(true)} aria-label={`מחיקת התנועה: ${title}`}>
        מחיקה
      </Button>
      <Dialog
        open={open}
        onClose={close}
        title="למחוק את התנועה?"
        description={`${title}. היתרה של הספק תחזור למה שהייתה בלי התנועה הזאת.`}
        footer={
          <>
            <Button onClick={close}>השארת התנועה</Button>
            <Button variant="danger" loading={pending} onClick={() => run(() => deleteLedgerEntry({ id, supplierId }), { done: "התנועה נמחקה", onDone: () => setOpen(false) })}>
              מחיקת התנועה
            </Button>
          </>
        }
      >
        {error ? <Notice tone="danger">{error}</Notice> : <p className="text-sm text-ink-muted">המחיקה נרשמת ביומן.</p>}
      </Dialog>
    </>
  );
}
