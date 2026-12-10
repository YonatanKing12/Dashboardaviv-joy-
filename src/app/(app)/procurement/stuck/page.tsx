import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { getDataFreshness } from "@/lib/data-freshness";
import { ProcurementNav } from "@/modules/procurement/components/procurement-nav";
import { StuckView } from "@/modules/procurement/components/stuck-view";
import { getStuckStock } from "@/modules/procurement/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "עודפים ומלאי שלא זז" };

export default async function StuckPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const user = await requireModule("procurement");
  const { page } = await searchParams;
  // אותה שורה שהמעטפת כבר קראה בבקשה הזאת (cache), לא קריאה נוספת למסד.
  const [data, freshness] = await Promise.all([getStuckStock(Number(page) || 1), getDataFreshness()]);

  return (
    <Page>
      <ProcurementNav active="stuck" />
      <StuckView data={data} stores={{ unclassified: freshness.unclassifiedStores, canClassify: user.role === "owner" }} />
    </Page>
  );
}
