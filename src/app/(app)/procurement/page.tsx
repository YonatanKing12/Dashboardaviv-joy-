import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { ProcurementNav } from "@/modules/procurement/components/procurement-nav";
import { SuppliersView } from "@/modules/procurement/components/suppliers-view";
import { getSuppliersToOrder } from "@/modules/procurement/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "רכש" };

export default async function ProcurementPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireModule("procurement");
  const { page } = await searchParams;
  const data = await getSuppliersToOrder(Number(page) || 1);

  return (
    <Page>
      <ProcurementNav active="order" />
      <SuppliersView data={data} />
    </Page>
  );
}
