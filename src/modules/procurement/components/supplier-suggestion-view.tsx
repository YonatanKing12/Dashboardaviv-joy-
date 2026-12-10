import { formatNumber } from "@/lib/format";
import { BackLink, ButtonLink, EmptyState } from "@/ui";
import { CheckIcon } from "@/ui/icons";
import type { SupplierSuggestionData } from "../types";
import { DataNotesBlock, type StoresGap } from "./data-notes";
import { OrderEditor } from "./order-editor";

/** הצעת ההזמנה לספק אחד. */
export function SupplierSuggestionView({
  data,
  basePath = "/procurement",
  stores,
}: {
  data: SupplierSuggestionData;
  basePath?: string;
  /** מחסנים שעוד לא סווגו, כשידוע. מוצג כהערה מעל הרשימה. */
  stores?: StoresGap;
}) {
  const urgent = data.lines.filter((line) => line.urgency === "urgent").length;
  return (
    <>
      <header className="flex flex-col gap-1">
        <BackLink href={basePath}>לכל הספקים</BackLink>
        <p className="break-words text-2xl font-bold text-ink">{data.supplierName}</p>
        {data.lines.length > 0 ? (
          <p className="text-ink-muted">
            מומלץ להזמין <span className="num">{formatNumber(data.lines.length)}</span> פריטים
            {urgent > 0 ? (
              <>
                , <span className="num font-medium text-danger">{formatNumber(urgent)}</span> מהם דחופים
              </>
            ) : null}
            . אפשר לשנות כמות או להסיר פריט לפני השמירה.
          </p>
        ) : null}
      </header>

      <DataNotesBlock notes={data.notes} stores={stores} storesEffect="ולכן המלאי שבהצעה חלקי: פריט יכול להיראות חסר כשהוא נמצא במחסן שלא סווג." />

      {data.lines.length === 0 ? (
        <EmptyState icon={<CheckIcon />} title="אין מה להזמין מהספק הזה כרגע" action={<ButtonLink href={basePath}>לכל הספקים</ButtonLink>}>
          <p>
            לכל הפריטים שלו שנמכרים יש מלאי ל-<span className="num">{formatNumber(data.settings.reorderDays)}</span> ימים לפחות, או שהם כבר בדרך בהזמנה
            שנשלחה.
          </p>
        </EmptyState>
      ) : (
        <OrderEditor
          key={data.lines.map((line) => line.productId).join("-")}
          supplierId={data.supplierId}
          lines={data.lines}
          offers={data.offers}
          horizonDays={data.settings.horizonDays}
          ordersPath={`${basePath}/orders`}
        />
      )}
    </>
  );
}
