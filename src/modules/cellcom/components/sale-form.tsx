"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { cx } from "@/lib/cx";
import { formatDate, formatShekel } from "@/lib/format";
import { Button, Field, Input, Select } from "@/ui";
import { CheckIcon } from "@/ui/icons";
import { IMEI_LENGTH, checkImei, cleanImei } from "../domain/imei";
import { OTHER_MODEL, groupModels, variantOfLabel } from "../domain/model";
import {
  AGENT_MAX_DAYS_BACK,
  OTHER_MODEL_VALUE,
  PAYMENT_LABELS,
  PAYMENT_TYPES,
  addDays,
  validateSale,
  type SaleField,
  type SaleInput,
} from "../domain/sale";
import type { RecordSaleResult } from "../actions";
import type { SaleFormModel } from "../types";

type Props = {
  models: SaleFormModel[];
  /** היום בשעון ישראל, YYYY-MM-DD. */
  today: string;
  /** פעולת השרת ששומרת את המכירה. */
  submit: (input: SaleInput) => Promise<RecordSaleResult>;
};

type Saved = { modelText: string; amount: number; imeiTail: string };

/** מעל כמה דגמים הבחירה מתפצלת לשני שלבים: דגם, ואז נפח וצבע. */
const SPLIT_ABOVE = 12;

/**
 * טופס רישום מכירה לסוכן. נבנה לטלפון, באמצע מכירה: ארבעה שדות, כפתור אחד.
 * הסוכן והסניף אינם בטופס; השרת קובע אותם לפי המשתמש המחובר.
 */
