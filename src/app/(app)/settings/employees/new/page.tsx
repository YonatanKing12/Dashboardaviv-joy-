import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { saveEmployee } from "@/modules/settings/actions";
import { EmployeeEditScreen } from "@/modules/settings/components/employees";
import { LoadError } from "@/modules/settings/components/parts";
import { getStores } from "@/modules/settings/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "הוספת עובד" };

export default async function EmployeeNewPage() {
  await requireModule("settings");
  const stores = await getStores();
  if (!stores.ok) {
    return (
      <Page>
        <LoadError message={stores.message} retryHref="/settings/employees/new" />
      </Page>
    );
  }
  return <EmployeeEditScreen basePath="/settings" stores={stores.data} action={saveEmployee} />;
}
