import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { ProcurementNav } from "@/modules/procurement/components/procurement-nav";
import { SettingsForm } from "@/modules/procurement/components/settings-form";
import { getProcurementSettings } from "@/modules/procurement/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "הגדרות הרכש" };

export default async function ProcurementSettingsPage() {
  await requireModule("procurement");
  const data = await getProcurementSettings();

  return (
    <Page>
      <ProcurementNav active="settings" />
      <SettingsForm key={data.fields.map((field) => field.value).join("-")} data={data} />
    </Page>
  );
}
