import { formatDate, formatShekel } from "@/lib/format";
import { Badge, DataList, EmptyState, type DataListColumn } from "@/ui";
import { CellcomIcon } from "@/ui/icons";
import { paymentLabel } from "../domain/sale";
import type { CellcomSaleRow } from "../types";
import { VoidSaleButton } from "./void-sale-button";

type Props = {
  rows: CellcomSaleRow[];
  storeNames: Record<number, string>;
  employeeNames: Record<number, string>;
  /** בעלים רואה כמה סניפים, ולכן גם את עמודת הסניף. */
  showStore: boolean;
  /** מוצג כשהרשימה ריקה. */
  filtered: boolean;
};

/** רשימת העסקאות. טבלה במחשב, רשימה בטלפון. מכירה שבוטלה נשארת, עם הסיבה. */
export function SalesList({ rows, storeNames, employeeNames, showStore, filtered }: Props) {
  const employeeName = (id: number) => employeeNames[id] ?? "עובד לא מזוהה";
  const columns: Array<DataListColumn<CellcomSaleRow>> = [
    {
      key: "model",
      header: "דגם",
      primary: true,
      cell: (sale) => (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className={sale.status === "void" ? "break-words text-ink-muted line-through" : "break-words"}>{sale.model_text}</span>
          {sale.status === "void" ? <Badge tone="danger">בוטלה</Badge> : null}
        </span>
      ),
    },
    { key: "date", header: "תאריך", numeric: true, cell: (sale) => formatDate(sale.sale_date) },
    {
      key: "agent",
      header: showStore ? "סוכן וסניף" : "סוכן",
      cell: (sale) =>
        showStore ? `${employeeName(sale.employee_id)}, ${storeNames[sale.store_id] ?? "סניף לא מזוהה"}` : employeeName(sale.employee_id),
    },
    {
      key: "amount",
      header: "סכום",
      numeric: true,
      cell: (sale) => <bdi>{formatShekel(sale.amount)}</bdi>,
    },
    {
      key: "imei",
      header: "IMEI",
      cell: (sale) => (sale.serial ? <bdi className="num whitespace-nowrap">{sale.serial}</bdi> : <span className="text-ink-muted">לא נרשם</span>),
    },
    {
      key: "state",
      header: "פעולה",
      cell: (sale) =>
        sale.status === "void" ? (
          <span className="text-ink-muted">{sale.void_reason ?? "בוטלה"}</span>
        ) : (
          voidControl(sale)
        ),
    },
  ];

  function voidControl(sale: CellcomSaleRow) {
    const payment = paymentLabel(sale.payment_type);
    return (
      <VoidSaleButton
        saleId={sale.id}
        description={`${sale.model_text}, ${formatDate(sale.sale_date)}, ${employeeName(sale.employee_id)}${payment ? `, ${payment}` : ""}`}
      />
    );
  }

  if (rows.length === 0) {
    return (
      <EmptyState icon={<CellcomIcon />} title={filtered ? "אין עסקאות שמתאימות לסינון" : "עוד לא נרשמו מכירות בחודש הזה"}>
        {filtered ? (
          <p>אפשר לבחור חודש, סניף או סוכן אחר.</p>
        ) : (
          <>
            <p>מכירות סלקום לא מגיעות מקומקס. כל סוכן רושם את המכירות שלו מהטלפון, במסך &quot;האזור שלי&quot;.</p>
            <p>מכירה שנרשמת מופיעה כאן מיד.</p>
          </>
        )}
      </EmptyState>
    );
  }

  return (
    <>
      {/* טלפון: שלוש שורות לעסקה, במקום זוג תווית וערך לכל עמודה */}
      <ul className="flex flex-col md:hidden" aria-label="עסקאות סלקום">
        {rows.map((sale) => {
          const isVoid = sale.status === "void";
          return (
            <li key={sale.id} className="flex flex-col gap-1 border-b border-line py-3 last:border-b-0">
              <div className="flex items-baseline justify-between gap-4">
                <span className={isVoid ? "min-w-0 break-words text-ink-muted line-through" : "min-w-0 break-words font-medium text-ink"}>
                  {sale.model_text}
                </span>
                <bdi className={isVoid ? "num shrink-0 text-ink-muted line-through" : "num shrink-0 text-ink"}>{formatShekel(sale.amount)}</bdi>
              </div>
              <p className="text-sm text-ink-muted">
                <span className="num">{formatDate(sale.sale_date)}</span>
                <span className="ms-3">
                  {employeeName(sale.employee_id)}
                  {showStore ? `, ${storeNames[sale.store_id] ?? "סניף לא מזוהה"}` : ""}
                </span>
              </p>
              <div className="flex min-h-touch items-center justify-between gap-3 text-sm text-ink-muted">
                {sale.serial ? <bdi className="num">{sale.serial}</bdi> : <span>IMEI לא נרשם</span>}
                {isVoid ? <Badge tone="danger">בוטלה</Badge> : voidControl(sale)}
              </div>
              {isVoid && sale.void_reason ? <p className="text-sm text-ink-muted">סיבת הביטול: {sale.void_reason}</p> : null}
            </li>
          );
        })}
      </ul>
      <div className="hidden md:block">
        <DataList caption="עסקאות סלקום" columns={columns} rows={rows} rowKey={(sale) => String(sale.id)} />
      </div>
    </>
  );
}
