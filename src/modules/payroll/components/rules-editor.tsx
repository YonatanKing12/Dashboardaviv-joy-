"use client";

import { useState } from "react";
import { formatPercent, formatShekel } from "@/lib/format";
import { Badge, Button, Dialog, Field, Input, Notice, Select } from "@/ui";
import { deleteRule, saveRates, saveRule } from "../actions";
import type { PayScope } from "../domain/payroll";
import type { CategoryView, RatesView, RuleView, StoreView } from "../types";
import { formatMetric } from "./display";
import { useAction } from "@/lib/use-action";

type Draft = {
  ruleId: number | null;
  payScope: PayScope;
  storeId: number | null;
  categoryKey: string;
  gatePercent: string;
  tiers: Array<{ threshold: string; payout: string }>;
};

/** שיעור שמור (0.03) מוצג ונערך כאחוז (3). ההמרה במקום אחד. */
const toPercentText = (rate: number) => String(Math.round(rate * 10000) / 100);
const fromPercentText = (text: string) => Number(text) / 100;

function TierList({ rule }: { rule: RuleView }) {
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-0.5 text-sm text-ink-muted">
      {rule.tiers.map((t) => (
        <span key={t.threshold} className="whitespace-nowrap">
          מ-<bdi className="num">{formatMetric(t.threshold, rule.unit)}</bdi>:{" "}
          <bdi className="num text-ink">{rule.payout === "percent" ? formatPercent(t.payout, { digits: 1 }) : formatShekel(t.payout)}</bdi>
        </span>
      ))}
    </p>
  );
}

/**
 * תעריפים ותקרה לסוג שכר אחד בתקופה. שדה ריק נשמר כ"לא מוגדר":
 * בלי תעריף או בסיס השכר לא יחושב, ובלי תקרה אין תקרה.
 */
export function RatesForm({ periodId, payScope, rates, locked }: { periodId: number; payScope: PayScope; rates: RatesView[PayScope]; locked: boolean }) {
  const text = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
  const [hourly, setHourly] = useState(text(rates?.hourlyRate));
  const [base, setBase] = useState(text(rates?.baseAmount));
  const [cap, setCap] = useState(text(rates?.capAmount));
  const { run, pending, error } = useAction("התעריפים נשמרו");
  const isAgent = payScope === "agent";

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        run(() => saveRates({ periodId, payScope, hourlyRate: isAgent ? hourly : "", baseAmount: isAgent ? "" : base, capAmount: cap }));
      }}
    >
      <div className="grid grid-cols-2 gap-4 md:max-w-prose">
        {isAgent ? (
          <Field label="תעריף לשעה" hint={hourly === "" ? "לא הוגדר: שכר הסוכנים לא יחושב" : undefined}>
            <Input numeric disabled={locked} value={hourly} onChange={(e) => setHourly(e.target.value)} />
          </Field>
        ) : (
          <Field label="בסיס חודשי" hint={base === "" ? "לא הוגדר: שכר המנהלים לא יחושב" : undefined}>
            <Input numeric disabled={locked} value={base} onChange={(e) => setBase(e.target.value)} />
          </Field>
        )}
        <Field label="תקרת שכר" hint={cap === "" ? "ריק: בלי תקרה" : "כוללת תוספות ידניות. קנסות יורדים אחריה."}>
          <Input numeric disabled={locked} value={cap} onChange={(e) => setCap(e.target.value)} />
        </Field>
      </div>
      {error ? (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      ) : null}
      {locked ? null : (
        <div>
          <Button type="submit" variant="secondary" size="sm" loading={pending}>
            שמירת תעריפים
          </Button>
        </div>
      )}
    </form>
  );
}

