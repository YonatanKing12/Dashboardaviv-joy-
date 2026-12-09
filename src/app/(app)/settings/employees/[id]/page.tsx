import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireModule } from "@/lib/auth";
import { saveEmployee } from "@/modules/settings/actions";
import { EmployeeEditScreen } from "@/modules/settings/components/employees";
import { LoadError } from "@/modules/settings/components/parts";
import { getEmployee, getStores, getUsers } from "@/modules/settings/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "עובד" };

export default async function EmployeeEditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireModule("settings");
  const { id } = await params;
  const employeeId = Number(id);
  if (!Number.isInteger(employeeId) || employeeId < 1) notFound();

  const [employee, stores, users] = await Promise.all([getEmployee(employeeId), getStores(), getUsers()]);
  if (!employee.ok || !stores.ok) {
    return (
      <Page>
        <LoadError
          message={!employee.ok ? employee.message : !stores.ok ? stores.message : ""}
          retryHref={`/settings/employees/${employeeId}`}
        />
      </Page>
    );
  }
  if (!employee.data) notFound();

  return (
    <EmployeeEditScreen
      basePath="/settings"
      employee={employee.data}
      stores={stores.data}
      linkedUser={users.ok ? users.data.find((u) => u.employee_id === employeeId) : undefined}
      action={saveEmployee}
    />
  );
}
