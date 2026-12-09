"use client";

import { useState, type FormEvent } from "react";
import { Button, ButtonLink, Field, Input, Select } from "@/ui";
import { clearsStoredDate, dateOrNull, JOB_ROLES } from "../domain/employees";
import type { JobRole } from "../types";
import { CheckRow, FormError, parseId, useSave, type Option, type SaveAction } from "./form-parts";

type EmployeeFormProps = {
  employee?: {
    id: number;
    fullName: string;
    jobRole: JobRole;
    storeId: number | null;
    isActive: boolean;
    hiredOn: string | null;
    leftOn: string | null;
    fromComax: boolean;
  };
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
  const storedHiredOn = employee?.hiredOn ?? null;
  const storedLeftOn = employee?.leftOn ?? null;
  const [hiredOn, setHiredOn] = useState(storedHiredOn ?? "");
  const [leftOn, setLeftOn] = useState(storedLeftOn ?? "");
  const [dateError, setDateError] = useState<string | null>(null);
  const { pending, error, save } = useSave(action, { done: isNew ? "העובד נוסף" : "נשמר", backHref });
  const nameLocked = employee?.fromComax ?? false;
  // תאריך שכבר שמור אפשר לשנות ולא למחוק: המסד משאיר את הקיים כשהשדה ריק.
  const KEEP_HINT = "אפשר לשנות את התאריך. אי אפשר למחוק תאריך שכבר נשמר.";
  function submit(event: FormEvent) {
    event.preventDefault();
    if (clearsStoredDate(storedHiredOn, dateOrNull(hiredOn)) || clearsStoredDate(storedLeftOn, dateOrNull(leftOn))) {
      setDateError("אי אפשר למחוק תאריך שכבר נשמר. אפשר לשנות אותו לתאריך אחר, או להשאיר אותו כמו שהוא.");
      return;
    }
    setDateError(null);
    save({ employeeId: employee?.id ?? null, fullName, jobRole, storeId, isActive, hiredOn: dateOrNull(hiredOn), leftOn: dateOrNull(leftOn) });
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

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="תחילת העבודה" hint={storedHiredOn ? KEEP_HINT : "לא חובה."}>
          <Input type="date" value={hiredOn} onChange={(e) => setHiredOn(e.target.value)} required={storedHiredOn !== null} />
        </Field>
        <Field label="סיום העבודה" hint={storedLeftOn ? KEEP_HINT : "רק למי שעזב. לא חובה."}>
          <Input type="date" value={leftOn} min={hiredOn || undefined} onChange={(e) => setLeftOn(e.target.value)} required={storedLeftOn !== null} />
        </Field>
      </div>
      <CheckRow
        label="עובד פעיל"
        hint="עובד שעזב מסמנים כלא פעיל. הוא נשאר בהיסטוריה ולא מופיע ברשימות בחירה."
        checked={isActive}
        onChange={setIsActive}
      />

      <FormError message={dateError ?? error} />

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
