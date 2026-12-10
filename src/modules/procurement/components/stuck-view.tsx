import { formatNumber, formatShekel } from "@/lib/format";
import { Badge, EmptyState, Pager } from "@/ui";
import { CheckIcon } from "@/ui/icons";
import type { StuckData } from "../types";
import { DataNotesBlock, type StoresGap } from "./data-notes";
import { explainStuck, forItemsText, itemsText, STUCK_LABELS } from "./explain";

/** עודפים ומלאי שלא זז: רשימה אחת, לפי הכסף שתקוע. */
export function StuckView({
  data,
  basePath = "/procurement",
  stores,
}: {
  data: StuckData;
  basePath?: string;
  /** מחסנים שעוד לא סווגו, כשידוע. מוצג כהערה מעל הרשימה. */
  stores?: StoresGap;
}) {
  const { totals, settings } = data;

  if (totals.items === 0) {
    // כשמחסנים עוד לא סווגו המלאי שלהם לא נספר, ולכן רשימה ריקה אינה אומרת שאין עודפים.
    const stockUnknown = (stores?.unclassified ?? 0) > 0;
    return (
      <>
        <DataNotesBlock notes={data.notes} stores={stores} storesEffect="ולכן אי אפשר לדעת עדיין אילו עודפים יש." />
        {stockUnknown ? (
          <EmptyState title="עוד אין רשימת עודפים">
            <p>הרשימה נשענת על המלאי בכל המחסנים. אחרי שהמחסנים יסווגו, היא תתמלא לפי המלאי האמיתי.</p>
          </EmptyState>
        ) : (
          <EmptyState icon={<CheckIcon />} title="אין עודפים ואין מלאי שלא זז">
            <p>
              אין פריט עם מלאי ל-יותר מ-<span className="num">{formatNumber(settings.overstockDays)}</span> ימים, ואין פריט במלאי שלא נמכר{" "}
              <span className="num">{formatNumber(settings.deadDays)}</span> ימים.
            </p>
            <p>אם זה נראה לא נכון, ייתכן שנתוני המלאי מקומקס עוד לא נטענו.</p>
          </EmptyState>
        )}
      </>
    );
  }

  return (
    <>
      <header className="flex flex-col gap-2">
        <p className="text-ink-muted">כסף שתקוע במלאי</p>
        <p className="num text-stat font-medium tracking-tight text-ink">
          <bdi>{totals.value === null ? "אין נתון" : formatShekel(totals.value)}</bdi>
        </p>
        <p className="text-ink-muted">
          <bdi className="num text-ink">{formatShekel(totals.notMovingValue ?? 0)}</bdi> במלאי שלא זז, ו-
          <bdi className="num text-ink">{formatShekel(totals.overstockValue ?? 0)}</bdi> בעודפים. {itemsText(totals.items)}.
        </p>
        <p className="text-sm text-ink-muted">הסכום מחושב לפי מחיר הקנייה האחרון של כל פריט.</p>
        {totals.itemsWithoutCost > 0 ? (
          <p className="text-sm text-ink-muted">
            {forItemsText(totals.itemsWithoutCost)} (<span className="num">{formatNumber(totals.unitsWithoutCost)}</span> יחידות) אין מחיר קנייה, ולכן הסכום לא
            כולל {totals.itemsWithoutCost === 1 ? "אותו" : "אותם"}. בלי מחיר: בסוף הרשימה.
          </p>
        ) : null}
      </header>

      <DataNotesBlock notes={data.notes} stores={stores} storesEffect="ולכן רשימת העודפים והמלאי שלא זז חלקית." />

      <ul className="flex flex-col">
        {data.lines.map((line) => (
          <li key={line.productId} className="flex items-start gap-4 border-b border-line py-3.5 last:border-b-0">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="break-words font-medium text-ink">{line.name}</p>
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-muted">
                <Badge tone={line.kind === "not_moving" ? "danger" : "warning"}>{STUCK_LABELS[line.kind]}</Badge>
                <span>{explainStuck(line)}</span>
              </p>
              <p className="text-sm text-ink-muted">
                במלאי <span className="num">{formatNumber(line.stockQty)}</span>
                {line.kind === "overstock" ? (
                  <>
                    , מתוכם <span className="num">{formatNumber(line.stuckQty)}</span> עודפים
                  </>
                ) : null}
                {line.supplierName ? <>. {line.supplierName}</> : null}
              </p>
            </div>
            <bdi className="num shrink-0 pt-0.5 text-ink">{line.stuckValue === null ? "אין מחיר" : formatShekel(line.stuckValue)}</bdi>
          </li>
        ))}
      </ul>

      <Pager page={data.page} pageCount={data.pages} hrefFor={(page) => `${basePath}/stuck?page=${page}`} />

      <p className="text-sm text-ink-muted">
        לא זז: יש מלאי, ואין מכירה כבר יותר מ-<span className="num">{formatNumber(settings.deadDays)}</span> ימים. עודף: המלאי מספיק ליותר מ-
        <span className="num">{formatNumber(settings.overstockDays)}</span> ימים, והסכום הוא רק של היחידות שמעבר לזה. פריט שנקלט לראשונה ב-
        <span className="num">{formatNumber(settings.newProductGraceDays)}</span> הימים האחרונים לא נכלל.
      </p>
    </>
  );
}
