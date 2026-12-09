import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { Page } from "@/ui";
import { cellcomHrefs } from "@/modules/cellcom/components/nav-hrefs";
import { SalesScreen } from "@/modules/cellcom/components/sales-screen";
import { SectionNav } from "@/modules/cellcom/components/section-nav";
import { isMonthKey, monthLabel, monthOf, recentMonths } from "@/modules/cellcom/domain/commission";
import { todayInIsrael } from "@/modules/cellcom/domain/sale";
import { getLookups, getMonthOverview, listSales } from "@/modules/cellcom/queries";

export const metadata: Metadata = { title: "סלקום" };

type Search = { month?: string; store?: string; agent?: string; page?: string };

function toId(value: string | undefined): number | null {
  const id = Number(value);
  return value && Number.isInteger(id) && id > 0 ? id : null;
}

/** מכירות סלקום: סיכום החודש ורשימת העסקאות. */
export default async function CellcomPage({ searchParams }: { searchParams: Promise<Search> }) {
  const user = await requireModule("cellcom");
  const params = await searchParams;
  const isOwner = user.role === "owner";

  const currentMonth = monthOf(todayInIsrael());
  const month = isMonthKey(params.month) ? params.month : currentMonth;
  const filter = {
    month,
    // מנהל רואה רק את הסניף שלו; המסד אוכף, והסינון כאן רק לבעלים.
    storeId: isOwner ? toId(params.store) : null,
    employeeId: toId(params.agent),
  };
  const page = toId(params.page) ?? 1;

  const [overview, sales, lookups] = await Promise.all([
    getMonthOverview(filter),
    listSales({ ...filter, page }),
    getLookups(),
  ]);

  const scopeStore = isOwner ? filter.storeId : user.branchId;
  const employees = lookups.employees.filter(
    (e) => (e.isActive || e.id === filter.employeeId) && (scopeStore === null || e.storeId === scopeStore),
  );
  const months = recentMonths(currentMonth, 13);
  if (!months.includes(month)) months.push(month);

  const hrefForPage = (target: number) => {
    const query = new URLSearchParams({ month });
    if (filter.storeId !== null) query.set("store", String(filter.storeId));
    if (filter.employeeId !== null) query.set("agent", String(filter.employeeId));
    if (target > 1) query.set("page", String(target));
    return `/cellcom?${query.toString()}`;
  };

  return (
    <Page>
      <SectionNav current="sales" hrefs={cellcomHrefs(user.role)} />
      <SalesScreen
        summary={overview.summary}
        monthLabel={monthLabel(month)}
        isCurrentMonth={month === currentMonth}
        months={months.map((key) => ({ key, label: monthLabel(key) }))}
        filter={filter}
        branches={lookups.branches}
        employees={employees}
        storeNames={Object.fromEntries(lookups.stores.map((s) => [s.id, s.short_name || s.name]))}
        employeeNames={Object.fromEntries(lookups.employees.map((e) => [e.id, e.name]))}
        isOwner={isOwner}
        sales={sales}
        loadError={overview.loadError || sales.loadError}
        filterAction="/cellcom"
        ratesHref="/cellcom/settings"
        newSaleHref="/cellcom/new"
        hrefForPage={hrefForPage}
      />
    </Page>
  );
}
