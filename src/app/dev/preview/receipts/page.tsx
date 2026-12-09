import { ReceiptsNav } from "@/modules/receipts/components/receipts-nav";
import { TodayView } from "@/modules/receipts/components/today-view";
import { fixtureMissingSettings, fixtureNoReceipts, fixtureQuietDay, fixtureToday } from "@/modules/receipts/fixtures";
import { Page } from "@/ui";
import { PreviewShell, previewOk } from "./preview-shell";

const STATES = {
  quiet: fixtureQuietDay,
  none: fixtureNoReceipts,
  missing: fixtureMissingSettings,
} as const;

/**
 * תצוגה מקדימה של מסך הקליטות עם נתוני דוגמה.
 * ‎/dev/preview/receipts  ‎?state=quiet | none | missing  ‎?role=buyer
 */
export default async function ReceiptsPreview({ searchParams }: { searchParams: Promise<{ state?: string; role?: string }> }) {
  const { state, role } = await searchParams;
  const data = (state && state in STATES ? STATES[state as keyof typeof STATES] : fixtureToday)();

  return (
    <PreviewShell role={role}>
      <Page>
        <ReceiptsNav current="today" base="/dev/preview/receipts" />
        <TodayView data={data} decideAction={previewOk} doneAction={previewOk} cancelAction={previewOk} />
      </Page>
    </PreviewShell>
  );
}
