import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { LoadError } from "@/modules/settings/components/parts";
import { UsersScreen } from "@/modules/settings/components/users";
import { getPendingAccounts, getStores, getUsers } from "@/modules/settings/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "משתמשים" };

export default async function UsersPage() {
  await requireModule("settings");
  const [users, stores, pending] = await Promise.all([getUsers(), getStores(), getPendingAccounts()]);

  if (!users.ok) {
    return (
      <Page>
        <LoadError message={users.message} retryHref="/settings/users" />
      </Page>
    );
  }
  return <UsersScreen basePath="/settings" users={users.data} stores={stores.ok ? stores.data : []} pending={pending} />;
}
