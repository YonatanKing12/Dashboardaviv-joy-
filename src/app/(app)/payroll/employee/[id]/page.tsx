import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { Page } from "@/ui";
import { EmployeeDetail } from "@/modules/payroll/components/owner-pages";
import { getEmployeePayroll } from "@/modules/payroll/queries";

export const metadata: Metadata = { title: "פירוט שכר" };

export default async function EmployeePayrollPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ period?: string }>;
}) {
  await requireRole("owner");
  const [{ id }, { period: periodText }] = await Promise.all([params, searchParams]);
  const employeeId = Number(id);
  const periodId = Number(periodText);
  if (!Number.isInteger(employeeId) || employeeId <= 0) notFound();

  const screen = await getEmployeePayroll(employeeId, Number.isInteger(periodId) && periodId > 0 ? periodId : null);
  if (!screen) notFound();

  return (
    <Page>
      <EmployeeDetail row={screen.row} period={screen.period} adjustments={screen.adjustments} backHref={`/payroll?period=${screen.period.id}`} />
    </Page>
  );
}
