import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { setReturnDeadline } from "@/modules/receipts/actions";
import { ReceiptsList } from "@/modules/receipts/components/receipts-list";
import { ReceiptsNav } from "@/modules/receipts/components/receipts-nav";
import { getReceiptsPage } from "@/modules/receipts/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "כל הקליטות" };

export default async function AllReceiptsPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  await requireModule("receipts");
  const { from } = await searchParams;
  const offset = /^\d{1,7}$/.test(from ?? "") ? Number(from) : 0;
  const data = await getReceiptsPage(offset);

  return (
    <Page>
      <ReceiptsNav current="all" />
      <ReceiptsList
        groups={data.groups}
        offset={data.offset}
        nextOffset={data.nextOffset}
        path="/receipts/all"
        deadlineAction={setReturnDeadline}
      />
    </Page>
  );
}
