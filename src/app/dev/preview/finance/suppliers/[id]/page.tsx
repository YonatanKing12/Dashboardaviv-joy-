import { notFound } from "next/navigation";
import { SupplierLedgerScreen } from "@/modules/finance/components/supplier-ledger";
import { todayInIsrael } from "@/modules/finance/domain/dates";
import { ledgerFixture } from "@/modules/finance/fixtures";
import { PREVIEW_BASE, PreviewShell } from "../../shell";

export default async function LedgerPreview({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ view?: string }> }) {
  const today = todayInIsrael(new Date());
  const [{ id }, search] = await Promise.all([params, searchParams]);
  const data = ledgerFixture(today, Number(id), search.view === "all" ? "all" : "balance");
  if (!data) notFound();
  return (
    <PreviewShell>
      <SupplierLedgerScreen data={data} base={PREVIEW_BASE} today={today} />
    </PreviewShell>
  );
}
