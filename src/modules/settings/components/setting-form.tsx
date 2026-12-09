"use client";

import { useState, type FormEvent } from "react";
import { Button, Field, Input, Select } from "@/ui";
import { FormError, useSave, type SaveAction } from "./form-parts";

type SettingFormProps = {
  setting: { key: string; label: string; type: "number" | "text" | "boolean"; value: string; unit: string | null; hint?: string };
  action: SaveAction;
};

/** הגדרה אחת: שדה אחד וכפתור שמירה. */
export function SettingForm({ setting, action }: SettingFormProps) {
  const [value, setValue] = useState(setting.value);
  const { pending, error, save } = useSave(action, { done: "נשמר" });
  const changed = value !== setting.value;
  const label = setting.unit ? `${setting.label} (${setting.unit})` : setting.label;

  function submit(event: FormEvent) {
    event.preventDefault();
    save({ key: setting.key, value: setting.type === "boolean" ? value === "true" : value });
  }

  return (
    <form onSubmit={submit} className="flex max-w-prose flex-col gap-3 py-4" noValidate>
      <div className="flex items-end gap-3">
        <Field label={label} hint={setting.hint} className="min-w-0 flex-1">
          {setting.type === "boolean" ? (
            <Select value={value} onChange={(e) => setValue(e.target.value)}>
              <option value="true">כן</option>
              <option value="false">לא</option>
            </Select>
          ) : (
            <Input numeric={setting.type === "number"} value={value} onChange={(e) => setValue(e.target.value)} />
          )}
        </Field>
        <Button type="submit" variant={changed ? "primary" : "secondary"} disabled={!changed} loading={pending} className={setting.hint ? "mb-[1.625rem]" : undefined}>
          שמירה
        </Button>
      </div>
      <FormError message={error} />
    </form>
  );
}
