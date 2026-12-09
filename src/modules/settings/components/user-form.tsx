"use client";

import { useState, type FormEvent } from "react";
import { requiresMfa, ROLE_LABELS, ROLES, type Role } from "@/lib/auth/roles";
import { Button, ButtonLink, Dialog, Field, Input, Select } from "@/ui";
import { mfaNote, roleNeedsEmployee, roleNeedsStore } from "../domain/users";
import { FormError, parseId, useSave, type Option, type SaveAction } from "./form-parts";

const ROLE_HINTS: Record<Role, string> = {
  owner: "רואה ומשנה הכול, כולל משתמשים, שכר וכספים.",
  manager: "רואה את הסניף שלו בלבד. בלי כספים ובלי שכר של אחרים.",
  buyer: "רכש, מחסנים וקליטות. בלי כספים ובלי שכר.",
  agent: "רואה רק את האזור האישי שלו.",
};

type UserFormProps = {
  /** המשתמש שעורכים. בלי זה הטופס נותן גישה לחשבון חדש. */
  user?: { userId: string; displayName: string; role: Role; storeId: number | null; employeeId: number | null; isActive: boolean };
  /** חשבונות שממתינים לאישור. null: הרשימה לא נטענה, ומדביקים מזהה ביד. */
  pending?: Array<{ id: string; label: string }> | null;
  /** האם המשתמש הפעיל אימות דו-שלבי בפועל. null: לא ידוע (או חשבון חדש). */
  mfaVerified?: boolean | null;
  stores: Option[];
  employees: Option[];
  /** המשתמש עורך את עצמו: התפקיד נעול. */
  isSelf?: boolean;
  action: SaveAction;
  backHref: string;
};

export function UserForm({ user, pending = null, mfaVerified = null, stores, employees, isSelf = false, action, backHref }: UserFormProps) {
  const isNew = !user;
  const [accountId, setAccountId] = useState(pending?.[0]?.id ?? "");
  const [displayName, setDisplayName] = useState(user?.displayName ?? "");
  const [role, setRole] = useState<Role>(user?.role ?? "agent");
  const [storeId, setStoreId] = useState<number | null>(user?.storeId ?? null);
  const [employeeId, setEmployeeId] = useState<number | null>(user?.employeeId ?? null);
  const { pending: saving, error, save } = useSave(action, { done: isNew ? "הגישה ניתנה" : "נשמר", backHref });

  function submit(event: FormEvent) {
    event.preventDefault();
    const fields = { displayName, role, storeId: roleNeedsStore(role) ? storeId : null, employeeId };
    save(isNew ? { accountId: accountId.trim(), ...fields } : { userId: user.userId, ...fields, isActive: user.isActive });
  }

  return (
    <form onSubmit={submit} className="flex max-w-prose flex-col gap-5" noValidate>
      {isNew ? (
        pending && pending.length > 0 ? (
          <Field label="החשבון" hint="מי שנרשם ועוד לא קיבל גישה.">
            <Select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              {pending.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <Field label="מזהה החשבון" hint="36 תווים, כפי שהוא מופיע ברשימת המשתמשים של מערכת הכניסה. נדרש רק כי רשימת הממתינים לא נטענה.">
            <Input
              dir="ltr"
              className="num text-sm"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              required
            />
          </Field>
        )
      ) : null}

      <Field label="שם מלא" hint="כך הוא יופיע במערכת וביומן.">
        <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="off" maxLength={80} required />
      </Field>

      <Field label="תפקיד" hint={isSelf ? "אי אפשר לשנות את התפקיד של עצמך." : ROLE_HINTS[role]}>
        <Select value={role} onChange={(e) => setRole(e.target.value as Role)} disabled={isSelf}>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </Select>
      </Field>

      {roleNeedsStore(role) ? (
        <Field label="סניף" hint="הוא יראה רק את הנתונים של הסניף הזה.">
          <Select value={storeId ?? ""} onChange={(e) => setStoreId(parseId(e.target.value))}>
            <option value="">בחר סניף</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}

      <Field
        label={roleNeedsEmployee(role) ? "העובד שמאחורי המשתמש" : "העובד שמאחורי המשתמש, אם יש"}
        hint={
          roleNeedsEmployee(role)
            ? "חובה לסוכן: לפי זה הוא רואה את המכירות והשכר של עצמו."
            : "מקשר את המשתמש לרשומת העובד שלו מקומקס."
        }
      >
        <Select value={employeeId ?? ""} onChange={(e) => setEmployeeId(parseId(e.target.value))}>
          <option value="">בלי קישור לעובד</option>
          {employees.map((e) => (
            <option key={e.id} value={e.id} disabled={e.disabled}>
              {e.note ? `${e.label} (${e.note})` : e.label}
            </option>
          ))}
        </Select>
      </Field>

      <p className="text-sm text-ink-muted">
        <span className="font-medium text-ink">אימות דו-שלבי: </span>
        {mfaNote(requiresMfa(role), mfaVerified)}
      </p>

      <FormError message={error} />

      <div className="flex flex-col gap-3 sm:flex-row">
        <Button type="submit" variant="primary" loading={saving}>
          {isNew ? "מתן גישה" : "שמירה"}
        </Button>
        <ButtonLink href={backHref} variant="ghost">
          ביטול
        </ButtonLink>
      </div>
    </form>
  );
}

type UserStatusProps = {
  user: { userId: string; displayName: string; role: Role; storeId: number | null; employeeId: number | null; isActive: boolean };
  isSelf: boolean;
  action: SaveAction;
  backHref: string;
};

/** השבתה והפעלה מחדש. נפרד מהטופס, עם אישור, כי זו הפעולה שחוסמת אדם מהמערכת. */
export function UserStatus({ user, isSelf, action, backHref }: UserStatusProps) {
  const [open, setOpen] = useState(false);
  const next = !user.isActive;
  const { pending, error, save } = useSave(action, { done: next ? "המשתמש הופעל" : "המשתמש הושבת", backHref });

  const run = () => save({ ...user, isActive: next }, () => setOpen(false));

  if (!user.isActive) {
    return (
      <div className="flex max-w-prose flex-col gap-3">
        <p className="text-ink-muted">המשתמש מושבת ולא יכול להיכנס. ההיסטוריה שלו נשמרת.</p>
        <FormError message={error} />
        <Button onClick={run} loading={pending} className="self-start">
          הפעלה מחדש
        </Button>
      </div>
    );
  }

  return (
    <div className="flex max-w-prose flex-col gap-3">
      <p className="text-ink-muted">
        {isSelf
          ? "אי אפשר להשבית את עצמך. בעלים אחר צריך לעשות את זה."
          : "משתמש מושבת לא יכול להיכנס ולא רואה שום נתון. אפשר להפעיל אותו מחדש בכל רגע."}
      </p>
      {isSelf ? null : (
        <Button variant="danger-quiet" onClick={() => setOpen(true)} className="self-start">
          השבתת המשתמש
        </Button>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`להשבית את ${user.displayName}?`}
        description="הכניסה שלו תיחסם מיד. הנתונים שהקליד וההיסטוריה ביומן נשארים."
        footer={
          <>
            <Button variant="danger" onClick={run} loading={pending}>
              השבתה
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              ביטול
            </Button>
          </>
        }
      >
        <FormError message={error} />
      </Dialog>
    </div>
  );
}
