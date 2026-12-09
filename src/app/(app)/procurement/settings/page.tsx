import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { ProcurementNav } from "@/modules/procurement/components/procurement-nav";
import { SettingsForm } from "@/modules/procurement/components/settings-form";
import { ExcludedList } from "@/modules/procurement/components/excluded-list";
import { getExcludedProducts, getProcurementSettings } from "@/modules/procurement/queries";
import { Page, Section } from "@/ui";

export const metadata: Metadata = { title: "הגדרות הרכש" };

export default async function ProcurementSettingsPage() {
  await requireModule("procurement");
  const [data, excluded] = await Promise.all([getProcurementSettings(), getExcludedProducts()]);

  return (
    <Page>
      <ProcurementNav active="settings" />
      <SettingsForm key={data.fields.map((field) => field.value).join("-")} data={data} />
      <Section title="פריטים שלא מזמינים יותר">
        <ExcludedList data={excluded} />
      </Section>
    </Page>
  );
}
