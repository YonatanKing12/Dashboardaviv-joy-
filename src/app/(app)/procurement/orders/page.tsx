import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { OrdersView } from "@/modules/procurement/components/orders-view";
import { ProcurementNav } from "@/modules/procurement/components/procurement-nav";
import { getOrders } from "@/modules/procurement/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "הזמנות שמורות" };

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireModule("procurement");
  const { page } = await searchParams;
  const data = await getOrders(Number(page) || 1);

  return (
    <Page>
      <ProcurementNav active="orders" />
      <OrdersView data={data} />
    </Page>
  );
}
