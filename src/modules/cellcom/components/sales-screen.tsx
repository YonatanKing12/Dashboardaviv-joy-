import { formatNumber } from "@/lib/format";
import { ButtonLink, Notice, Num, Pager, Section } from "@/ui";
import type { MonthSummary as Summary } from "../domain/commission";
import type { CellcomSaleRow, Named } from "../types";
import { MonthSummary } from "./month-summary";
import { SalesFilter } from "./sales-filter";
import { SalesList } from "./sales-list";

type Props = {
  summary: Summary;
  monthLabel: string;
  isCurrentMonth: boolean;
  months: Array<{ key: string; label: string }>;
  filter: { month: string; storeId: number | null; employeeId: number | null };
  branches: Named[];
  employees: Named[];
  storeNames: Record<number, string>;
  employeeNames: Record<number, string>;
  isOwner: boolean;
  sales: { rows: CellcomSaleRow[]; total: number; page: number; pageCount: number };
  loadError: boolean;
  filterAction: string;
  filterHidden?: Record<string, string>;
  ratesHref?: string;
  /** קישור לטופס "מכירה בשביל עובד" (מנהל ובעלים). */
  newSaleHref?: string;
  hrefForPage: (page: number) => string;
};

/** מסך המכירות: סיכום החודש למעלה, ומתחתיו העסקאות עם סינון ודפדוף. */
export function SalesScreen(props: Props) {
  const filtered = props.filter.storeId !== null || props.filter.employeeId !== null;
  return (
    <>
      {props.loadError ? (
        <Notice tone="danger" role="alert">
          חלק מהנתונים לא נטענו, ולכן ייתכן שהמספרים כאן חלקיים. כדאי לרענן את המסך.
        </Notice>
      ) : null}
      <MonthSummary
        summary={props.summary}
        monthLabel={props.monthLabel}
        isCurrentMonth={props.isCurrentMonth}
        ratesHref={props.isOwner ? props.ratesHref : undefined}
      />
      <Section
        title="עסקאות"
        aside={
          props.newSaleHref ? (
            <ButtonLink href={props.newSaleHref} variant="secondary" size="sm">
              רישום מכירה לעובד
            </ButtonLink>
          ) : undefined
        }
      >
        <SalesFilter
          action={props.filterAction}
          hidden={props.filterHidden}
          months={props.months}
          branches={props.isOwner ? props.branches : []}
          employees={props.employees}
          value={props.filter}
        />
        <SalesList
          rows={props.sales.rows}
          storeNames={props.storeNames}
          employeeNames={props.employeeNames}
          showStore={props.isOwner}
          filtered={filtered}
        />
        <Pager
          page={props.sales.page}
          pageCount={props.sales.pageCount}
          hrefFor={props.hrefForPage}
          scroll={false}
          summary={
            props.sales.total > 0 ? (
              <>
                <Num>{formatNumber(props.sales.total)}</Num> {props.sales.total === 1 ? "עסקה" : "עסקאות"}
              </>
            ) : undefined
          }
        />
      </Section>
    </>
  );
}
