import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { saveSetting } from "@/modules/settings/actions";
import { GeneralScreen } from "@/modules/settings/components/general";
import { LoadError } from "@/modules/settings/components/parts";
import { getSettings } from "@/modules/settings/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "הגדרות כלליות" };

export default async function GeneralSettingsPage() {
  await requireModule("settings");
  const settings = await getSettings();
  if (!settings.ok) {
    return (
      <Page>
        <LoadError message={settings.message} retryHref="/settings/general" />
      </Page>
    );
  }
  return <GeneralScreen basePath="/settings" settings={settings.data} action={saveSetting} />;
}
