import Link from "next/link";
import { formatNumber, formatShekel } from "@/lib/format";
import { Badge, ButtonLink, EmptyState, Pager } from "@/ui";
import { CheckIcon, ChevronDownIcon } from "@/ui/icons";
import type { SupplierSummary } from "../domain/suggestions";
import type { SuppliersToOrderData } from "../types";
import { DataNotesBlock, type StoresGap } from "./data-notes";
import { forItemsText, itemsText } from "./explain";

type Props = {
  data: SuppliersToOrderData;
  basePath?: string;
  /** לתצוגה המקדימה: כתובת אחרת לעמוד הספק. */
  supplierHref?: (supplier: SupplierSummary) => string;
  /** מחסנים שעוד לא סווגו, כשידוע. מוצג כהערה מעל הרשימה. */
  stores?: StoresGap;
};

/** המסך הראשי: ממי צריך להזמין עכשיו. */
export function SuppliersView({ data, basePath = "/procurement", supplierHref, stores }: Props) {
  const hrefOf = supplierHref ?? ((s: SupplierSummary) => `${basePath}/suppliers/${s.supplierId ?? "unknown"}`);

  if (data.totalItems === 0) {
    // כשמחסנים עוד לא סווגו המלאי שלהם לא נספר, ולכן רשימה ריקה אינה אומרת שהכול במלאי.
    const stockUnknown = (stores?.unclassified ?? 0) > 0;
    return (
      <>
        <DataNotesBlock notes={data.notes} stores={stores} storesEffect="ולכן אי אפשר לדעת עדיין מה חסר." />
        {stockUnknown ? (
          <EmptyState title="עוד אין הצעות הזמנה">
            <p>ההצעות נשענות על המלאי בכל המחסנים. אחרי שהמחסנים יסווגו, הרשימה תתמלא לפי המלאי האמיתי.</p>
          </EmptyState>
        ) : (
          <EmptyState
            icon={<CheckIcon />}
            title="אין מה להזמין כרגע"
            action={<ButtonLink href={`${basePath}/stuck`}>לרשימת העודפים</ButtonLink>}
          >
            <p>
              לכל הפריטים שנמכרים יש מלאי ל-<span className="num">{formatNumber(data.settings.reorderDays)}</span> ימים לפחות.
            </p>
            <p>אם זה נראה לא נכון, ייתכן שנתוני המכירות והמלאי מקומקס עוד לא נטענו היום.</p>
          </EmptyState>
        )}
      </>
    );
  }

  return (
    <>
      <header className="flex flex-col gap-2">
        <p className="text-2xl font-bold text-ink">
          {data.totalSuppliers === 1 ? (
            "צריך להזמין מספק אחד"
          ) : (
            <>
              צריך להזמין מ-<span className="num">{formatNumber(data.totalSuppliers)}</span> ספקים
            </>
          )}
        </p>
        <p className="text-ink-muted">
          {itemsText(data.totalItems)}
          {data.urgentItems > 0 ? (
            <>
              , מתוכם <span className="num font-medium text-danger">{formatNumber(data.urgentItems)}</span> דחופים
            </>
          ) : null}
          . בערך{" "}
          <bdi className="num font-medium text-ink">{data.totalAmount === null ? "אין נתון" : formatShekel(data.totalAmount)}</bdi>, לפי מחיר
          הקנייה האחרון.
        </p>
        {data.linesWithoutCost > 0 ? (
          <p className="text-sm text-ink-muted">
            {forItemsText(data.linesWithoutCost)} אין מחיר קנייה, ולכן הסכום לא כולל {data.linesWithoutCost === 1 ? "אותו" : "אותם"}.
          </p>
        ) : null}
      </header>

      <DataNotesBlock notes={data.notes} stores={stores} storesEffect="ולכן המלאי שבהצעות ההזמנה חלקי: פריט יכול להיראות חסר כשהוא נמצא במחסן שלא סווג." />

      <ul className="flex flex-col">
        {data.suppliers.map((supplier) => (
          <li key={supplier.supplierId ?? "unknown"} className="border-b border-line last:border-b-0">
            <Link href={hrefOf(supplier)} className="group flex min-h-16 items-center gap-3 py-3 hover:bg-sunken md:-mx-3 md:rounded-md md:px-3">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center gap-2">
                  <span className="truncate font-medium text-ink">{supplier.supplierName ?? "בלי ספק ידוע"}</span>
                  {supplier.urgentItems > 0 ? <Badge tone="danger">דחוף</Badge> : null}
                </span>
                <span className="text-sm text-ink-muted">
                  {itemsText(supplier.items)}
                  {supplier.urgentItems > 0 ? (
                    <>
                      , <span className="num">{formatNumber(supplier.urgentItems)}</span> דחופים
                    </>
                  ) : null}
                </span>
              </span>
              <bdi className="num shrink-0 text-ink">{supplier.amount === null ? "אין מחיר" : formatShekel(supplier.amount)}</bdi>
              <ChevronDownIcon className="size-5 shrink-0 rotate-90 text-ink-faint" />
            </Link>
          </li>
        ))}
      </ul>

      <Pager page={data.page} pageCount={data.pages} hrefFor={(page) => `${basePath}?page=${page}`} />

      <p className="text-sm text-ink-muted">
        פריט נכנס לרשימה כשהמלאי שלו מספיק לפחות מ-<span className="num">{formatNumber(data.settings.reorderDays)}</span> ימים, לפי קצב המכירה
        ב-<span className="num">{formatNumber(data.settings.windowDays)}</span> הימים האחרונים. הכמות המוצעת מכסה{" "}
        <span className="num">{formatNumber(data.settings.horizonDays)}</span> ימים.
      </p>
    </>
  );
}
