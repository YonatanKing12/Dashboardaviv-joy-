import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { Page } from "@/ui";
import { cellcomHrefs } from "@/modules/cellcom/components/nav-hrefs";
import { OwedScreen } from "@/modules/cellcom/components/owed-screen";
import { SectionNav } from "@/modules/cellcom/components/section-nav";
import { getOwedOverview } from "@/modules/cellcom/queries";

export const metadata: Metadata = { title: "סלקום: חייבים לנו" };

/** מה המפיץ חייב לעסק. לבעלים בלבד: נשען על חשבוניות הספק ועל תעריף העמלה. */
export default async function CellcomOwedPage() {
  const user = await requireRole("owner");
  const owed = await getOwedOverview();

  return (
    <Page>
      <SectionNav current="owed" hrefs={cellcomHrefs(user.role)} />
      <OwedScreen {...owed} settingsHref="/cellcom/settings" />
    </Page>
  );
}