export function SaleForm({ models, today, submit }: Props) {
  const groups = useMemo(() => groupModels(models), [models]);
  const split = models.length > SPLIT_ABOVE && groups.length > 1;
  const modelMap = useMemo(() => new Map(models.map((m) => [m.key, m.label])), [models]);

  const [family, setFamily] = useState("");
  const [model, setModel] = useState("");
  const [otherText, setOtherText] = useState("");
  const [amount, setAmount] = useState("");
  const [amountTyped, setAmountTyped] = useState(false);
  const [imei, setImei] = useState("");
  const [paymentType, setPaymentType] = useState("");
  const [saleDate, setSaleDate] = useState(today);
  const [showDate, setShowDate] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<SaleField, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [pending, startTransition] = useTransition();
  const topRef = useRef<HTMLDivElement>(null);

  const isOther = model === OTHER_MODEL_VALUE;
  const imeiDigits = cleanImei(imei);
  const imeiCheck = checkImei(imei);
  const familyOptions = groups.find((g) => g.family === family)?.options ?? [];

  function clearError(field: SaleField) {
    if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }));
  }

  function chooseModel(key: string) {
    setModel(key);
    const price = amountTyped ? null : models.find((m) => m.key === key)?.salePrice;
    if (!amountTyped) setAmount(price ? String(price) : "");
    // המחיר המוצע מילא את הסכום, ולכן גם שגיאת "חסר סכום" כבר לא נכונה.
    setErrors((current) => ({ ...current, model: undefined, ...(price ? { amount: undefined } : {}) }));
  }

  function chooseFamily(value: string) {
    setFamily(value);
    clearError("model");
    if (value === OTHER_MODEL_VALUE) {
      chooseModel(OTHER_MODEL_VALUE);
      return;
    }
    const options = groups.find((g) => g.family === value)?.options ?? [];
    chooseModel(options.length === 1 && options[0] ? options[0].key : "");
  }

  function reset() {
    setFamily("");
    setModel("");
    setOtherText("");
    setAmount("");
    setAmountTyped(false);
    setImei("");
    setPaymentType("");
    setSaleDate(today);
    setShowDate(false);
    setErrors({});
    setFormError(null);
    setSaved(null);
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input: SaleInput = { model, otherText, amount, imei, paymentType, saleDate };
    const local = validateSale(input, { today, models: modelMap });
    if (!local.ok) {
      setErrors(local.errors);
      setFormError(null);
      if (local.errors.saleDate) setShowDate(true);
      return;
    }
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      let result: RecordSaleResult;
      try {
        result = await submit(input);
      } catch {
        result = { ok: false, message: "אין חיבור לשרת. המכירה לא נשמרה; כדאי לנסות שוב" };
      }
      if (result.ok) {
        setSaved(result.sale);
        topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
      } else {
        setErrors(result.errors ?? {});
        setFormError(result.errors && Object.keys(result.errors).length > 0 ? null : result.message);
        if (result.errors?.saleDate) setShowDate(true);
      }
    });
  }

  if (saved) {
    return (
      <div ref={topRef} role="status" className="flex scroll-mt-24 flex-col items-start gap-4 rounded-lg bg-accent-soft p-5">
        <span className="grid size-12 place-items-center rounded-full bg-accent text-on-accent">
          <CheckIcon className="size-6" />
        </span>
        <div>
          <h2 className="text-xl font-bold text-accent-ink">המכירה נשמרה</h2>
          <p className="mt-1 text-ink">{saved.modelText}</p>
          <p className="mt-0.5 text-sm text-ink-muted">
            <bdi className="num">{formatShekel(saved.amount)}</bdi>, IMEI שמסתיים ב-<bdi className="num">{saved.imeiTail}</bdi>
          </p>
        </div>
        <Button variant="primary" block autoFocus onClick={reset} className="min-h-14 text-lg">
          מכירה נוספת
        </Button>
      </div>
    );
  }

  const bigControl = "min-h-14 text-lg";

  return (
    <div ref={topRef} className="scroll-mt-24">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        {split ? (
          <>
            <Field label="דגם" error={family === "" || isOther ? errors.model : null}>
              <Select value={family} onChange={(e) => chooseFamily(e.target.value)} className={bigControl}>
                <option value="">בחירת דגם</option>
                {groups.map((g) => (
                  <option key={g.family} value={g.family}>
                    {g.family}
                  </option>
                ))}
                <option value={OTHER_MODEL_VALUE}>{OTHER_MODEL}</option>
              </Select>
            </Field>
            {family !== "" && !isOther && familyOptions.length > 1 ? (
              <Field label="נפח וצבע" error={errors.model}>
                <Select value={model} onChange={(e) => chooseModel(e.target.value)} className={bigControl}>
                  <option value="">בחירת נפח וצבע</option>
                  {familyOptions.map((o) => (
                    <option key={o.key} value={o.key}>
                      {/* סימן כיוון, כדי ש-"256 — Silver" לא יתהפך בתוך טקסט מימין לשמאל */}
                      {`\u200E${variantOfLabel(o.label)}`}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
          </>
        ) : (
          <Field label="דגם" error={errors.model}>
            <Select value={model} onChange={(e) => chooseModel(e.target.value)} className={bigControl}>
              <option value="">בחירת דגם</option>
              {models.map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
              <option value={OTHER_MODEL_VALUE}>{OTHER_MODEL}</option>
            </Select>
          </Field>
        )}

        {isOther ? (
          <Field label="איזה מכשיר?" error={errors.otherText}>
            <Input
              value={otherText}
              onChange={(e) => {
                setOtherText(e.target.value);
                clearError("otherText");
              }}
              maxLength={80}
              autoComplete="off"
              className={bigControl}
            />
          </Field>
        ) : null}

        <Field
          label="IMEI"
          error={errors.imei}
          hint={
            imeiDigits.length === 0
              ? "15 ספרות. מופיע על הקופסה, או בהקשת ‎*#06#‎ במכשיר"
              : imeiCheck.ok
                ? "המספר תקין"
                : `${imeiDigits.length} מתוך ${IMEI_LENGTH} ספרות`
          }
        >
          <Input
            numeric
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            enterKeyHint="next"
            maxLength={22}
            value={imei}
            onChange={(e) => {
              setImei(e.target.value.replace(/[^\d\s-]/g, ""));
              clearError("imei");
            }}
            onBlur={() => {
              if (imeiDigits.length > 0 && !imeiCheck.ok) setErrors((c) => ({ ...c, imei: imeiCheck.message }));
            }}
            className={cx(bigControl, "text-start tracking-wider", imeiCheck.ok && "border-accent")}
          />
        </Field>

        <Field label="סכום המכירה בשקלים" error={errors.amount}>
          <Input
            numeric
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              setAmountTyped(e.target.value !== "");
              clearError("amount");
            }}
            className={cx(bigControl, "text-start")}
          />
        </Field>

        <fieldset className="flex flex-col gap-1.5">
          <legend className="mb-1.5 text-sm font-medium text-ink">אופן תשלום</legend>
          <div className="grid grid-cols-3 gap-2">
            {PAYMENT_TYPES.map((type) => (
              <label
                key={type}
                className={cx(
                  "flex min-h-14 cursor-pointer items-center justify-center rounded-md border border-line-strong bg-surface px-2 text-base font-medium text-ink",
                  "transition-colors duration-(--duration-fast)",
                  "has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:checked]:text-accent-ink",
                  "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40",
                )}
              >
                <input
                  type="radio"
                  name="paymentType"
                  value={type}
                  checked={paymentType === type}
                  onChange={() => {
                    setPaymentType(type);
                    clearError("paymentType");
                  }}
                  className="sr-only"
                />
                {PAYMENT_LABELS[type]}
              </label>
            ))}
          </div>
          {errors.paymentType ? (
            <p role="alert" className="text-xs font-medium text-danger">
              {errors.paymentType}
            </p>
          ) : null}
        </fieldset>

        {showDate ? (
          <Field label="תאריך המכירה" error={errors.saleDate}>
            <Input
              type="date"
              value={saleDate}
              min={addDays(today, -AGENT_MAX_DAYS_BACK)}
              max={today}
              onChange={(e) => {
                setSaleDate(e.target.value);
                clearError("saleDate");
              }}
              className={bigControl}
            />
          </Field>
        ) : (
          <p className="flex items-center justify-between gap-3 text-sm text-ink-muted">
            <span>
              המכירה תירשם על היום, <bdi className="num">{formatDate(today)}</bdi>
            </span>
            <button
              type="button"
              onClick={() => setShowDate(true)}
              className="min-h-touch shrink-0 px-1 font-medium text-ink underline underline-offset-4"
            >
              תאריך אחר
            </button>
          </p>
        )}

        {formError ? (
          <p role="alert" className="rounded-md bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
            {formError}
          </p>
        ) : null}

        <Button type="submit" variant="primary" block loading={pending} className="min-h-14 text-lg">
          שמירת מכירה
        </Button>
      </form>
    </div>
  );
}
