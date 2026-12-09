import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { EmployeesScreen } from "@/modules/settings/components/employees";
import { LoadError } from "@/modules/settings/components/parts";
import { cleanSearch, parsePage } from "@/modules/settings/domain/employees";
import { getEmployeesPage, getStores, getUsers } from "@/modules/settings/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "עובדים" };

export default async function EmployeesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; inactive?: string; page?: string }>;
}) {
  await requireModule("settings");
  const params = await searchParams;
  const search = cleanSearch(params.q);
  const showInactive = params.inactive === "1";

  const [result, stores, users] = await Promise.all([
    getEmployeesPage({ search, showInactive, page: parsePage(params.page) }),
    getStores(),
    getUsers(),
  ]);

  if (!result.ok) {
    return (
      <Page>
        <LoadError message={result.message} retryHref="/settings/employees" />
      </Page>
    );
  }
  return (
    <EmployeesScreen
      basePath="/settings"
      result={result.data}
      stores={stores.ok ? stores.data : []}
      linkedEmployeeIds={users.ok ? users.data.flatMap((u) => (u.employee_id === null ? [] : [u.employee_id])) : []}
      search={search}
      showInactive={showInactive}
    />
  );
}
