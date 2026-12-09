import { OverviewScreen } from "@/modules/finance/components/overview";
import { todayInIsrael } from "@/modules/finance/domain/dates";
import { emptyOverviewFixture, overviewFixture } from "@/modules/finance/fixtures";
import { PREVIEW_BASE, PreviewShell } from "./shell";

/** ‎/dev/preview/finance, ועם ‎?empty=1 את המצב הריק. */
export default async function FinancePreview({ searchParams }: { searchParams: Promise<{ empty?: string }> }) {
  const today = todayInIsrael(new Date());
  const empty = (await searchParams).empty === "1";
  return (
    <PreviewShell>
      <OverviewScreen data={empty ? emptyOverviewFixture(today) : overviewFixture(today)} base={PREVIEW_BASE} />
    </PreviewShell>
  );
}
