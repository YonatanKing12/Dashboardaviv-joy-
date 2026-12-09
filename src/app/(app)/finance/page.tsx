import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { OverviewScreen } from "@/modules/finance/components/overview";
import { getFinanceOverview } from "@/modules/finance/queries";

export const metadata: Metadata = { title: "כספים" };

export default async function FinancePage() {
  await requireModule("finance");
  const data = await getFinanceOverview();
  return <OverviewScreen data={data} base="/finance" />;
}
