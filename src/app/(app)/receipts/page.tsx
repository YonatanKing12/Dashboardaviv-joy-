import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { cancelDecision, decideOnLine, markDecisionDone } from "@/modules/receipts/actions";
import { ReceiptsNav } from "@/modules/receipts/components/receipts-nav";
import { TodayView } from "@/modules/receipts/components/today-view";
import { getTodayData } from "@/modules/receipts/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "קליטות" };

/** על מה צריך להחליט היום. */
export default async function ReceiptsPage() {
  await requireModule("receipts");
  const data = await getTodayData();

  return (
    <Page>
      <ReceiptsNav current="today" />
      <TodayView data={data} decideAction={decideOnLine} doneAction={markDecisionDone} cancelAction={cancelDecision} />
    </Page>
  );
}
