"use client";

import { useState } from "react";
import { formatDate } from "@/lib/format";
import { useAction } from "@/lib/use-action";
import { Button, Notice } from "@/ui";
import { setProductExcluded } from "../actions";
import type { ExcludedData } from "../types";

/**
 * הפריטים שסומנו "לא להזמין יותר", עם אפשרות להחזיר כל אחד מהם להצעות ההזמנה.
 * הסימון עצמו נעשה מתוך הצעת ההזמנה לספק; כאן רק מבטלים אותו.
 */
export function ExcludedList({ data }: { data: ExcludedData }) {
  const { run, pending, error } = useAction("הפריט חזר להצעות ההזמנה");
  const [busyId, setBusyId] = useState<number | null>(null);

  if (data.items.length === 0) {
    return (
      <p className="max-w-prose text-sm text-ink-muted">
        אף פריט לא סומן. מסמנים פריט מתוך הצעת ההזמנה לספק, בלחיצה על הפריט, והוא מפסיק להופיע בהצעות עד שמחזירים אותו מכאן.
      </p>
    );
  }

  return (
    <div className="flex max-w-2xl flex-col gap-3">
      <p className="max-w-prose text-sm text-ink-muted">הפריטים האלה לא מופיעים בהצעות ההזמנה. מלאי שנשאר מהם ממשיך להופיע ברשימת העודפים.</p>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <ul className="flex flex-col">
        {data.items.map((item) => (
          <li key={item.productId} className="flex flex-col gap-3 border-b border-line py-3.5 last:border-b-0 sm:flex-row sm:items-start sm:gap-4">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="break-words font-medium text-ink">{item.name}</p>
              <p className="break-words text-sm text-ink-muted">{item.reason ?? "לא נכתבה סיבה"}</p>
              {item.updatedAt ? (
                <p className="text-xs text-ink-faint">
                  סומן ב-<span className="num">{formatDate(item.updatedAt)}</span>
                </p>
              ) : null}
            </div>
            <Button
              size="sm"
              className="shrink-0 self-start"
              loading={pending && busyId === item.productId}
              disabled={pending}
              aria-label={`להחזיר להצעות ההזמנה: ${item.name}`}
              onClick={() => {
                setBusyId(item.productId);
                run(() => setProductExcluded({ productId: item.productId, exclude: false }));
              }}
            >
              להחזיר להצעות
            </Button>
          </li>
        ))}
      </ul>
      {data.truncated ? <p className="text-sm text-ink-muted">מוצגים הפריטים שסומנו לאחרונה. יש עוד פריטים מסומנים שלא מוצגים כאן.</p> : null}
    </div>
  );
}
