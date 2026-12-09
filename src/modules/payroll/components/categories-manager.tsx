"use client";

import { useState } from "react";
import { cx } from "@/lib/cx";
import { useAction } from "@/lib/use-action";
import { Badge, Button, Dialog, Field, Input, Notice, Select } from "@/ui";
import { addCategory, updateCategory } from "../actions";
import { CATEGORY_LABEL_MAX, PAYOUT_LABELS, metricFitsScope } from "../domain/categories";
import type { PayoutKind, PayScope } from "../domain/payroll";
import type { CategoryView, MetricOption, RuleView } from "../types";
import { SCOPE_LABELS } from "./display";

type Draft = {
  /** null = קטגוריה חדשה. */
  key: string | null;
  payScope: PayScope;
  metricKey: string;
  label: string;
  /** השם הוקלד ביד, ולכן בחירת מדד אחר לא מחליפה אותו. */
  labelTyped: boolean;
  payout: PayoutKind;
};

const SCOPES: PayScope[] = ["agent", "manager"];
const PAYOUTS: Array<{ value: PayoutKind; explain: string }> = [
  { value: "fixed", explain: "כל מדרגה משלמת סכום בשקלים" },
  { value: "percent", explain: "כל מדרגה משלמת אחוז מהסכום שנמכר" },
];

const UNIT_HINT: Record<MetricOption["unit"], string> = { nis: "נספר בשקלים", units: "נספר ביחידות", hours: "נספר בשעות", days: "נספר בימים" };

/** כרטיסי בחירה: אחד מכמה, גדולים מספיק לאצבע. */
function Choice<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
  disabled = false,
}: {
  legend: string;
  name: string;
  value: T;
  options: Array<{ value: T; label: string; explain?: string }>;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  return (
    <fieldset className="flex flex-col gap-1.5" disabled={disabled}>
      <legend className="mb-1.5 text-sm font-medium text-ink">{legend}</legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className={cx(
              "flex min-h-touch cursor-pointer flex-col justify-center rounded-md border border-line-strong bg-surface px-3 py-2 text-ink",
              "transition-colors duration-(--duration-fast)",
              "has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:checked]:text-accent-ink",
              "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40",
              disabled && "cursor-not-allowed opacity-60",
            )}
          >
            <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)} className="sr-only" />
            <span className="font-medium">{option.label}</span>
            {option.explain ? <span className="text-xs text-ink-muted">{option.explain}</span> : null}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * ניהול קטגוריות הבונוס, לבעלים: רשימה, הוספה, ועריכה של שם ואופן תשלום.
 * בלי קטגוריות אי אפשר להגדיר כללים, ולכן כשאין אף אחת המסך אומר את זה ומציע להוסיף.
 * `rules`: הכללים של התקופה שמוצגת, כדי לסמן קטגוריה שעוד אין לה כלל ולהסביר מראש
 * למה אופן התשלום נעול. השרת בודק כללים בכל התקופות.
 */
