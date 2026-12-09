import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { LoadError } from "@/modules/settings/components/parts";
import { UsersScreen } from "@/modules/settings/components/users";
import { pendingAccounts } from "@/modules/settings/domain/users";
import { getAuthAccounts, getStores, getUsers } from "@/modules/settings/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "משתמשים" };

export default async function UsersPage() {
  await requireModule("settings");
  const [users, stores, accounts] = await Promise.all([getUsers(), getStores(), getAuthAccounts()]);

  if (!users.ok) {
    return (
      <Page>
        <LoadError message={users.message} retryHref="/settings/users" />
      </Page>
    );
  }
  return (
    <UsersScreen
      basePath="/settings"
      users={users.data}
      stores={stores.ok ? stores.data : []}
      accounts={accounts}
      pending={accounts === null ? null : pendingAccounts(accounts)}
    />
  );
}