/** הכללים של סוג שכר אחד בתקופה, עם עריכת מדרגות בחלון. */
export function RulesEditor({
  periodId,
  payScope,
  rules,
  categories,
  stores,
  locked,
}: {
  periodId: number;
  payScope: PayScope;
  rules: RuleView[];
  categories: CategoryView[];
  stores: StoreView[];
  locked: boolean;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const save = useAction("הכלל נשמר");
  const remove = useAction("הכלל נמחק");
  const scoped = rules.filter((r) => r.payScope === payScope);
  const scopedCategories = categories.filter((c) => c.payScope === payScope);
  const storeName = (id: number | null) => (id === null ? "כל הסניפים" : (stores.find((s) => s.id === id)?.name ?? `סניף ${id}`));
  const groups = [...new Set(scoped.map((r) => r.storeId))].sort((a, b) => (a ?? -1) - (b ?? -1));
  const category = draft ? scopedCategories.find((c) => c.key === draft.categoryKey) : undefined;
  const percent = category?.payout === "percent";

  function edit(rule: RuleView) {
    setDraft({
      ruleId: rule.id,
      payScope,
      storeId: rule.storeId,
      categoryKey: rule.categoryKey,
      gatePercent: rule.minProfitPct > 0 ? toPercentText(rule.minProfitPct) : "",
      tiers: rule.tiers.map((t) => ({
        threshold: String(t.threshold),
        payout: rule.payout === "percent" ? toPercentText(t.payout) : String(t.payout),
      })),
    });
  }

  function create() {
    setDraft({
      ruleId: null,
      payScope,
      storeId: payScope === "manager" ? (stores[0]?.id ?? null) : null,
      categoryKey: scopedCategories[0]?.key ?? "",
      gatePercent: "",
      tiers: [{ threshold: "", payout: "" }],
    });
  }

  function close() {
    setDraft(null);
    save.clearError();
    remove.clearError();
  }

  function submit() {
    if (!draft) return;
    save.run(
      () =>
        saveRule({
          periodId,
          payScope: draft.payScope,
          storeId: draft.storeId,
          categoryKey: draft.categoryKey,
          minProfitPct: draft.gatePercent === "" ? 0 : fromPercentText(draft.gatePercent),
          tiers: draft.tiers
            .filter((t) => t.threshold !== "" || t.payout !== "")
            .map((t) => ({ threshold: Number(t.threshold), payout: percent ? fromPercentText(t.payout) : Number(t.payout) })),
        }),
      { onDone: close },
    );
  }

  const setTier = (index: number, patch: Partial<Draft["tiers"][number]>) =>
    setDraft((d) => (d ? { ...d, tiers: d.tiers.map((t, i) => (i === index ? { ...t, ...patch } : t)) } : d));

  return (
    <div className="flex flex-col gap-6">
      {scoped.length === 0 ? (
        <p className="text-ink-muted">
          {payScope === "manager" ? "אין כללים למנהלים בתקופה הזאת. מנהל של סניף בלי כללים לא יחושב." : "אין כללים לסוכנים בתקופה הזאת. שכר הסוכנים לא יחושב עד שיוגדרו."}
        </p>
      ) : (
        groups.map((storeId) => (
          <div key={storeId ?? "all"} className="flex flex-col">
            <h3 className="text-sm font-medium text-ink-muted">
              {storeName(storeId)}
              {storeId !== null && payScope === "agent" ? " (גובר על הכלל הכללי)" : ""}
            </h3>
            <ul className="divide-y divide-line">
              {scoped
                .filter((r) => r.storeId === storeId)
                .map((rule) => (
                  <li key={rule.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-medium text-ink">
                        {rule.label}
                        {rule.minProfitPct > 0 ? <Badge>מותנה ברווחיות {formatPercent(rule.minProfitPct, { digits: 0 })}</Badge> : null}
                        {rule.tiers.length === 0 ? <Badge tone="danger">בלי מדרגות</Badge> : null}
                      </p>
                      <TierList rule={rule} />
                    </div>
                    {locked ? null : (
                      <Button size="sm" variant="ghost" onClick={() => edit(rule)} aria-label={`עריכת ${rule.label}, ${storeName(rule.storeId)}`}>
                        עריכה
                      </Button>
                    )}
                  </li>
                ))}
            </ul>
          </div>
        ))
      )}

      {locked || scopedCategories.length === 0 ? null : (
        <div>
          <Button variant="secondary" onClick={create}>
            {payScope === "manager" ? "כלל חדש למנהלים" : "כלל חדש לסוכנים"}
          </Button>
        </div>
      )}
      {!locked && scopedCategories.length === 0 ? (
        <p className="text-sm text-ink-muted">
          כדי להוסיף כלל ל{payScope === "manager" ? "מנהלים" : "סוכנים"} צריך קודם קטגוריה. מוסיפים אותה במקטע &quot;קטגוריות בונוס&quot; שבמסך הזה.
        </p>
      ) : null}

      <Dialog
        open={draft !== null}
        onClose={close}
        title={draft?.ruleId ? `עריכת ${category?.label ?? "כלל"}` : "כלל חדש"}
        description="הבונוס הוא של המדרגה הגבוהה ביותר שהושגה, לא סכום של המדרגות."
        footer={
          <>
            {draft?.ruleId ? (
              <Button variant="ghost" loading={remove.pending} onClick={() => remove.run(() => deleteRule({ ruleId: draft.ruleId }), { onDone: close })}>
                מחיקת הכלל
              </Button>
            ) : null}
            <Button variant="primary" loading={save.pending} onClick={submit}>
              שמירת הכלל
            </Button>
          </>
        }
      >
        {draft ? (
          <div className="flex flex-col gap-4">
            {draft.ruleId === null ? (
              <>
                <Field label="קטגוריה">
                  <Select value={draft.categoryKey} onChange={(e) => setDraft({ ...draft, categoryKey: e.target.value })}>
                    {scopedCategories.map((c) => (
                      <option key={c.key} value={c.key}>
                        {c.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="סניף">
                  <Select
                    value={draft.storeId ?? ""}
                    onChange={(e) => setDraft({ ...draft, storeId: e.target.value === "" ? null : Number(e.target.value) })}
                  >
                    {payScope === "agent" ? <option value="">כל הסניפים</option> : null}
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </>
            ) : (
              <p className="text-sm text-ink-muted">{storeName(draft.storeId)}</p>
            )}

            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-sm font-medium text-ink">מדרגות</legend>
              {draft.tiers.map((tier, index) => (
                <div key={index} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                  <Field label={index === 0 ? (category?.unit === "nis" ? "מעל (₪)" : "מעל (יחידות)") : "‎"}>
                    <Input numeric aria-label={`סף מדרגה ${index + 1}`} value={tier.threshold} onChange={(e) => setTier(index, { threshold: e.target.value })} />
                  </Field>
                  <Field label={index === 0 ? (percent ? "בונוס (%)" : "בונוס (₪)") : "‎"}>
                    <Input numeric aria-label={`בונוס מדרגה ${index + 1}`} value={tier.payout} onChange={(e) => setTier(index, { payout: e.target.value })} />
                  </Field>
                  <Button
                    variant="ghost"
                    aria-label={`הסרת מדרגה ${index + 1}`}
                    disabled={draft.tiers.length === 1}
                    onClick={() => setDraft({ ...draft, tiers: draft.tiers.filter((_, i) => i !== index) })}
                  >
                    הסרה
                  </Button>
                </div>
              ))}
              <div>
                <Button size="sm" variant="ghost" onClick={() => setDraft({ ...draft, tiers: [...draft.tiers, { threshold: "", payout: "" }] })}>
                  מדרגה נוספת
                </Button>
              </div>
              {percent ? <p className="text-xs text-ink-muted">האחוז חל על כל הסכום, לא רק על מה שמעל הסף. 3 פירושו 3%.</p> : null}
            </fieldset>

            <Field label="תנאי רווחיות (%)" hint="ריק: בלי תנאי. עם תנאי, הבונוס משולם רק כשהרווח חלקי המחזור מגיע לאחוז הזה.">
              <Input numeric value={draft.gatePercent} onChange={(e) => setDraft({ ...draft, gatePercent: e.target.value })} />
            </Field>

            {save.error || remove.error ? (
              <Notice tone="danger" role="alert">
                {save.error ?? remove.error}
              </Notice>
            ) : null}
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
