import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireModule } from "@/lib/auth";
import { SupplierLedgerScreen } from "@/modules/finance/components/supplier-ledger";
import { todayInIsrael } from "@/modules/finance/domain/dates";
import { getSupplierLedger } from "@/modules/finance/queries";
import { idParam, pageParam, viewParam, type Search } from "../../params";

export const metadata: Metadata = { title: "כרטסת ספק" };

export default async function SupplierLedgerPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  await requireModule("finance");
  const [{ id }, search] = await Promise.all([params, searchParams]);
  const supplierId = idParam(id);
  if (supplierId === null) notFound();
  const data = await getSupplierLedger(supplierId, { view: viewParam(search, ["balance", "all"] as const, "balance"), page: pageParam(search) });
  if (!data) notFound();
  return <SupplierLedgerScreen data={data} base="/finance" today={todayInIsrael(new Date())} />;
}
