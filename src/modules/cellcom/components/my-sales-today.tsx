import { formatNumber, formatShekel } from "@/lib/format";
import { Badge, Section } from "@/ui";
import { imeiTail } from "../domain/imei";
import { paymentLabel } from "../domain/sale";
import type { CellcomSaleRow } from "../types";

const timeFormat = new Intl.DateTimeFormat("he-IL", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Jerusalem" });

/** המכירות שהסוכן רשם היום, מהחדשה לישנה. */
export function MySalesToday({ sales }: { sales: CellcomSaleRow[] }) {
  const active = sales.filter((s) => s.status === "active");
  return (
    <Section
      title="המכירות שלי היום"
      aside={
        active.length > 0 ? (
          <span className="text-sm text-ink-muted">
            <span className="num">{formatNumber(active.length)}</span> {active.length === 1 ? "מכירה" : "מכירות"}
          </span>
        ) : null
      }
    >
      {sales.length === 0 ? (
        <p className="text-ink-muted">עוד לא נרשמה מכירה היום. מכירה שתישמר תופיע כאן.</p>
      ) : (
        <ul className="flex flex-col">
          {sales.map((sale) => {
            const payment = paymentLabel(sale.payment_type);
            const tail = imeiTail(sale.serial);
            return (
              <li key={sale.id} className="flex flex-col gap-1 border-b border-line py-3 last:border-b-0">
                <div className="flex items-baseline justify-between gap-4">
                  <span className={sale.status === "void" ? "min-w-0 break-words text-ink-muted line-through" : "min-w-0 break-words font-medium text-ink"}>
                    {sale.model_text}
                  </span>
                  <bdi className="num shrink-0 text-ink">{formatShekel(sale.amount)}</bdi>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
                  <span className="num">{timeFormat.format(new Date(sale.created_at))}</span>
                  {payment ? <span>{payment}</span> : null}
                  {tail ? (
                    <span>
                      IMEI שמסתיים ב-<bdi className="num">{tail}</bdi>
                    </span>
                  ) : null}
                  {sale.status === "void" ? <Badge tone="danger">בוטלה</Badge> : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
