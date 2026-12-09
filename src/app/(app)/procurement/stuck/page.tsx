import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { ProcurementNav } from "@/modules/procurement/components/procurement-nav";
import { StuckView } from "@/modules/procurement/components/stuck-view";
import { getStuckStock } from "@/modules/procurement/queries";
import { Page } from "@/ui";

export const metadata: Metadata = { title: "עודפים ומלאי שלא זז" };

export default async function StuckPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  await requireModule("procurement");
  const { page } = await searchParams;
  const data = await getStuckStock(Number(page) || 1);

  return (
    <Page>
      <ProcurementNav active="stuck" />
      <StuckView data={data} />
    </Page>
  );
}
