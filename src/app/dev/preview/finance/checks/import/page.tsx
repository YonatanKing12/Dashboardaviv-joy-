import { CheckImport } from "@/modules/finance/components/check-import";
import { todayInIsrael } from "@/modules/finance/domain/dates";
import { importPreviewFixture } from "@/modules/finance/fixtures";
import { Page } from "@/ui";
import { PREVIEW_BASE, PreviewShell } from "../../shell";

/** עם ‎?start=1 את המסך לפני בחירת קובץ. */
export default async function ImportPreview({ searchParams }: { searchParams: Promise<{ start?: string }> }) {
  const start = (await searchParams).start === "1";
  return (
    <PreviewShell>
      <Page>
        <h2 className="text-2xl font-bold text-ink">ייבוא שיקים מקומקס</h2>
        <CheckImport base={PREVIEW_BASE} initialPreview={start ? null : importPreviewFixture(todayInIsrael(new Date()))} />
      </Page>
    </PreviewShell>
  );
}
