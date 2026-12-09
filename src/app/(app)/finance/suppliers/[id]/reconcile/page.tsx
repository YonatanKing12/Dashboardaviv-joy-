import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireModule } from "@/lib/auth";
import { ReconcileScreen } from "@/modules/finance/components/reconcile-screen";
import { getSupplierName } from "@/modules/finance/queries";
import { Page } from "@/ui";
import { idParam } from "../../../params";

export const metadata: Metadata = { title: "התאמת כרטסת" };

export default async function ReconcilePage({ params }: { params: Promise<{ id: string }> }) {
  await requireModule("finance");
  const supplierId = idParam((await params).id);
  if (supplierId === null) notFound();
  const supplier = await getSupplierName(supplierId);
  if (!supplier) notFound();
  return (
    <Page>
      <div className="flex flex-col gap-1">
        <Link href={`/finance/suppliers/${supplier.id}`} className="inline-flex min-h-touch items-center self-start text-sm font-medium text-ink-muted underline underline-offset-4 hover:text-ink">
          חזרה לכרטסת של {supplier.name}
        </Link>
        <h2 className="text-2xl font-bold text-ink">התאמה מול הכרטסת של הספק</h2>
      </div>
      <ReconcileScreen supplierId={supplier.id} />
    </Page>
  );
}
