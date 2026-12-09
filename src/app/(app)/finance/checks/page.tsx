import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { ChecksScreen } from "@/modules/finance/components/checks-screen";
import { getChecksScreen } from "@/modules/finance/queries";
import { pageParam, viewParam, type Search } from "../params";

export const metadata: Metadata = { title: "שיקים" };

export default async function ChecksPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireModule("finance");
  const search = await searchParams;
  const data = await getChecksScreen({ view: viewParam(search, ["open", "paid", "canceled"] as const, "open"), page: pageParam(search) });
  return <ChecksScreen data={data} base="/finance" />;
}
