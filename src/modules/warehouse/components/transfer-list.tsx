import { cx } from "@/lib/cx";
import { formatNumber } from "@/lib/format";
import type { TransferGroup } from "../domain/view";
import type { SetLineDoneAction, StoreInfo, TransferLine } from "../types";
import { DoneToggle } from "./done-toggle";

function LineBody({ line, fromName, done }: { line: TransferLine; fromName: string; done: boolean }) {
  const urgent = (line.toMinQty ?? 0) > 0;
  return (
    <>
      <span className="min-w-0">
        <span
          className={cx(
            "block font-medium [overflow-wrap:anywhere]",
            done ? "text-ink-muted line-through decoration-1" : "text-ink",
          )}
        >
          {line.productName}
        </span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-muted">
          <span>מ{fromName}</span>
          {line.itemCode ? <bdi className="num text-xs">{line.itemCode}</bdi> : null}
          {urgent && !done ? (
            <span className="text-warning">
              חסר: יש <span className="num">{formatNumber(line.toStockBefore)}</span>, מינימום{" "}
              <span className="num">{formatNumber(line.toMin)}</span>
            </span>
          ) : null}
        </span>
      </span>
      <span className={cx("num text-xl font-medium", done ? "text-ink-faint" : "text-ink")}>
        <bdi>{formatNumber(line.qty)}</bdi>
      </span>
    </>
  );
}

/**
 * רשימת ההעברות, מקובצת לפי הסניף שמקבל. בכל שורה: הפריט, מאיפה, וכמה.
 * כשמועבר setDone השורות ניתנות לסימון; בלעדיו הרשימה לקריאה בלבד.
 */
export function TransferList({
  groups,
  stores,
  setDone,
}: {
  groups: TransferGroup[];
  stores: StoreInfo[];
  setDone?: SetLineDoneAction;
}) {
  const nameOf = new Map(stores.map((s) => [s.id, s.name]));

  return (
    <div className="flex flex-col gap-8">
      {groups.map((group) => (
        <section key={group.store.id} aria-label={`העברות אל ${group.store.name}`}>
          <div className="sticky top-0 z-10 flex items-baseline justify-between gap-3 border-b border-line-strong bg-bg py-2">
            <h3 className="text-lg font-bold text-ink">אל {group.store.name}</h3>
            <p className="text-sm text-ink-muted">
              <span className="num">{formatNumber(group.lineCount)}</span> פריטים,{" "}
              <span className="num">{formatNumber(group.units)}</span> יחידות
              {setDone && group.doneCount > 0 ? (
                <>
                  , בוצעו <span className="num">{formatNumber(group.doneCount)}</span>
                </>
              ) : null}
            </p>
          </div>
          <ul className="divide-y divide-line">
            {group.lines.map((line) => {
              const fromName = nameOf.get(line.fromStoreId) ?? `מחסן ${line.fromStoreId}`;
              return (
                <li key={line.key}>
                  {setDone && line.lineId !== null ? (
                    <DoneToggle
                      key={`${line.key}:${line.done}`}
                      lineId={line.lineId}
                      done={line.done}
                      label={`${line.productName}, ${line.qty} יחידות`}
                      action={setDone}
                    >
                      <LineBody line={line} fromName={fromName} done={line.done} />
                    </DoneToggle>
                  ) : (
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-3">
                      <LineBody line={line} fromName={fromName} done={line.done} />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
