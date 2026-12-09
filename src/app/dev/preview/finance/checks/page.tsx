import { ChecksScreen } from "@/modules/finance/components/checks-screen";
import { todayInIsrael } from "@/modules/finance/domain/dates";
import { checksFixture } from "@/modules/finance/fixtures";
import { PREVIEW_BASE, PreviewShell } from "../shell";

export default async function ChecksPreview({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const view = (await searchParams).view;
  const data = checksFixture(todayInIsrael(new Date()), view === "paid" || view === "canceled" ? view : "open");
  return (
    <PreviewShell>
      <ChecksScreen data={data} base={PREVIEW_BASE} />
    </PreviewShell>
  );
}
