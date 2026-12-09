"use client";

import { useState, type FormEvent } from "react";
import { Button, ButtonLink, Field, Input, Select } from "@/ui";
import { defaultsForKind, STORE_KINDS, storeKindInfo } from "../domain/stores";
import type { StoreKind } from "../types";
import { CheckRow, FormError, parseId, useSave, type Option, type SaveAction } from "./form-parts";

type StoreFormProps = {
  store: {
    id: number;
    name: string;
    shortName: string;
    kind: StoreKind;
    countsInInventory: boolean;
    isSalesPoint: boolean;
    parentStoreId: number | null;
    isActive: boolean;
  };
  /** סניפי מכירה שאפשר לשייך אליהם. */
  parents: Option[];
  action: SaveAction;
  backHref: string;
};

export function StoreForm({ store, parents, action, backHref }: StoreFormProps) {
  const [kind, setKind] = useState<StoreKind>(store.kind);
  const [counts, setCounts] = useState(store.countsInInventory);
  const [salesPoint, setSalesPoint] = useState(store.isSalesPoint);
  const [parentStoreId, setParentStoreId] = useState<number | null>(store.parentStoreId);
  const [shortName, setShortName] = useState(store.shortName);
  const [isActive, setIsActive] = useState(store.isActive);
  const { pending, error, save } = useSave(action, { done: "נשמר", backHref });
  const info = storeKindInfo(kind);

  // בחירת סוג מציעה את ברירות המחדל שלו. אפשר לשנות אחר כך, במה שהסוג מתיר.
  function chooseKind(next: StoreKind) {
    const defaults = defaultsForKind(next);
    setKind(next);
    setCounts(defaults.countsInInventory);
    setSalesPoint(defaults.isSalesPoint);
    if (!storeKindInfo(next).mayHaveParent) setParentStoreId(null);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    save({
      storeId: store.id,
      kind,
      countsInInventory: counts,
      isSalesPoint: salesPoint,
      parentStoreId: info.mayHaveParent ? parentStoreId : null,
      shortName,
      isActive,
    });
  }

  return (
    <form onSubmit={submit} className="flex max-w-prose flex-col gap-5" noValidate>
      <Field label="סוג" hint={info.effect}>
        <Select value={kind} onChange={(e) => chooseKind(e.target.value as StoreKind)}>
          {STORE_KINDS.map((k) => (
            <option key={k.kind} value={k.kind}>
              {k.label}
            </option>
          ))}
        </Select>
      </Field>

      <div className="flex flex-col">
        <CheckRow
          label="נספר במלאי"
          hint={
            info.mayCount
              ? "המלאי שלו נכנס לשווי המלאי, להצעות ההזמנה ולהעברות בין סניפים."
              : `מחסן מסוג "${info.label}" לא נספר במלאי.`
          }
          checked={counts}
          onChange={setCounts}
          disabled={!info.mayCount}
        />
        <CheckRow
          label="נקודת מכירה"
          hint={
            info.maySellFrom ? "מופיע בדוחות המכירה לפי סניף." : `מחסן מסוג "${info.label}" אינו נקודת מכירה.`
          }
          checked={salesPoint}
          onChange={setSalesPoint}
          disabled={!info.maySellFrom}
        />
      </div>

      {info.mayHaveParent ? (
        <Field label="שייך לסניף" hint="למחסן שמשרת סניף אחד. אפשר להשאיר ריק.">
          <Select value={parentStoreId ?? ""} onChange={(e) => setParentStoreId(parseId(e.target.value))}>
            <option value="">לא שייך לסניף מסוים</option>
            {parents.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}

      <Field label="שם לתצוגה" hint={`אם ריק, יוצג השם מקומקס: ${store.name}`}>
        <Input value={shortName} onChange={(e) => setShortName(e.target.value)} maxLength={40} autoComplete="off" />
      </Field>

      <CheckRow
        label="מחסן פעיל"
        hint="מחסן לא פעיל לא מופיע ברשימות בחירה. ההיסטוריה שלו נשמרת."
        checked={isActive}
        onChange={setIsActive}
      />

      <FormError message={error} />

      <div className="flex flex-col gap-3 sm:flex-row">
        <Button type="submit" variant="primary" loading={pending}>
          שמירה
        </Button>
        <ButtonLink href={backHref} variant="ghost">
          ביטול
        </ButtonLink>
      </div>
    </form>
  );
}
