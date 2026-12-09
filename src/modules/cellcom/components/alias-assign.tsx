"use client";

import { useState, useTransition } from "react";
import { formatNumber } from "@/lib/format";
import { Button, Select, useToast } from "@/ui";
import { assignAlias } from "../actions";

type Props = {
  itemName: string;
  qty: number;
  models: Array<{ key: string; label: string }>;
};

/** שורה אחת של פריט מהקובץ שלא זוהה: בוחרים לאיזה דגם הוא שייך, והמערכת זוכרת לפעם הבאה. */
export function AliasAssign({ itemName, qty, models }: Props) {
  const [modelKey, setModelKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { toast } = useToast();

  function save() {
    startTransition(async () => {
      const result = await assignAlias({ itemName, modelKey });
      if (result.ok) toast({ title: "השיוך נשמר", description: itemName, tone: "positive" });
      else setError(result.message);
    });
  }

  return (
    <li className="flex flex-col gap-2 border-b border-line py-3 last:border-b-0 md:flex-row md:items-center md:gap-4">
      <div className="min-w-0 flex-1">
        <p className="break-words font-medium text-ink">{itemName}</p>
        <p className="text-sm text-ink-muted">
          <span className="num">{formatNumber(qty)}</span> יחידות בקובץ
        </p>
        {error ? (
          <p role="alert" className="text-xs font-medium text-danger">
            {error}
          </p>
        ) : null}
      </div>
      <div className="flex items-center gap-2 md:w-96">
        <div className="min-w-0 flex-1">
          <Select
            aria-label={`הדגם של ${itemName}`}
            value={modelKey}
            onChange={(e) => {
              setModelKey(e.target.value);
              setError(null);
            }}
          >
            <option value="">איזה דגם זה?</option>
            {models.map((m) => (
              <option key={m.key} value={m.key}>
                {m.label}
              </option>
            ))}
          </Select>
        </div>
        <Button onClick={save} loading={pending} disabled={!modelKey}>
          שיוך
        </Button>
      </div>
    </li>
  );
}
