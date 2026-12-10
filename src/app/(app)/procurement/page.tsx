import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { getDataFreshness } from "@/lib/data-freshness";
import { ProcurementNav } from "@/modules/procurement/components/procurement-nav";
import { SuppliersView } from "@/modules/procurement/components/suppliers-view";
import { getSuppliersToOrder } from "@/modules/procurement/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "רכש" };

export default async function ProcurementPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = await requireModule("procurement");
  const { page } = await searchParams;
  // אותה שורה שהמעטפת כבר קראה בבקשה הזאת (cache), לא קריאה נוספת למסד.
  const [data, freshness] = await Promise.all([getSuppliersToOrder(Number(page) || 1), getDataFreshness()]);

  return (
    <Page>
      <ProcurementNav active="order" />
      <SuppliersView data={data} stores={{ unclassified: freshness.unclassifiedStores, canClassify: user.role === "owner" }} />
    </Page>
  );
}
