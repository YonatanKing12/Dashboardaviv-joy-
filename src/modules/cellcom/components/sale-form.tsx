"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { cx } from "@/lib/cx";
import { formatDate, formatShekel } from "@/lib/format";
import { Button, Field, Input, Notice, Select } from "@/ui";
import { CheckIcon } from "@/ui/icons";
import { IMEI_LENGTH, checkImei, cleanImei } from "../domain/imei";
import { OTHER_MODEL, groupModels, variantOfLabel } from "../domain/model";
import {
  AGENT_MAX_DAYS_BACK,
  MIN_SALE_DATE,
  OTHER_MODEL_VALUE,
  PAYMENT_LABELS,
  PAYMENT_TYPES,
  addDays,
  validateSale,
  type SaleField,
  type SaleInput,
} from "../domain/sale";
import type { RecordSaleResult } from "../actions";
import type { Named, SaleFormModel } from "../types";

/** מה שנשלח כשמנהל או בעלים רושם מכירה בשביל עובד. */
export type SaleForEmployeeInput = SaleInput & { employeeId: number; storeId: number | null };

/** רישום בשביל עובד: על שם מי, ולבעלים גם באיזה סניף. */
export type OnBehalf = {
  employees: Array<Named & { storeId: number | null }>;
  /** הסניפים לבחירה, לבעלים. למנהל ריק: הסניף הוא שלו, והשרת קובע אותו. */
  branches: Named[];
};

type Common = {
  models: SaleFormModel[];
  /** היום בשעון ישראל, YYYY-MM-DD. */
  today: string;
};

type Props = Common &
  (
    | {
        onBehalf?: undefined;
        /** פעולת השרת ששומרת את המכירה של הסוכן המחובר. */
        submit: (input: SaleInput) => Promise<RecordSaleResult>;
      }
    | {
        onBehalf: OnBehalf;
        /** פעולת השרת של מנהל ובעלים. נפרדת מזו של הסוכן. */
        submit: (input: SaleForEmployeeInput) => Promise<RecordSaleResult>;
      }
  );

type Saved = { modelText: string; amount: number; imeiTail: string };

/** מעל כמה דגמים הבחירה מתפצלת לשני שלבים: דגם, ואז נפח וצבע. */
const SPLIT_ABOVE = 12;

/**
 * טופס רישום מכירה. נבנה לטלפון, באמצע מכירה: ארבעה שדות, כפתור אחד.
 * אצל סוכן, הסוכן והסניף אינם בטופס; השרת קובע אותם לפי המשתמש המחובר.
 * עם onBehalf (מנהל, בעלים) נוספים בראש הטופס "על שם מי" ולבעלים גם "סניף", והתאריך
 * גלוי ובלי מגבלת שבעת הימים. שאר השדות והאימות זהים.
 */
export function SaleForm(props: Props) {
  const { models, today } = props;
  const onBehalf = props.onBehalf;
  const maxDaysBack = onBehalf ? null : AGENT_MAX_DAYS_BACK;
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
  const [showDate, setShowDate] = useState(Boolean(onBehalf));
  const [employeeId, setEmployeeId] = useState("");
  const [storeId, setStoreId] = useState("");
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

  function chooseEmployee(value: string) {
    setEmployeeId(value);
    // הסניף של העובד הוא ברירת המחדל; בעלים יכול לשנות (עובד שמכר בסניף אחר).
    const home = onBehalf?.employees.find((e) => String(e.id) === value)?.storeId;
    const known = home != null && onBehalf?.branches.some((b) => b.id === home);
    if (known) setStoreId(String(home));
    setErrors((current) => ({ ...current, employee: undefined, ...(known ? { store: undefined } : {}) }));
  }

  // "מכירה נוספת" אחרי רישום בשביל עובד משאירה את העובד והסניף: מקלידים כמה מכירות ברצף.
  function reset() {
    setFamily("");
    setModel("");
    setOtherText("");
    setAmount("");
    setAmountTyped(false);
    setImei("");
    setPaymentType("");
    setSaleDate(today);
    setShowDate(Boolean(onBehalf));
    setErrors({});
    setFormError(null);
    setSaved(null);
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input: SaleInput = { model, otherText, amount, imei, paymentType, saleDate };
    const local = validateSale(input, { today, models: modelMap, maxDaysBack });
    const who: Partial<Record<SaleField, string>> = {};
    if (onBehalf && employeeId === "") who.employee = "צריך לבחור על שם מי המכירה";
    if (onBehalf && onBehalf.branches.length > 0 && storeId === "") who.store = "צריך לבחור באיזה סניף נמכר";
    if (!local.ok || Object.keys(who).length > 0) {
      const found = { ...(local.ok ? {} : local.errors), ...who };
      setErrors(found);
      setFormError(null);
      if (found.saleDate) setShowDate(true);
      if (who.employee || who.store) topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
      return;
    }
    setErrors({});
    setFormError(null);
    startTransition(async () => {
      let result: RecordSaleResult;
      try {
        result = props.onBehalf
          ? await props.submit({ ...input, employeeId: Number(employeeId), storeId: storeId === "" ? null : Number(storeId) })
          : await props.submit(input);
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
        if (result.errors?.employee || result.errors?.store) topRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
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
          {onBehalf ? (
            <p className="mt-0.5 text-sm text-ink-muted">
              על שם {onBehalf.employees.find((e) => String(e.id) === employeeId)?.name ?? "העובד"}, <bdi className="num">{formatDate(saleDate)}</bdi>
            </p>
          ) : null}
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
        {onBehalf ? (
          <>
            <Field label="על שם מי המכירה" error={errors.employee}>
              <Select value={employeeId} onChange={(e) => chooseEmployee(e.target.value)} className={bigControl}>
                <option value="">בחירת עובד</option>
                {onBehalf.employees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.name}
                  </option>
                ))}
              </Select>
            </Field>
            {onBehalf.branches.length > 0 ? (
              <Field label="באיזה סניף נמכר" error={errors.store}>
                <Select
                  value={storeId}
                  onChange={(e) => {
                    setStoreId(e.target.value);
                    clearError("store");
                  }}
                  className={bigControl}
                >
                  <option value="">בחירת סניף</option>
                  {onBehalf.branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
          </>
        ) : null}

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
          <Field label="תאריך המכירה" error={errors.saleDate} hint={onBehalf ? "אפשר לבחור גם תאריך ישן" : undefined}>
            <Input
              type="date"
              value={saleDate}
              min={maxDaysBack === null ? MIN_SALE_DATE : addDays(today, -maxDaysBack)}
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
          <Notice tone="danger" role="alert">
            {formError}
          </Notice>
        ) : null}

        <Button type="submit" variant="primary" block loading={pending} className="min-h-14 text-lg">
          שמירת מכירה
        </Button>
      </form>
    </div>
  );
}
