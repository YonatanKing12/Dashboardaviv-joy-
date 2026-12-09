"use client";

import { useState, useTransition } from "react";
import { Button, Field, Input, useToast } from "@/ui";
import { validateSettings, type ReceiptSettings, type SettingsInput } from "../domain/settings";
import type { ActionResult } from "../types";

export type SaveSettingsAction = (input: SettingsInput) => Promise<ActionResult>;

type Props = {
  settings: ReceiptSettings;
  /** רק בעל המערכת משנה הגדרות. מי שאינו רשאי רואה את הערכים בלי אפשרות לערוך. */
  canEdit: boolean;
  saveAction: SaveSettingsAction;
};

const text = (value: number | null) => (value === null ? "" : String(value));
const toNumber = (value: string) => (value.trim() === "" ? Number.NaN : Number(value));

/** ארבעת המספרים שקובעים מתי שורת קליטה מקפיצה התראה. */
export function SettingsForm({ settings, canEdit, saveAction }: Props) {
  const { toast } = useToast();
  const [pending, startTransition] = useTransition();
  const [windowDays, setWindowDays] = useState(text(settings.returnWindowDays));
  const [alertDays, setAlertDays] = useState(text(settings.alertDaysBefore));
  const [minCost, setMinCost] = useState(text(settings.minUnitCost));
  const [minSold, setMinSold] = useState(text(settings.minSoldPct));
  const [error, setError] = useState<string | null>(null);

  function save() {
    const input: SettingsInput = {
      returnWindowDays: toNumber(windowDays),
      alertDaysBefore: toNumber(alertDays),
      minUnitCost: toNumber(minCost),
      minSoldPct: toNumber(minSold),
    };
    if (Object.values(input).some((value) => Number.isNaN(value))) {
      setError("ממלאים מספר בכל אחד מהשדות.");
      return;
    }
    const checked = validateSettings(input);
    if (!checked.ok) {
      setError(checked.message);
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await saveAction(input);
      if (result.ok) toast({ title: "ההגדרות נשמרו", description: "הרשימות מתעדכנות מיד.", tone: "positive" });
      else setError(result.message);
    });
  }

  return (
    <form
      className="flex max-w-prose flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      {canEdit ? null : (
        <p className="rounded-md bg-sunken px-3.5 py-2.5 text-sm text-ink-muted">
          אלה הכללים שלפיהם המערכת מתריעה. רק בעל המערכת יכול לשנות אותם.
        </p>
      )}

      <Field
        label="חלון ההחזרה לספק, בימים"
        hint="נספר מיום הכניסה של כל תעודה. אפשר לשנות תאריך לתעודה אחת ברשימת כל הקליטות."
        error={settings.returnWindowDays === null && windowDays === "" ? "הערך חסר במסד" : null}
      >
        <Input numeric inputMode="numeric" disabled={!canEdit} value={windowDays} onChange={(e) => setWindowDays(e.target.value)} className="max-w-32" />
      </Field>

      <Field
        label="כמה ימים לפני סוף החלון להתריע"
        hint="מהיום הזה השורה מופיעה ברשימת ההחלטות."
        error={settings.alertDaysBefore === null && alertDays === "" ? "הערך חסר במסד" : null}
      >
        <Input numeric inputMode="numeric" disabled={!canEdit} value={alertDays} onChange={(e) => setAlertDays(e.target.value)} className="max-w-32" />
      </Field>

      <Field
        label="סף עלות ליחידה, בשקלים"
        hint="רק פריט שעלות היחידה שלו מעל הסכום הזה נכנס למעקב."
        error={settings.minUnitCost === null && minCost === "" ? "הערך חסר במסד" : null}
      >
        <Input numeric disabled={!canEdit} value={minCost} onChange={(e) => setMinCost(e.target.value)} className="max-w-32" />
      </Field>

      <Field
        label="אחוז מכירה שמתחתיו מתריעים"
        hint={
          "100: מתריעים על כל שורה שנשארה ממנה אפילו יחידה אחת. 50: רק כשנמכר פחות מחצי." +
          (settings.minSoldPctStored ? "" : " כרגע 100, עד שיוחלט אחרת.")
        }
      >
        <Input numeric disabled={!canEdit} value={minSold} onChange={(e) => setMinSold(e.target.value)} className="max-w-32" />
      </Field>

      {error ? (
        <p role="alert" className="rounded-md bg-danger-soft px-3.5 py-2.5 text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}

      {canEdit ? (
        <div>
          <Button type="submit" variant="primary" loading={pending}>
            שמירת ההגדרות
          </Button>
        </div>
      ) : null}
    </form>
  );
}
