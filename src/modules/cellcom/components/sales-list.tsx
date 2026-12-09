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

/** רשימת העסקאות. טבלה במחשב, רשימה קומפקטית בטלפון. מכירה שבוטלה נשארת, עם הסיבה. */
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
      lead: true,
      cell: (sale) => <bdi className={sale.status === "void" ? "text-ink-muted line-through" : undefined}>{formatShekel(sale.amount)}</bdi>,
    },
    {
      key: "imei",
      header: "IMEI",
      cell: (sale) => (sale.serial ? <bdi className="num whitespace-nowrap">{sale.serial}</bdi> : <span className="text-ink-muted">לא נרשם</span>),
    },
    {
      key: "state",
      header: "פעולה",
      noLabel: true,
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
    <DataList compact caption="עסקאות סלקום" columns={columns} rows={rows} rowKey={(sale) => String(sale.id)} />
  );
}
