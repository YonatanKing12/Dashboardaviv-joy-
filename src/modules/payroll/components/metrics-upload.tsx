"use client";

import { useMemo, useState } from "react";
import { formatNumber } from "@/lib/format";
import { Badge, Button, Field, Input, Select } from "@/ui";
import { importMetrics } from "../actions";
import { matchUpload, parseMetricsTable, type UploadTarget } from "../domain/metrics-upload";
import { monthLabel } from "../domain/rules";
import type { UploadScreen } from "../types";
import { useAction } from "./use-action";

const CONTROL =
  "block w-full rounded-md border border-line-strong bg-surface p-3.5 text-sm text-ink placeholder:text-ink-faint focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/25";

/**
 * העלאה ידנית של מדדים: מדביקים טבלה מגיליון, רואים בדיוק מה ייכנס, ורק אז שומרים.
 * השמירה נחסמת כל עוד יש שגיאה או מזהה שלא נמצא לו עובד או סניף.
 */
export function MetricsUpload({ screen, initialText = "" }: { screen: UploadScreen & { period: NonNullable<UploadScreen["period"]> }; initialText?: string }) {
  const [target, setTarget] = useState<UploadTarget>("employee");
  const [text, setText] = useState(initialText);
  const [dataTo, setDataTo] = useState(screen.period.dataTo ?? "");
  const save = useAction("המדדים נשמרו");

  const labelOf = useMemo(() => new Map(screen.metricDefs.map((d) => [d.key, d.label])), [screen.metricDefs]);
  const preview = useMemo(() => {
    if (text.trim() === "") return null;
    const parsed = parseMetricsTable(text, screen.metricDefs, target);
    const matched = matchUpload(parsed, target === "employee" ? screen.employees : screen.stores);
    return { parsed, matched };
  }, [text, target, screen]);

  const blocked = !preview || preview.parsed.errors.length > 0 || preview.matched.unknownCodes.length > 0 || preview.matched.matched.length === 0;
  const monthKey = screen.period.month.slice(0, 7);
  const example = target === "employee" ? "מספר סוכן\tמחזור\tאביזרים\tשעות 100%" : "קוד מחסן\tמחזור מכשירים\tאביזרים";

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 md:max-w-prose md:grid-cols-2">
        <Field label="של מי המדדים">
          <Select value={target} onChange={(e) => setTarget(e.target.value as UploadTarget)}>
            <option value="employee">עובדים (לפי מספר סוכן בקומקס)</option>
            <option value="store">סניפים (לפי קוד מחסן בקומקס)</option>
          </Select>
        </Field>
        <Field label="הנתונים מעודכנים עד" hint="לפי התאריך מחושב הצפי לסוף החודש.">
          <Input
            type="date"
            value={dataTo}
            min={`${monthKey}-01`}
            max={`${monthKey}-${String(screen.period.daysInMonth).padStart(2, "0")}`}
            onChange={(e) => setDataTo(e.target.value)}
          />
        </Field>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="metrics-text" className="text-sm font-medium text-ink">
          הדביקו כאן את הטבלה מהגיליון
        </label>
        <textarea
          id="metrics-text"
          dir="rtl"
          rows={7}
          className={CONTROL}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={example}
        />
        <p className="text-xs text-ink-muted">
          שורה ראשונה: כותרות. העמודה הראשונה היא המזהה, וכל עמודה אחרת היא מדד בשמו (למשל ״מחזור״). תא ריק לא משנה את מה שכבר שמור.
        </p>
      </div>

      {preview ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-bold text-ink">מה ייכנס ל{monthLabel(screen.period.month)}</h2>

          {preview.parsed.errors.length > 0 || preview.matched.unknownCodes.length > 0 ? (
            <ul role="alert" className="flex flex-col gap-1 rounded-md bg-danger-soft px-3.5 py-3 text-sm text-danger">
              {preview.parsed.errors.map((message) => (
                <li key={message}>{message}</li>
              ))}
              {preview.matched.unknownCodes.length > 0 ? (
                <li>
                  לא נמצא {target === "employee" ? "עובד" : "סניף"} עם המזהה: <span className="num">{preview.matched.unknownCodes.join(", ")}</span>
                </li>
              ) : null}
              <li className="font-medium">שום דבר לא יישמר עד שהטבלה תתוקן.</li>
            </ul>
          ) : null}

          {preview.matched.matched.length > 0 ? (
            <ul className="divide-y divide-line">
              {preview.matched.matched.map((row) => (
                <li key={row.id} className="flex flex-col gap-1 py-2.5">
                  <p className="flex flex-wrap items-center gap-2 font-medium text-ink">
                    <span className="break-words">{row.name}</span>
                    <Badge>
                      <span className="num">{row.code}</span>
                    </Badge>
                  </p>
                  <p className="flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-ink-muted">
                    {Object.keys(row.values).length === 0 ? "אין ערכים בשורה הזאת" : null}
                    {Object.entries(row.values).map(([key, value]) => (
                      <span key={key} className="whitespace-nowrap">
                        {labelOf.get(key) ?? key}: <bdi className="num text-ink">{formatNumber(value, { digits: Number.isInteger(value) ? 0 : 2 })}</bdi>
                      </span>
                    ))}
                  </p>
                </li>
              ))}
            </ul>
          ) : null}

          {save.error ? (
            <p role="alert" className="rounded-md bg-danger-soft px-3.5 py-2.5 text-sm text-danger">
              {save.error}
            </p>
          ) : null}
          <div>
            <Button
              variant="primary"
              disabled={blocked}
              loading={save.pending}
              onClick={() =>
                save.run(
                  () =>
                    importMetrics({
                      periodId: screen.period.id,
                      target,
                      dataTo,
                      rows: preview.matched.matched.map((row) => ({ id: row.id, values: row.values })),
                    }),
                  () => setText(""),
                )
              }
            >
              שמירת המדדים
            </Button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
