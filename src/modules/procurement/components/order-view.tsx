import { formatDate, formatNumber, formatShekel } from "@/lib/format";
import { BackLink, Badge, DataList, type DataListColumn } from "@/ui";
import type { OrderDetail, OrderLineView } from "../types";
import { forItemsText, STATUS_LABELS, STATUS_TONES } from "./explain";
import { OrderActions } from "./order-actions";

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
    lead: true,
    cell: (line) => <bdi>{line.unitCost === null ? "אין מחיר" : formatShekel(line.qty * line.unitCost)}</bdi>,
  },
];

/** הזמנה שמורה: צפייה, מצב, ותצוגת הדפסה נקייה לשליחה לספק. */
export function OrderView({ order, basePath = "/procurement" }: { order: OrderDetail; basePath?: string }) {
  return (
    <>
      <BackLink href={`${basePath}/orders`}>לכל ההזמנות</BackLink>

      {/* print-area (globals.css): בהדפסה מוצגת רק ההזמנה עצמה, בלי הניווט והכפתורים. */}
      <div className="print-area flex flex-col gap-6">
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

        <DataList
          compact
          caption={`שורות ההזמנה מ${order.supplierName}`}
          columns={COLUMNS}
          rows={order.lines}
          rowKey={(line) => String(line.productId)}
          empty={<p className="text-ink-muted">בהזמנה הזאת אין שורות.</p>}
        />
      </div>

      <OrderActions orderId={order.id} status={order.status} exportHref={`${basePath}/orders/${order.id}/export`} />
    </>
  );
}
