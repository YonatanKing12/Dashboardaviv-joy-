import { Section } from "@/ui";
import type { MonthSummary as Summary } from "../domain/commission";
import type { CellcomSaleRow, Named } from "../types";
import { MonthSummary } from "./month-summary";
import { Pager } from "./pager";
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
  hrefForPage: (page: number) => string;
};

/** מסך המכירות: סיכום החודש למעלה, ומתחתיו העסקאות עם סינון ודפדוף. */
export function SalesScreen(props: Props) {
  const filtered = props.filter.storeId !== null || props.filter.employeeId !== null;
  return (
    <>
      {props.loadError ? (
        <p role="alert" className="rounded-md bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
          חלק מהנתונים לא נטענו, ולכן ייתכן שהמספרים כאן חלקיים. כדאי לרענן את המסך.
        </p>
      ) : null}
      <MonthSummary
        summary={props.summary}
        monthLabel={props.monthLabel}
        isCurrentMonth={props.isCurrentMonth}
        ratesHref={props.isOwner ? props.ratesHref : undefined}
      />
      <Section title="עסקאות">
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
        <Pager page={props.sales.page} pageCount={props.sales.pageCount} total={props.sales.total} hrefFor={props.hrefForPage} />
      </Section>
    </>
  );
}
