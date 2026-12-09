import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireModule } from "@/lib/auth";
import { ProcurementNav } from "@/modules/procurement/components/procurement-nav";
import { SupplierSuggestionView } from "@/modules/procurement/components/supplier-suggestion-view";
import { getSupplierSuggestion } from "@/modules/procurement/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "הצעת הזמנה" };

export default async function SupplierSuggestionPage({ params }: { params: Promise<{ supplierId: string }> }) {
  await requireModule("procurement");
  const { supplierId } = await params;
  const id = supplierId === "unknown" ? null : Number(supplierId);
  if (id !== null && (!Number.isInteger(id) || id <= 0)) notFound();

  const data = await getSupplierSuggestion(id);
  if (!data) notFound();

  return (
    <Page>
      <ProcurementNav active="order" />
      <SupplierSuggestionView data={data} />
    </Page>
  );
}
