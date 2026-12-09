import { ReceiptsNav } from "@/modules/receipts/components/receipts-nav";
import { SettingsForm } from "@/modules/receipts/components/settings-form";
import { fixtureSettings } from "@/modules/receipts/fixtures";
import { Page } from "@/ui";
import { PreviewShell, previewOk } from "../preview-shell";

/** ‎/dev/preview/receipts/settings  ‎?role=buyer מציג את המסך למי שלא רשאי לערוך */
export default async function ReceiptSettingsPreview({ searchParams }: { searchParams: Promise<{ role?: string }> }) {
  const { role } = await searchParams;

  return (
    <PreviewShell role={role}>
      <Page>
        <ReceiptsNav current="settings" base="/dev/preview/receipts" />
        <SettingsForm settings={fixtureSettings} canEdit={role !== "buyer"} saveAction={previewOk} />
      </Page>
    </PreviewShell>
  );
}
