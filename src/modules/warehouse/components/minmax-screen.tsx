import Link from "next/link";
import { formatNumber } from "@/lib/format";
import { Badge, Button, ButtonLink, EmptyState, Input, Section } from "@/ui";
import type { MinMaxScreenData, RemoveMinMaxAction, SaveMinMaxAction, StoreDefaultRow, StoreInfo } from "../types";
import { hrefWith } from "./href";
import { MinMaxEditor } from "./minmax-editor";
import { Pager } from "./pager";

type Actions = { save: SaveMinMaxAction; remove: RemoveMinMaxAction };

function Range({ min, max, muted = false }: { min: number; max: number; muted?: boolean }) {
  return (
    <span className={muted ? "num text-ink-muted" : "num text-ink"}>
      {formatNumber(min)} עד {formatNumber(max)}
    </span>
  );
}

const ROW = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-3";

export function MinMaxScreen({
  basePath,
  data,
  actions,
}: {
  basePath: string;
  data: MinMaxScreenData & { base: { stores: StoreInfo[]; defaults: StoreDefaultRow[]; canEdit: boolean } };
  actions: Actions;
}) {
  const path = `${basePath}/minmax`;
  const { base, selected } = data;
  const canEdit = base.canEdit;
  const stores = base.stores.filter((s) => s.role !== "excluded");
  const defaultOf = new Map(base.defaults.map((d) => [d.store_id, d]));
  const storeName = new Map(base.stores.map((s) => [s.id, s.name]));

  return (
    <>
      <Section title="ברירת מחדל לכל מחסן">
        <p className="-mt-2 max-w-prose text-sm text-ink-muted">
          חלה על כל פריט שאין לו הגדרה משלו. מחסן בלי ברירת מחדל לא מקבל המלצות.
          {canEdit ? "" : " רק הבעלים והרכש יכולים לשנות."}
        </p>
        {stores.length === 0 ? (
          <EmptyState title="אין מחסנים שמשתתפים בהעברות">
            <p>הבעלים קובע במסך ההגדרות איזה מחסן הוא סניף ואיזה הוא המחסן המרכזי. אחרי זה הם יופיעו כאן.</p>
          </EmptyState>
        ) : (
          <ul className="divide-y divide-line">
            {stores.map((store) => {
              const current = defaultOf.get(store.id);
              const central = store.role === "central";
              return (
                <li key={store.id} className={ROW}>
                  <div className="min-w-0">
                    <p className="font-medium text-ink">{store.name}</p>
                    <p className="text-sm">
                      {central ? (
                        <span className="text-ink-muted">
                          מחסן מרכזי. משאיר לעצמו{" "}
                          <span className="num text-ink">{formatNumber(current?.min_qty ?? 0)}</span> יחידות מכל פריט
                        </span>
                      ) : current ? (
                        <Range min={current.min_qty} max={current.max_qty} />
                      ) : (
                        <span className="text-ink-muted">לא משתתף</span>
                      )}
                    </p>
                  </div>
                  {canEdit ? (
                    <MinMaxEditor
                      storeId={store.id}
                      productId={null}
                      title={store.name}
                      description={
                        central
                          ? "המחסן המרכזי הוא המקור להשלמות. כאן קובעים כמה יחידות מכל פריט נשארות בו."
                          : "ברירת המחדל לכל פריט בסניף הזה."
                      }
                      initial={current ? { min: current.min_qty, max: current.max_qty } : null}
                      central={central}
                      removeLabel={current ? (central ? "ביטול הרזרבה" : "הסניף לא משתתף") : undefined}
                      buttonLabel={current ? "עריכה" : "הגדרה"}
                      saveAction={actions.save}
                      removeAction={actions.remove}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </Section>

      <Section title="הגדרה לפריט בודד">
        <form action={path} method="get" role="search" className="flex max-w-prose gap-2">
          <label htmlFor="minmax-search" className="sr-only">
            חיפוש פריט לפי שם או קוד
          </label>
          <Input
            id="minmax-search"
            name="q"
            type="search"
            enterKeyHint="search"
            defaultValue={data.query}
            placeholder="שם פריט או קוד"
            minLength={2}
          />
          <Button type="submit">חיפוש</Button>
        </form>

        {data.results !== null && !selected ? (
          data.results.length === 0 ? (
            <p className="text-ink-muted">לא נמצא פריט שמתאים ל״{data.query}״. אפשר לנסות חלק מהשם או את הקוד.</p>
          ) : (
            <ul className="divide-y divide-line">
              {data.results.map((p) => (
                <li key={p.id}>
                  <Link
                    href={hrefWith(path, { q: data.query, product: p.id })}
                    className="flex min-h-touch flex-col justify-center py-2"
                  >
                    <span className="font-medium text-ink [overflow-wrap:anywhere]">{p.name}</span>
                    <span className="text-sm text-ink-muted">
                      {p.item_code ? <bdi className="num">{p.item_code}</bdi> : "בלי קוד"}
                      {p.department_name ? `, ${p.department_name}` : ""}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )
        ) : null}

        {selected ? (
          <div className="flex flex-col gap-2">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-lg font-bold text-ink [overflow-wrap:anywhere]">{selected.product.name}</p>
                <p className="text-sm text-ink-muted">
                  {selected.product.item_code ? <bdi className="num">{selected.product.item_code}</bdi> : "בלי קוד"}
                  {selected.product.department_name ? `, ${selected.product.department_name}` : ""}
                </p>
              </div>
              <ButtonLink href={hrefWith(path, { q: data.query })} size="sm" variant="ghost">
                סגירה
              </ButtonLink>
            </div>
            <ul className="divide-y divide-line">
              {selected.stores.map(({ store, stock, override, fallback }) => {
                const central = store.role === "central";
                const effective = override ?? fallback;
                return (
                  <li key={store.id} className={ROW}>
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 font-medium text-ink">
                        {store.name}
                        {override ? <Badge tone="positive">הגדרה לפריט</Badge> : null}
                      </p>
                      <p className="text-sm text-ink-muted">
                        {central ? (
                          <>
                            נשארות במחסן <span className="num text-ink">{formatNumber(effective?.min ?? 0)}</span>
                          </>
                        ) : effective ? (
                          <>
                            <Range min={effective.min} max={effective.max} muted={!override} />
                            {override ? "" : " (ברירת המחדל)"}
                          </>
                        ) : (
                          "לא משתתף"
                        )}
                        {", "}
                        {stock === null ? (
                          "אין נתון מלאי"
                        ) : (
                          <>
                            במלאי <span className="num">{formatNumber(stock)}</span>
                          </>
                        )}
                      </p>
                    </div>
                    {canEdit ? (
                      <MinMaxEditor
                        storeId={store.id}
                        productId={selected.product.id}
                        title={`${selected.product.name}, ${store.name}`}
                        description={
                          fallback && !central
                            ? `ברירת המחדל של הסניף: ${formatNumber(fallback.min)} עד ${formatNumber(fallback.max)}.`
                            : undefined
                        }
                        initial={effective}
                        central={central}
                        removeLabel={override ? "חזרה לברירת המחדל" : undefined}
                        saveAction={actions.save}
                        removeAction={actions.remove}
                      />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
      </Section>

      {!selected ? (
        <Section title="פריטים עם הגדרה משלהם">
          {data.overrides.length === 0 ? (
            <p className="max-w-prose text-ink-muted">
              אין עדיין. כל הפריטים עובדים לפי ברירת המחדל של הסניף. כדי לקבוע לפריט רמות משלו, מחפשים אותו למעלה.
            </p>
          ) : (
            <>
              <ul className="divide-y divide-line">
                {data.overrides.map((o) => (
                  <li key={`${o.productId}:${o.storeId}`}>
                    <Link href={hrefWith(path, { product: o.productId })} className={ROW}>
                      <span className="min-w-0">
                        <span className="block font-medium text-ink [overflow-wrap:anywhere]">{o.productName}</span>
                        <span className="text-sm text-ink-muted">{storeName.get(o.storeId) ?? `מחסן ${o.storeId}`}</span>
                      </span>
                      <Range min={o.min} max={o.max} />
                    </Link>
                  </li>
                ))}
              </ul>
              <Pager
                page={data.page}
                pageCount={data.pageCount}
                hrefFor={(p) => hrefWith(path, { page: p > 1 ? p : null })}
              />
            </>
          )}
        </Section>
      ) : null}
    </>
  );
}
