import { ReconcileScreen } from "@/modules/finance/components/reconcile-screen";
import { todayInIsrael } from "@/modules/finance/domain/dates";
import { FIXTURE_SUPPLIER, reconciliationFixture } from "@/modules/finance/fixtures";
import { Page } from "@/ui";
import { PreviewShell } from "../../../shell";

/** עם ‎?start=1 את המסך לפני בחירת קובץ. */
export default async function ReconcilePreview({ searchParams }: { searchParams: Promise<{ start?: string }> }) {
  const start = (await searchParams).start === "1";
  return (
    <PreviewShell>
      <Page>
        <h2 className="text-2xl font-bold text-ink">התאמה מול הכרטסת של הספק</h2>
        <ReconcileScreen supplierId={FIXTURE_SUPPLIER.id} initialResult={start ? null : reconciliationFixture(todayInIsrael(new Date()))} />
      </Page>
    </PreviewShell>
  );
}
