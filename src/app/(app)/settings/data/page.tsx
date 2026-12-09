import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { DataStatusScreen } from "@/modules/settings/components/data-status";
import { LoadError } from "@/modules/settings/components/parts";
import { getDataStatus } from "@/modules/settings/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "מצב הנתונים" };

export default async function DataStatusPage() {
  await requireModule("settings");
  const status = await getDataStatus();
  if (!status.ok) {
    return (
      <Page>
        <LoadError message={status.message} retryHref="/settings/data" />
      </Page>
    );
  }
  return <DataStatusScreen basePath="/settings" status={status.data} now={new Date()} />;
}
