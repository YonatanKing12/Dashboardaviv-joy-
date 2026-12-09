import { ReceiptsList } from "@/modules/receipts/components/receipts-list";
import { ReceiptsNav } from "@/modules/receipts/components/receipts-nav";
import { fixtureReceiptsPage } from "@/modules/receipts/fixtures";
import { Page } from "@/ui";
import { PreviewShell, previewOk } from "../preview-shell";

/** ‎/dev/preview/receipts/all  ‎?state=empty */
export default async function AllReceiptsPreview({ searchParams }: { searchParams: Promise<{ state?: string; role?: string }> }) {
  const { state, role } = await searchParams;
  const data = fixtureReceiptsPage(state === "empty");

  return (
    <PreviewShell role={role}>
      <Page>
        <ReceiptsNav current="all" base="/dev/preview/receipts" />
        <ReceiptsList
          groups={data.groups}
          offset={data.offset}
          nextOffset={state === "empty" ? null : 60}
          path="/dev/preview/receipts/all"
          deadlineAction={previewOk}
        />
      </Page>
    </PreviewShell>
  );
}
