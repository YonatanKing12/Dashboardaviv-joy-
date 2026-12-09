import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { FlowScreen } from "@/modules/finance/components/flow-screen";
import { getCheckFlow } from "@/modules/finance/queries";

export const metadata: Metadata = { title: "תזרים שיקים" };

export default async function FlowPage() {
  await requireModule("finance");
  const data = await getCheckFlow();
  return <FlowScreen data={data} base="/finance" />;
}
