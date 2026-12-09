import { formatDate, formatNumber, formatShekel } from "@/lib/format";
import { Badge, DataList, type DataListColumn } from "@/ui";
import type { OrderDetail, OrderLineView } from "../types";
import { forItemsText, STATUS_LABELS, STATUS_TONES } from "./explain";
import { OrderActions } from "./order-actions";
import { BackLink } from "./order-editor";

/**
 * בהדפסה מוצגת רק ההזמנה עצמה: בלי הניווט, בלי הכפתורים, שחור על לבן.
 * הכלל כאן ולא ב-globals.css כי המודול לא נוגע בקבצים משותפים; כדאי להעביר לשם.
 */
const PRINT_CSS = `
@media print {
  body * { visibility: hidden !important; }
  [data-print-area], [data-print-area] * { visibility: visible !important; color: #000 !important; }
  [data-print-area] { position: absolute; inset: 0 0 auto 0; padding: 0 !important; background: #fff !important; }
  [data-print-area] .ui-datalist, [data-print-area] .ui-datalist tbody { display: table; width: 100%; }
  @page { margin: 16mm; }
}`;

const COLUMNS: Array<DataListColumn<OrderLineView>> = [
  { key: "name", header: "פריט", primary: true, cell: (line) => <span className="break-words">{line.name}</span> },
  { key: "code", header: 'מק"ט', cell: (line) => <span className="num">{line.itemCode ?? "אין"}</span> },
  { key: "qty", header: "כמות", numeric: true, cell: (line) => formatNumber(line.qty) },
  {
    key: "cost",
    header: "מחיר ליחידה",
    numeric: true,
    cell: (line) => <bdi>{line.unitCost === null ? "אין מחיר" : formatShekel(line.unitCost, { agorot: true })}</bdi>,
  },
  {
    key: "total",
    header: 'סה"כ',
    numeric: true,
    cell: (line) => <bdi>{line.unitCost === null ? "אין מחיר" : formatShekel(line.qty * line.unitCost)}</bdi>,
  },
];

/** הזמנה שמורה: צפייה, מצב, ותצוגת הדפסה נקייה לשליחה לספק. */
export function OrderView({ order, basePath = "/procurement" }: { order: OrderDetail; basePath?: string }) {
  return (
    <>
      <style>{PRINT_CSS}</style>
      <BackLink href={`${basePath}/orders`}>לכל ההזמנות</BackLink>

      <div data-print-area className="flex flex-col gap-6">
        <header className="flex flex-col gap-1">
          <p className="text-sm text-ink-muted">
            הזמנה <span className="num">{order.id}</span> מתאריך <span className="num">{formatDate(order.createdAt)}</span>
          </p>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="break-words text-2xl font-bold text-ink">{order.supplierName}</span>
            <Badge tone={STATUS_TONES[order.status]} className="print:hidden">
              {STATUS_LABELS[order.status]}
            </Badge>
          </p>
          <p className="text-ink-muted">
            <span className="num">{formatNumber(order.total.lines)}</span> פריטים, <span className="num">{formatNumber(order.total.units)}</span> יחידות.
            סכום משוער: <bdi className="num font-medium text-ink">{order.total.amount === null ? "אין נתון" : formatShekel(order.total.amount)}</bdi>
            {order.total.linesWithoutCost > 0 ? (
              <>
                {" "}
                ({forItemsText(order.total.linesWithoutCost)} אין מחיר, והסכום לא כולל {order.total.linesWithoutCost === 1 ? "אותו" : "אותם"})
              </>
            ) : null}
          </p>
          {order.status === "sent" && order.sentAt ? (
            <p className="text-sm text-ink-muted print:hidden">
              נשלחה ב-<span className="num">{formatDate(order.sentAt)}</span>. הכמויות שבה נחשבות כמלאי שבדרך ולא יוצעו שוב עד שתסומן כהתקבלה.
            </p>
          ) : null}
          {order.notes ? <p className="text-sm text-ink">{order.notes}</p> : null}
        </header>

        {/* בטלפון: שורה קומפקטית לפריט. במחשב ובהדפסה: טבלה מלאה. */}
        <ul className="flex flex-col md:hidden print:hidden">
          {order.lines.map((line) => (
            <li key={line.productId} className="flex items-start gap-4 border-b border-line py-3 last:border-b-0">
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <p className="break-words font-medium text-ink">{line.name}</p>
                <p className="text-sm text-ink-muted">
                  <span className="num text-ink">{formatNumber(line.qty)}</span> יחידות
                  {line.unitCost === null ? null : (
                    <>
                      , <bdi className="num">{formatShekel(line.unitCost, { agorot: true })}</bdi> ליחידה
                    </>
                  )}
                </p>
              </div>
              <bdi className="num shrink-0 text-ink">{line.unitCost === null ? "אין מחיר" : formatShekel(line.qty * line.unitCost)}</bdi>
            </li>
          ))}
        </ul>
        <div className="hidden md:block print:block">
          <DataList
            caption={`שורות ההזמנה מ${order.supplierName}`}
            columns={COLUMNS}
            rows={order.lines}
            rowKey={(line) => String(line.productId)}
            empty={<p className="text-ink-muted">בהזמנה הזאת אין שורות.</p>}
          />
        </div>
      </div>

      <OrderActions orderId={order.id} status={order.status} exportHref={`${basePath}/orders/${order.id}/export`} />
    </>
  );
}
