import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireModule } from "@/lib/auth";
import { updateUser } from "@/modules/settings/actions";
import { LoadError } from "@/modules/settings/components/parts";
import { UserEditScreen } from "@/modules/settings/components/users";
import { accountInfoById, isAccountId } from "@/modules/settings/domain/users";
import { getAuthAccounts, getEmployeeOptions, getStores, getUsers } from "@/modules/settings/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "משתמש" };

export default async function UserEditPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireModule("settings");
  const { id } = await params;
  if (!isAccountId(id)) notFound();

  const [users, stores, employees, accounts] = await Promise.all([
    getUsers(),
    getStores(),
    getEmployeeOptions(),
    getAuthAccounts(),
  ]);
  const failed = [users, stores, employees].find((r) => !r.ok);
  if (!users.ok || !stores.ok || !employees.ok) {
    return (
      <Page>
        <LoadError message={failed && !failed.ok ? failed.message : ""} retryHref={`/settings/users/${id}`} />
      </Page>
    );
  }

  const user = users.data.find((u) => u.user_id === id.toLowerCase());
  if (!user) notFound();

  return (
    <UserEditScreen
      basePath="/settings"
      user={user}
      users={users.data}
      stores={stores.data}
      employees={employees.data}
      actorId={actor.id}
      account={accounts === null ? null : (accountInfoById(accounts).get(user.user_id) ?? null)}
      action={updateUser}
    />
  );
}
