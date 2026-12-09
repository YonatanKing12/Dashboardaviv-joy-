import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireModule } from "@/lib/auth";
import { OrderView } from "@/modules/procurement/components/order-view";
import { ProcurementNav } from "@/modules/procurement/components/procurement-nav";
import { getOrder } from "@/modules/procurement/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "הזמנה" };

export default async function OrderPage({ params }: { params: Promise<{ orderId: string }> }) {
  await requireModule("procurement");
  const { orderId } = await params;
  const id = Number(orderId);
  if (!Number.isInteger(id) || id <= 0) notFound();

  const order = await getOrder(id);
  if (!order) notFound();

  return (
    <Page>
      <ProcurementNav active="orders" />
      <OrderView order={order} />
    </Page>
  );
}
