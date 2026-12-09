import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireModule } from "@/lib/auth";
import { saveStore } from "@/modules/settings/actions";
import { LoadError } from "@/modules/settings/components/parts";
import { StoreEditScreen } from "@/modules/settings/components/stores";
import { getStores } from "@/modules/settings/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "מחסן" };

export default async function StoreEditPage({ params }: { params: Promise<{ id: string }> }) {
  await requireModule("settings");
  const { id } = await params;
  const storeId = Number(id);
  if (!Number.isInteger(storeId) || storeId < 1) notFound();

  const stores = await getStores();
  if (!stores.ok) {
    return (
      <Page>
        <LoadError message={stores.message} retryHref={`/settings/stores/${storeId}`} />
      </Page>
    );
  }
  const store = stores.data.find((s) => s.id === storeId);
  if (!store) notFound();

  return <StoreEditScreen basePath="/settings" store={store} stores={stores.data} action={saveStore} />;
}
