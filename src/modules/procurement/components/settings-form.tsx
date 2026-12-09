"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, Field, Input, Select, useToast } from "@/ui";
import { saveProcurementSettings } from "../actions";
import type { SettingsData } from "../types";

/** הגדרות הרכש. בעלים משנה; קניינית רואה בלבד. */
export function SettingsForm({ data }: { data: SettingsData }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(data.fields.map((field) => [field.key, String(field.value)])));

  const changed = data.fields.filter((field) => field.isMissing || values[field.key] !== String(field.value));

  function save() {
    start(async () => {
      const result = await saveProcurementSettings({
        values: changed.map((field) => ({ key: field.key, value: Number(values[field.key]) })),
      });
      if (!result.ok) {
        toast({ title: "ההגדרות לא נשמרו", description: result.message, tone: "danger" });
        return;
      }
      toast({ title: "ההגדרות נשמרו", tone: "positive" });
      router.refresh();
    });
  }

  return (
    <form
      className="flex max-w-md flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      {data.canEdit ? null : <p className="text-sm text-ink-muted">רק בעלים יכול לשנות את ההגדרות. כאן אפשר לראות לפי מה ההצעות מחושבות.</p>}
      {data.fields.map((field) => {
        const hint = [field.unit, field.isMissing ? "חסר במסד. מוצג הערך הרגיל, ושמירה תיצור אותו." : null].filter(Boolean).join(". ");
        return (
          <Field key={field.key} label={field.label} hint={hint}>
            {field.options ? (
              <Select
                value={values[field.key]}
                disabled={!data.canEdit}
                onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
              >
                {field.options.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </Select>
            ) : (
              <Input
                numeric
                inputMode="numeric"
                type="number"
                min={field.min}
                max={field.max}
                step={1}
                required
                disabled={!data.canEdit}
                value={values[field.key]}
                onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
              />
            )}
          </Field>
        );
      })}
      {data.canEdit ? (
        <Button type="submit" variant="primary" loading={pending} disabled={changed.length === 0} className="self-start">
          שמירת ההגדרות
        </Button>
      ) : null}
    </form>
  );
}
