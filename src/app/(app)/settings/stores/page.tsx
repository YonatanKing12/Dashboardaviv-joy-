import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { LoadError } from "@/modules/settings/components/parts";
import { StoresScreen } from "@/modules/settings/components/stores";
import { getStores } from "@/modules/settings/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "סניפים ומחסנים" };

export default async function StoresPage() {
  await requireModule("settings");
  const stores = await getStores();
  if (!stores.ok) {
    return (
      <Page>
        <LoadError message={stores.message} retryHref="/settings/stores" />
      </Page>
    );
  }
  return <StoresScreen basePath="/settings" stores={stores.data} />;
}
