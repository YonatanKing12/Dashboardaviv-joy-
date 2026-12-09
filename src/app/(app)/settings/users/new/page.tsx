import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { grantAccess } from "@/modules/settings/actions";
import { LoadError } from "@/modules/settings/components/parts";
import { UserNewScreen } from "@/modules/settings/components/users";
import { getEmployeeOptions, getPendingAccounts, getStores, getUsers } from "@/modules/settings/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "מתן גישה" };

export default async function UserNewPage({ searchParams }: { searchParams: Promise<{ account?: string }> }) {
  await requireModule("settings");
  const [{ account }, users, stores, employees, pending] = await Promise.all([
    searchParams,
    getUsers(),
    getStores(),
    getEmployeeOptions(),
    getPendingAccounts(),
  ]);

  const failed = [users, stores, employees].find((r) => !r.ok);
  if (!users.ok || !stores.ok || !employees.ok) {
    return (
      <Page>
        <LoadError message={failed && !failed.ok ? failed.message : ""} retryHref="/settings/users/new" />
      </Page>
    );
  }
  return (
    <UserNewScreen
      basePath="/settings"
      users={users.data}
      stores={stores.data}
      employees={employees.data}
      pending={pending}
      preselected={account}
      action={grantAccess}
    />
  );
}
