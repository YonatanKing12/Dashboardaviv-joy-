"use client";

import { useState, type FormEvent } from "react";
import { Button, ButtonLink, Field, Input, Select } from "@/ui";
import { JOB_ROLES } from "../domain/employees";
import type { JobRole } from "../types";
import { CheckRow, FormError, parseId, useSave, type Option, type SaveAction } from "./form-parts";

type EmployeeFormProps = {
  employee?: { id: number; fullName: string; jobRole: JobRole; storeId: number | null; isActive: boolean; fromComax: boolean };
  stores: Option[];
  action: SaveAction;
  backHref: string;
};

export function EmployeeForm({ employee, stores, action, backHref }: EmployeeFormProps) {
  const isNew = !employee;
  const [fullName, setFullName] = useState(employee?.fullName ?? "");
  const [jobRole, setJobRole] = useState<JobRole>(employee?.jobRole ?? "other");
  const [storeId, setStoreId] = useState<number | null>(employee?.storeId ?? null);
  const [isActive, setIsActive] = useState(employee?.isActive ?? true);
  const { pending, error, save } = useSave(action, { done: isNew ? "העובד נוסף" : "נשמר", backHref });
  const nameLocked = employee?.fromComax ?? false;

  function submit(event: FormEvent) {
    event.preventDefault();
    save({ employeeId: employee?.id ?? null, fullName, jobRole, storeId, isActive });
  }

  return (
    <form onSubmit={submit} className="flex max-w-prose flex-col gap-5" noValidate>
      <Field label="שם מלא" hint={nameLocked ? "השם מגיע מקומקס. כדי לשנות אותו, משנים בקומקס." : undefined}>
        <Input
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          disabled={nameLocked}
          autoComplete="off"
          maxLength={80}
          required
        />
      </Field>

      <Field label="תפקיד בעבודה" hint="תיוג בלבד. מה שהוא רואה במערכת נקבע במסך המשתמשים.">
        <Select value={jobRole} onChange={(e) => setJobRole(e.target.value as JobRole)}>
          {JOB_ROLES.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </Select>
      </Field>

      <Field label="סניף">
        <Select value={storeId ?? ""} onChange={(e) => setStoreId(parseId(e.target.value))}>
          <option value="">בלי סניף קבוע</option>
          {stores.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </Select>
      </Field>

      <CheckRow
        label="עובד פעיל"
        hint="עובד שעזב מסמנים כלא פעיל. הוא נשאר בהיסטוריה ולא מופיע ברשימות בחירה."
        checked={isActive}
        onChange={setIsActive}
      />

      <FormError message={error} />

      <div className="flex flex-col gap-3 sm:flex-row">
        <Button type="submit" variant="primary" loading={pending}>
          {isNew ? "הוספת העובד" : "שמירה"}
        </Button>
        <ButtonLink href={backHref} variant="ghost">
          ביטול
        </ButtonLink>
      </div>
    </form>
  );
}
