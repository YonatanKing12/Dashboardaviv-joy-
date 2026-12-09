import Link from "next/link";
import { formatDate, formatNumber, formatShekel } from "@/lib/format";
import { Badge, ButtonLink, EmptyState } from "@/ui";
import { ProcurementIcon } from "@/ui/icons";
import type { OrdersData } from "../types";
import { STATUS_LABELS, STATUS_TONES } from "./explain";
import { Pager } from "./pager";

/** הזמנות שמורות, החדשות קודם. */
export function OrdersView({ data, basePath = "/procurement" }: { data: OrdersData; basePath?: string }) {
  if (data.orders.length === 0) {
    return (
      <EmptyState
        icon={<ProcurementIcon />}
        title="עוד לא נשמרה הזמנה"
        action={
          <ButtonLink href={basePath} variant="primary">
            לספקים שצריך להזמין מהם
          </ButtonLink>
        }
      >
        <p>בוחרים ספק, בודקים את הכמויות המוצעות ושומרים. ההזמנה תופיע כאן, מוכנה להדפסה ולשליחה לספק.</p>
      </EmptyState>
    );
  }

  return (
    <>
      <ul className="flex flex-col">
        {data.orders.map((order) => (
          <li key={order.id} className="border-b border-line last:border-b-0">
            <Link href={`${basePath}/orders/${order.id}`} className="flex min-h-16 items-center gap-3 py-3 hover:bg-sunken md:-mx-3 md:rounded-md md:px-3">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex items-center gap-2">
                  <span className="truncate font-medium text-ink">{order.supplierName}</span>
                  <Badge tone={STATUS_TONES[order.status]}>{STATUS_LABELS[order.status]}</Badge>
                </span>
                <span className="text-sm text-ink-muted">
                  <span className="num">{formatDate(order.createdAt)}</span>, <span className="num">{formatNumber(order.total.lines)}</span> פריטים
                </span>
              </span>
              <bdi className="num shrink-0 text-ink">{order.total.amount === null ? "אין מחיר" : formatShekel(order.total.amount)}</bdi>
            </Link>
          </li>
        ))}
      </ul>
      <Pager page={data.page} pages={data.pages} hrefFor={(page) => `${basePath}/orders?page=${page}`} />
    </>
  );
}
