import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { Page } from "@/ui";
import { ManagerView } from "@/modules/payroll/components/manager-view";
import { OwnerPayroll } from "@/modules/payroll/components/owner-pages";
import { MANAGER_NAV, OWNER_NAV, PayrollNav } from "@/modules/payroll/components/payroll-nav";
import { getManagerScreen, getPayrollScreen } from "@/modules/payroll/queries";

export const metadata: Metadata = { title: "שכר" };

function periodParam(value: string | string[] | undefined): number | null {
  const n = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export default async function PayrollPage({ searchParams }: { searchParams: Promise<{ period?: string | string[] }> }) {
  const user = await requireModule("payroll");

  // מנהל: הסניף שלו והשכר של עצמו. לא רשימת שכר.
  if (user.role !== "owner") {
    const screen = await getManagerScreen();
    return (
      <Page>
        <PayrollNav items={MANAGER_NAV} current="/payroll" />
        <ManagerView screen={screen} />
      </Page>
    );
  }

  const { period: requested } = await searchParams;
  const screen = await getPayrollScreen(periodParam(requested));
  const { period } = screen;

  return (
    <Page>
      <PayrollNav items={OWNER_NAV} current="/payroll" />
      <OwnerPayroll
        screen={screen}
        basePath="/payroll"
        exportHref={`/payroll/export?period=${period?.id ?? ""}`}
        rulesHref={period ? `/payroll/rules?period=${period.id}` : "/payroll/rules"}
      />
    </Page>
  );
}
