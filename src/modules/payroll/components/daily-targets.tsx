"use client";

import { useState } from "react";
import { formatDate } from "@/lib/format";
import { Button, Dialog, EmptyState, Field, Input, Select } from "@/ui";
import { deleteDailyTarget, saveDailyTarget } from "../actions";
import type { TargetsScreen } from "../types";
import { formatMetric } from "./display";
import { useAction } from "@/lib/use-action";

/** יעדים יומיים: קביעת יעד (לסניף או לעובד) ורשימת היעדים, מקובצת לפי יום. */
export function DailyTargets({ screen }: { screen: Omit<TargetsScreen, "page" | "hasMore"> }) {
  const [open, setOpen] = useState(false);
  const [storeId, setStoreId] = useState(screen.stores[0]?.id ?? 0);
  const [date, setDate] = useState(screen.today);
  const [employeeId, setEmployeeId] = useState("");
  const [metricKey, setMetricKey] = useState(screen.metrics[0]?.key ?? "");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const save = useAction("היעד נשמר");
  const remove = useAction("היעד נמחק");

  const storeEmployees = screen.employees.filter((e) => e.storeId === storeId);
  const metric = screen.metrics.find((m) => m.key === metricKey);
  const storeName = (id: number) => screen.stores.find((s) => s.id === id)?.name ?? null;
  const days = [...new Set(screen.targets.map((t) => t.date))];

  function close() {
    setOpen(false);
    save.clearError();
  }

  if (screen.stores.length === 0) {
    return (
      <EmptyState title="אין סניף לקבוע לו יעדים">
        <p>המשתמש שלך לא משויך לסניף מכירות. פנו לבעלים כדי לשייך אותך לסניף.</p>
      </EmptyState>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Button variant="primary" onClick={() => setOpen(true)}>
          יעד יומי חדש
        </Button>
      </div>

      {screen.targets.length === 0 ? (
        <EmptyState title="עוד לא נקבעו יעדים יומיים">
          <p>יעד יומי הוא מספר אחד ליום: למשל מחזור לסניף, או מגני מסך לעובד. העובדים רואים אותו באזור האישי שלהם באותו יום.</p>
        </EmptyState>
      ) : (
        days.map((day) => (
          <section key={day} className="flex flex-col">
            <h3 className="text-sm font-medium text-ink-muted">
              {day === screen.today ? "היום, " : ""}
              {formatDate(day)}
            </h3>
            <ul className="divide-y divide-line">
              {screen.targets
                .filter((t) => t.date === day)
                .map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-ink">
                        {t.metricLabel}:{" "}
                        <span className="num font-medium">
                          <bdi>{formatMetric(t.value, t.unit)}</bdi>
                        </span>
                      </p>
                      <p className="text-sm break-words text-ink-muted">
                        {t.employeeId === null ? "כל הסניף" : (t.employeeName ?? "עובד")}
                        {screen.canEditAllStores && storeName(t.storeId) ? `, ${storeName(t.storeId)}` : ""}
                        {t.note ? `. ${t.note}` : ""}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={remove.pending}
                      aria-label={`מחיקת היעד ${t.metricLabel} של ${formatDate(t.date)}`}
                      onClick={() => remove.run(() => deleteDailyTarget({ targetId: t.id }))}
                    >
                      מחיקה
                    </Button>
                  </li>
                ))}
            </ul>
          </section>
        ))
      )}
      {remove.error ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {remove.error}
        </p>
      ) : null}

      <Dialog
        open={open}
        onClose={close}
        title="יעד יומי חדש"
        description="יעד שכבר קיים לאותו יום, עובד ומדד יוחלף."
        footer={
          <Button
            variant="primary"
            loading={save.pending}
            disabled={value === "" || metricKey === ""}
            onClick={() =>
              save.run(
                () => saveDailyTarget({ storeId, date, employeeId: employeeId === "" ? null : employeeId, metricKey, value, note }),
                {
                  onDone: () => {
                    setValue("");
                    setNote("");
                    close();
                  },
                },
              )
            }
          >
            שמירת היעד
          </Button>
        }
      >
        <div className="flex flex-col gap-4">
          {screen.stores.length > 1 ? (
            <Field label="סניף">
              <Select
                value={storeId}
                onChange={(e) => {
                  setStoreId(Number(e.target.value));
                  setEmployeeId("");
                }}
              >
                {screen.stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field label="תאריך">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="למי">
            <Select value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">כל הסניף</option>
              {storeEmployees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="מה מודדים">
            <Select value={metricKey} onChange={(e) => setMetricKey(e.target.value)}>
              {screen.metrics.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={metric?.unit === "nis" ? "היעד בשקלים" : "היעד ביחידות"}>
            <Input numeric inputMode={metric?.unit === "nis" ? "decimal" : "numeric"} value={value} onChange={(e) => setValue(e.target.value)} />
          </Field>
          <Field label="הערה (לא חובה)" error={save.error}>
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
          </Field>
        </div>
      </Dialog>
    </div>
  );
}
