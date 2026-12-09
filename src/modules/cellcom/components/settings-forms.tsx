"use client";

import { useState, useTransition } from "react";
import { Button, Field, Input, Select, useToast } from "@/ui";
import {
  addModels,
  deleteAlias,
  deleteCommissionRate,
  saveCommissionRate,
  setDistributor,
  updateModel,
} from "../actions";
import type { ActionResult, Named } from "../types";

/** מריץ פעולת שרת, מציג הודעה, ומחזיר אם הצליחה. */
function useAction() {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();
  function run(action: () => Promise<ActionResult>, done: string, after?: () => void) {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        toast({ title: done, tone: "positive" });
        after?.();
      } else setError(result.message);
    });
  }
  return { pending, error, run, clearError: () => setError(null) };
}

/** תעריף עמלה חדש: ממתי, וכמה ליחידה. */
export function RateForm({ today }: { today: string }) {
  const [validFrom, setValidFrom] = useState(today);
  const [amount, setAmount] = useState("");
  const { pending, error, run } = useAction();
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        run(() => saveCommissionRate({ validFrom, amount }), "התעריף נשמר", () => setAmount(""));
      }}
    >
      <div className="grid grid-cols-2 items-end gap-3 md:flex">
        <Field label="עמלה ליחידה, בשקלים" className="md:w-48">
          <Input numeric value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="חל מתאריך" className="md:w-48">
          <Input type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
        </Field>
        <Button type="submit" variant="primary" loading={pending} disabled={amount.trim() === ""} className="col-span-2">
          שמירת תעריף
        </Button>
      </div>
      {error ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
    </form>
  );
}

export function DeleteRateButton({ validFrom }: { validFrom: string }) {
  const { pending, error, run } = useAction();
  return (
    <span className="flex flex-col items-end">
      <Button size="sm" variant="ghost" loading={pending} onClick={() => run(() => deleteCommissionRate({ validFrom }), "התעריף נמחק")}>
        מחיקה
      </Button>
      {error ? <span className="text-xs text-danger">{error}</span> : null}
    </span>
  );
}

/** הוספת דגמים: שורה לכל דגם. */
export function AddModelsForm() {
  const [lines, setLines] = useState("");
  const { pending, error, run } = useAction();
  return (
    <form
      className="flex max-w-prose flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        run(() => addModels({ lines }), "הדגמים נשמרו", () => setLines(""));
      }}
    >
      <Field
        label="דגמים להוספה"
        hint="דגם בכל שורה, עם נפח וצבע: iPhone 17 256 — Black. אפשר להוסיף מחיר אחרי פסיק."
        error={error}
      >
        <textarea
          value={lines}
          onChange={(e) => setLines(e.target.value)}
          rows={4}
          dir="auto"
          className="block w-full rounded-md border border-line-strong bg-surface px-3.5 py-2.5 text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25"
        />
      </Field>
      <Button type="submit" variant="primary" loading={pending} disabled={lines.trim() === ""} className="self-start">
        הוספת הדגמים
      </Button>
    </form>
  );
}

/** הצגה או הסתרה של דגם בטופס הסוכנים. */
export function ModelActiveToggle({ modelKey, label, isActive }: { modelKey: string; label: string; isActive: boolean }) {
  const { pending, error, run } = useAction();
  return (
    <span className="flex flex-col items-end">
      <Button
        size="sm"
        variant="ghost"
        loading={pending}
        aria-label={`${isActive ? "הסתרת" : "החזרת"} ${label}`}
        onClick={() => run(() => updateModel({ key: modelKey, isActive: !isActive }), isActive ? "הדגם הוסתר מהטופס" : "הדגם חזר לטופס")}
      >
        {isActive ? "הסתרה" : "החזרה לטופס"}
      </Button>
      {error ? <span className="text-xs text-danger">{error}</span> : null}
    </span>
  );
}

export function DeleteAliasButton({ aliasKey }: { aliasKey: string }) {
  const { pending, error, run } = useAction();
  return (
    <span className="flex flex-col items-end">
      <Button size="sm" variant="ghost" loading={pending} onClick={() => run(() => deleteAlias({ aliasKey }), "השיוך נמחק")}>
        מחיקה
      </Button>
      {error ? <span className="text-xs text-danger">{error}</span> : null}
    </span>
  );
}

/** בחירת הספק שמזכה על מכירות סלקום. */
export function DistributorForm({ suppliers, current }: { suppliers: Named[]; current: number | null }) {
  const [value, setValue] = useState(current === null ? "" : String(current));
  const { pending, error, run } = useAction();
  const changed = value !== (current === null ? "" : String(current));
  return (
    <form
      className="flex max-w-prose flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        run(() => setDistributor({ supplierId: value === "" ? null : Number(value) }), "המפיץ נשמר");
      }}
    >
      <div className="flex items-end gap-3">
        <Field label="הספק שמזכה על מכירות סלקום" error={error} className="min-w-0 flex-1">
          <Select value={value} onChange={(e) => setValue(e.target.value)}>
            <option value="">לא נבחר</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Button type="submit" loading={pending} disabled={!changed}>
          שמירה
        </Button>
      </div>
    </form>
  );
}
