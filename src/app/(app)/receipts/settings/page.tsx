import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { saveReceiptSettings } from "@/modules/receipts/actions";
import { ReceiptsNav } from "@/modules/receipts/components/receipts-nav";
import { SettingsForm } from "@/modules/receipts/components/settings-form";
import { getReceiptSettings } from "@/modules/receipts/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "הגדרות קליטות" };

export default async function ReceiptSettingsPage() {
  await requireModule("receipts");
  const { settings, canEdit } = await getReceiptSettings();

  return (
    <Page>
      <ReceiptsNav current="settings" />
      <SettingsForm settings={settings} canEdit={canEdit} saveAction={saveReceiptSettings} />
    </Page>
  );
}
