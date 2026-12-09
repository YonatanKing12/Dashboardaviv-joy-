"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { cx } from "@/lib/cx";
import { formatDate, formatNumber, formatShekel } from "@/lib/format";
import { Badge, Button, Dialog, Field, Input, useToast } from "@/ui";
import { CloseIcon } from "@/ui/icons";
import { addSupplierOffer, removeSupplierOffer, saveOrder, setProductExcluded } from "../actions";
import { orderTotal, type SuggestionLine } from "../domain/suggestions";
import type { OfferView } from "../types";
import { explainSuggestion } from "./explain";

type Props = {
  supplierId: number | null;
  lines: SuggestionLine[];
  offers: OfferView[];
  horizonDays: number;
  /** לאן עוברים אחרי שמירה; מקבל את מספר ההזמנה. */
  ordersPath?: string;
};

type LineState = { qty: string; removed: boolean };

function parseQty(text: string): number {
  const value = Number(text.replace(",", "."));
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** הצעת ההזמנה לספק: כמות שאפשר לשנות, הסרת פריט, ושמירה. */
export function OrderEditor({ supplierId, lines, offers, horizonDays, ordersPath = "/procurement/orders" }: Props) {
  const router = useRouter();
  const { toast } = useToast();
  const [saving, startSaving] = useTransition();
  const [state, setState] = useState<Record<number, LineState>>(() =>
    Object.fromEntries(lines.map((line) => [line.productId, { qty: String(line.suggestedQty), removed: false }])),
  );
  const [detailsOf, setDetailsOf] = useState<SuggestionLine | null>(null);

  const kept = useMemo(
    () =>
      lines
        .filter((line) => !state[line.productId]?.removed)
        .map((line) => ({ productId: line.productId, qty: parseQty(state[line.productId]?.qty ?? ""), unitCost: line.unitCost })),
    [lines, state],
  );
  const total = orderTotal(kept);

  function update(productId: number, patch: Partial<LineState>) {
    setState((current) => ({ ...current, [productId]: { ...(current[productId] ?? { qty: "", removed: false }), ...patch } }));
  }

  function step(line: SuggestionLine, delta: number) {
    const next = Math.max(0, parseQty(state[line.productId]?.qty ?? "") + delta);
    update(line.productId, { qty: String(next) });
  }

  function save() {
    if (supplierId === null) return;
    startSaving(async () => {
      const result = await saveOrder({
        supplierId,
        lines: kept.filter((line) => line.qty > 0).map((line) => ({ productId: line.productId, qty: line.qty })),
      });
      if (!result.ok) {
        toast({ title: "ההזמנה לא נשמרה", description: result.message, tone: "danger" });
        return;
      }
      toast({ title: "ההזמנה נשמרה", tone: "positive" });
      router.push(`${ordersPath}/${result.orderId}`);
    });
  }

  return (
    <>
      <ul className="flex flex-col">
        {lines.map((line) => {
          const current = state[line.productId] ?? { qty: "", removed: false };
          const qty = parseQty(current.qty);
          const changed = !current.removed && qty !== line.suggestedQty;
          return (
            <li key={line.productId} className="flex flex-col gap-2 border-b border-line py-4 last:border-b-0">
              <div className="flex items-start gap-2">
                <div className={cx("flex min-w-0 flex-1 flex-col gap-1", current.removed && "opacity-55")}>
                  <p className={cx("break-words font-medium text-ink", current.removed && "line-through")}>{line.name}</p>
                  <p className="text-sm text-ink-muted">
                    {line.urgency === "urgent" ? (
                      <Badge tone="danger" className="me-2">
                        דחוף
                      </Badge>
                    ) : null}
                    {explainSuggestion(line)}
                  </p>
                </div>
                {current.removed ? (
                  <Button size="sm" variant="ghost" onClick={() => update(line.productId, { removed: false })}>
                    החזרה
                  </Button>
                ) : (
                  <button
                    type="button"
                    onClick={() => update(line.productId, { removed: true })}
                    aria-label={`הסרת ${line.name} מההזמנה`}
                    className="-me-2 grid size-11 shrink-0 place-items-center rounded-full text-ink-faint hover:bg-sunken hover:text-ink"
                  >
                    <CloseIcon className="size-5" />
                  </button>
                )}
              </div>

              {current.removed ? null : (
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1">
                    <StepButton label={`פחות מ-${line.name}`} onClick={() => step(line, -1)}>
                      −
                    </StepButton>
                    <Input
                      numeric
                      inputMode="numeric"
                      aria-label={`כמות להזמנה: ${line.name}`}
                      value={current.qty}
                      onChange={(event) => update(line.productId, { qty: event.target.value.replace(/[^\d.,]/g, "") })}
                      className="w-20 text-center"
                    />
                    <StepButton label={`יותר מ-${line.name}`} onClick={() => step(line, 1)}>
                      +
                    </StepButton>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDetailsOf(line)}
                    className="min-h-touch px-1 text-sm text-ink-muted underline underline-offset-4 hover:text-ink"
                  >
                    פרטים
                  </button>
                  <span className="ms-auto flex flex-col items-end">
                    <bdi className="num text-ink">{line.unitCost === null ? "אין מחיר" : formatShekel(qty * line.unitCost)}</bdi>
                    {changed ? (
                      <span className="text-xs text-ink-muted">
                        הוצע <span className="num">{formatNumber(line.suggestedQty)}</span>
                      </span>
                    ) : null}
                  </span>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <div className="sticky bottom-[calc(var(--spacing-bottom-nav)+env(safe-area-inset-bottom,0px))] z-10 -mx-4 flex items-center justify-between gap-4 border-t border-line bg-bg px-4 py-3 md:bottom-0 md:mx-0 md:px-0">
        <div className="flex min-w-0 flex-col">
          <bdi className="num text-xl font-medium text-ink">{total.amount === null ? "אין מחיר" : formatShekel(total.amount)}</bdi>
          <span className="text-xs text-ink-muted">
            <span className="num">{formatNumber(total.lines)}</span> פריטים, ל-<span className="num">{formatNumber(horizonDays)}</span> ימים
            {total.linesWithoutCost > 0 ? (
              <>
                . <span className="num">{formatNumber(total.linesWithoutCost)}</span> בלי מחיר
              </>
            ) : null}
          </span>
        </div>
        {supplierId === null ? (
          <span className="max-w-[12rem] text-end text-xs text-ink-muted">אין ספק ידוע לפריטים האלה, ולכן אי אפשר לשמור מהם הזמנה.</span>
        ) : (
          <Button variant="primary" onClick={save} loading={saving} disabled={total.lines === 0}>
            שמירת ההזמנה
          </Button>
        )}
      </div>

      <LineDetails
        line={detailsOf}
        offers={detailsOf ? offers.filter((offer) => offer.productId === detailsOf.productId) : []}
        onClose={() => setDetailsOf(null)}
      />
    </>
  );
}

function StepButton({ label, onClick, children }: { label: string; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="grid size-11 shrink-0 place-items-center rounded-md border border-line-strong text-lg text-ink hover:bg-sunken active:scale-95"
    >
      {children}
    </button>
  );
}

/** גיליון הפריט: ההסבר המלא, הצעות מחיר ידניות, וסימון "לא להזמין יותר". */
function LineDetails({ line, offers, onClose }: { line: SuggestionLine | null; offers: OfferView[]; onClose: () => void }) {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  const [supplierName, setSupplierName] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [reason, setReason] = useState("");
  const [askReason, setAskReason] = useState(false);

  function close() {
    setSupplierName("");
    setUnitCost("");
    setReason("");
    setAskReason(false);
    onClose();
  }

  function run(action: () => Promise<{ ok: true } | { ok: false; message: string }>, done: string, closeAfter = false) {
    start(async () => {
      const result = await action();
      if (!result.ok) {
        toast({ title: "לא נשמר", description: result.message, tone: "danger" });
        return;
      }
      toast({ title: done, tone: "positive" });
      router.refresh();
      if (closeAfter) close();
    });
  }

  return (
    <Dialog open={line !== null} onClose={close} title={line?.name ?? ""} description={line?.itemCode ? `מק"ט ${line.itemCode}` : undefined}>
      {line ? (
        <div className="flex flex-col gap-6">
          <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-2 text-sm">
            <dt className="text-ink-muted">נמכרו ב-{formatNumber(line.daysMeasured)} הימים האחרונים</dt>
            <dd className="num text-end">{formatNumber(line.soldInWindow)}</dd>
            <dt className="text-ink-muted">קצב מכירה ליום</dt>
            <dd className="num text-end">{formatNumber(line.ratePerDay, { digits: 2 })}</dd>
            <dt className="text-ink-muted">במלאי ברשת</dt>
            <dd className="num text-end">{formatNumber(line.stockQty)}</dd>
            <dt className="text-ink-muted">בדרך, בהזמנות שנשלחו</dt>
            <dd className="num text-end">{formatNumber(line.onOrderQty)}</dd>
            <dt className="text-ink-muted">מחיר קנייה אחרון</dt>
            <dd className="num text-end">
              <bdi>{line.unitCost === null ? "אין נתון" : formatShekel(line.unitCost, { agorot: true })}</bdi>
            </dd>
          </dl>
          {line.stockIsNegative ? <p className="text-sm text-warning">המלאי הרשום בקומקס שלילי. החישוב מתייחס אליו כאפס.</p> : null}

          <section className="flex flex-col gap-3">
            <h3 className="font-bold text-ink">הצעות מחיר שהתקבלו</h3>
            {offers.length === 0 ? (
              <p className="text-sm text-ink-muted">עוד לא נרשמה הצעת מחיר לפריט הזה.</p>
            ) : (
              <ul className="flex flex-col">
                {offers.map((offer) => (
                  <li key={offer.id} className="flex items-center gap-3 border-b border-line py-1 text-sm last:border-b-0">
                    <span className="min-w-0 flex-1">
                      <span className="break-words text-ink">{offer.supplierName}</span>
                      <span className="num ms-2 text-ink-muted">{formatDate(offer.offeredOn)}</span>
                    </span>
                    <bdi className="num">{formatShekel(offer.unitCost, { agorot: true })}</bdi>
                    <button
                      type="button"
                      aria-label={`מחיקת ההצעה של ${offer.supplierName}`}
                      disabled={pending}
                      onClick={() => run(() => removeSupplierOffer({ offerId: offer.id }), "ההצעה נמחקה")}
                      className="grid size-11 shrink-0 place-items-center rounded-full text-ink-faint hover:bg-sunken hover:text-ink"
                    >
                      <CloseIcon className="size-4" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form
              className="grid grid-cols-[1fr_7rem] items-end gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                run(
                  () => addSupplierOffer({ productId: line.productId, supplierName, unitCost: Number(unitCost.replace(",", ".")) }),
                  "ההצעה נשמרה",
                );
                setSupplierName("");
                setUnitCost("");
              }}
            >
              <Field label="ספק">
                <Input value={supplierName} onChange={(event) => setSupplierName(event.target.value)} maxLength={120} required />
              </Field>
              <Field label="מחיר ליחידה">
                <Input numeric value={unitCost} onChange={(event) => setUnitCost(event.target.value)} required />
              </Field>
              <Button type="submit" className="col-span-2" loading={pending}>
                הוספת הצעת מחיר
              </Button>
            </form>
          </section>

          <section className="flex flex-col gap-3 border-t border-line pt-5">
            {askReason ? (
              <>
                <Field label="למה לא להזמין יותר?" hint="למשל: דגם שיצא מהמגוון, או פריט שמגיע מלקוחות ולא מספק.">
                  <Input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={200} />
                </Field>
                <Button
                  variant="danger"
                  loading={pending}
                  disabled={reason.trim() === ""}
                  onClick={() => run(() => setProductExcluded({ productId: line.productId, exclude: true, reason }), "הפריט לא יוצע יותר להזמנה", true)}
                >
                  לא להזמין יותר
                </Button>
              </>
            ) : (
              <>
                <Button onClick={() => setAskReason(true)}>לא להזמין את הפריט הזה יותר</Button>
                <p className="text-xs text-ink-muted">הפריט ייעלם מהצעות ההזמנה. המלאי שנשאר ממנו ימשיך להופיע ברשימת העודפים.</p>
              </>
            )}
          </section>
        </div>
      ) : null}
    </Dialog>
  );
}

/** קישור חזרה מעל הצעת ההזמנה. */
export function BackLink({ href, children }: { href: string; children: string }) {
  return (
    <Link href={href} className="inline-flex min-h-touch items-center self-start text-sm text-ink-muted underline underline-offset-4 hover:text-ink print:hidden">
      {children}
    </Link>
  );
}
