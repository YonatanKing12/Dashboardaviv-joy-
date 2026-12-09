import type { Metadata } from "next";
import { requireRole } from "@/lib/auth";
import { Page } from "@/ui";
import { cellcomHrefs } from "@/modules/cellcom/components/nav-hrefs";
import { SectionNav } from "@/modules/cellcom/components/section-nav";
import { SettingsScreen } from "@/modules/cellcom/components/settings-screen";
import { todayInIsrael } from "@/modules/cellcom/domain/sale";
import { getCellcomSettings } from "@/modules/cellcom/queries";

export const metadata: Metadata = { title: "סלקום: דגמים ועמלה" };

/** דגמים, תעריף עמלה, שיוכי שמות והמפיץ. לבעלים בלבד. */
export default async function CellcomSettingsPage() {
  const user = await requireRole("owner");
  const settings = await getCellcomSettings();

  return (
    <Page>
      <SectionNav current="settings" hrefs={cellcomHrefs(user.role)} />
      <SettingsScreen today={todayInIsrael()} {...settings} />
    </Page>
  );
}