export function CategoriesManager({ categories, metrics, rules }: { categories: CategoryView[]; metrics: MetricOption[]; rules: RuleView[] }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const save = useAction();
  const inUse = new Set(rules.map((r) => `${r.payScope}:${r.categoryKey}`));
  const metricsFor = (payScope: PayScope) => metrics.filter((m) => metricFitsScope(m.appliesTo, payScope));

  function create(payScope: PayScope) {
    const first = metricsFor(payScope)[0];
    setDraft({ key: null, payScope, metricKey: first?.key ?? "", label: first?.label ?? "", labelTyped: false, payout: "fixed" });
  }

  function edit(category: CategoryView) {
    setDraft({ key: category.key, payScope: category.payScope, metricKey: category.metricKey, label: category.label, labelTyped: true, payout: category.payout });
  }

  function close() {
    setDraft(null);
    save.clearError();
  }

  function chooseScope(payScope: PayScope) {
    if (!draft) return;
    const options = metricsFor(payScope);
    const metric = options.find((m) => m.key === draft.metricKey) ?? options[0];
    setDraft({ ...draft, payScope, metricKey: metric?.key ?? "", label: draft.labelTyped ? draft.label : (metric?.label ?? "") });
  }

  function chooseMetric(metricKey: string) {
    if (!draft) return;
    const metric = metrics.find((m) => m.key === metricKey);
    setDraft({ ...draft, metricKey, label: draft.labelTyped ? draft.label : (metric?.label ?? "") });
  }

  function submit() {
    if (!draft) return;
    if (draft.key === null) {
      save.run(() => addCategory({ payScope: draft.payScope, label: draft.label, metricKey: draft.metricKey, payout: draft.payout }), {
        done: "הקטגוריה נוספה",
        onDone: close,
      });
    } else {
      const key = draft.key;
      save.run(() => updateCategory({ key, payScope: draft.payScope, label: draft.label, payout: draft.payout }), {
        done: "הקטגוריה עודכנה",
        onDone: close,
      });
    }
  }

  const editing = draft?.key ? categories.find((c) => c.key === draft.key && c.payScope === draft.payScope) : undefined;
  const payoutLocked = editing ? inUse.has(`${editing.payScope}:${editing.key}`) : false;
  const draftMetric = draft ? metrics.find((m) => m.key === draft.metricKey) : undefined;
  const draftMetrics = draft ? metricsFor(draft.payScope) : [];

  return (
    <div className="flex flex-col gap-5">
      <p className="max-w-prose text-sm text-ink-muted">
        קטגוריה היא דבר שמשלמים עליו בונוס, למשל אביזרים או מגני מסך. כל כלל בונוס מוגדר על קטגוריה אחת.
      </p>

      {categories.length === 0 ? (
        <Notice tone="warning">
          עוד לא הוגדרה אף קטגוריה, ולכן אי אפשר להוסיף כללי בונוס. מתחילים כאן: מוסיפים קטגוריה לסוכנים או למנהלים, ואז מגדירים לה כלל.
        </Notice>
      ) : (
        SCOPES.map((payScope) => {
          const scoped = categories.filter((c) => c.payScope === payScope);
          return (
            <div key={payScope} className="flex flex-col">
              <h3 className="text-sm font-medium text-ink-muted">{payScope === "manager" ? "מנהלים" : "סוכנים"}</h3>
              {scoped.length === 0 ? (
                <p className="py-3 text-ink-muted">אין קטגוריות ל{payScope === "manager" ? "מנהלים" : "סוכנים"}.</p>
              ) : (
                <ul className="divide-y divide-line">
                  {scoped.map((category) => (
                    <li key={category.key} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 font-medium break-words text-ink">
                          {category.label}
                          {inUse.has(`${payScope}:${category.key}`) ? null : <Badge>בלי כלל בתקופה הזאת</Badge>}
                        </p>
                        <p className="text-sm text-ink-muted">
                          {category.label === category.metricLabel ? "" : `לפי ${category.metricLabel} · `}
                          {PAYOUT_LABELS[category.payout]}
                        </p>
                      </div>
                      <Button size="sm" variant="ghost" onClick={() => edit(category)} aria-label={`עריכת הקטגוריה ${category.label}, ${SCOPE_LABELS[payScope]}`}>
                        עריכה
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })
      )}

      <div className="flex flex-wrap gap-2">
        <Button variant={categories.length === 0 ? "primary" : "secondary"} onClick={() => create("agent")}>
          קטגוריה חדשה לסוכנים
        </Button>
        <Button variant="secondary" onClick={() => create("manager")}>
          קטגוריה חדשה למנהלים
        </Button>
      </div>

      <Dialog
        open={draft !== null}
        onClose={close}
        title={draft?.key ? "עריכת קטגוריה" : "קטגוריה חדשה"}
        description={
          draft?.key
            ? `${draft.payScope === "manager" ? "מנהלים" : "סוכנים"}, לפי ${editing?.metricLabel ?? draft.metricKey}. המדד וסוג השכר קבועים.`
            : "אחרי ההוספה אפשר להגדיר לה כלל עם מדרגות."
        }
        footer={
          <Button variant="primary" loading={save.pending} disabled={!draft || draft.label.trim() === "" || draft.metricKey === ""} onClick={submit}>
            {draft?.key ? "שמירה" : "הוספת הקטגוריה"}
          </Button>
        }
      >
        {draft ? (
          <div className="flex flex-col gap-4">
            {draft.key === null ? (
              <>
                <Choice
                  legend="למי הבונוס"
                  name="category-scope"
                  value={draft.payScope}
                  onChange={chooseScope}
                  options={[
                    { value: "agent", label: "סוכנים", explain: "לפי המכירות של העובד" },
                    { value: "manager", label: "מנהלים", explain: "לפי המכירות של הסניף" },
                  ]}
                />
                <Field label="מה סופרים" hint={draftMetric ? UNIT_HINT[draftMetric.unit] : undefined}>
                  <Select value={draft.metricKey} onChange={(e) => chooseMetric(e.target.value)}>
                    {draftMetrics.map((m) => (
                      <option key={m.key} value={m.key}>
                        {m.label}
                      </option>
                    ))}
                  </Select>
                </Field>
              </>
            ) : null}

            <Field label="שם הקטגוריה" hint="כך היא תופיע בכללים, בפירוט השכר ובאזור האישי של העובד.">
              <Input value={draft.label} maxLength={CATEGORY_LABEL_MAX} onChange={(e) => setDraft({ ...draft, label: e.target.value, labelTyped: true })} />
            </Field>

            <Choice
              legend="איך משלמים"
              name="category-payout"
              value={draft.payout}
              disabled={payoutLocked}
              onChange={(payout) => setDraft({ ...draft, payout })}
              options={PAYOUTS.map((p) => ({ value: p.value, label: PAYOUT_LABELS[p.value], explain: p.explain }))}
            />
            {payoutLocked ? (
              <p className="text-xs text-ink-muted">
                לקטגוריה כבר יש כלל עם מדרגות, ולכן אופן התשלום קבוע. כדי לשלם אחרת, מוסיפים קטגוריה חדשה.
              </p>
            ) : null}

            {save.error ? (
              <Notice tone="danger" role="alert">
                {save.error}
              </Notice>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
