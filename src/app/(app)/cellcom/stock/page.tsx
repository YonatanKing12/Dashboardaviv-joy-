import type { Metadata } from "next";
import { requireModule } from "@/lib/auth";
import { Page } from "@/ui";
import { cellcomHrefs } from "@/modules/cellcom/components/nav-hrefs";
import { SectionNav } from "@/modules/cellcom/components/section-nav";
import { StockScreen } from "@/modules/cellcom/components/stock-screen";
import { getLookups, getStockOverview } from "@/modules/cellcom/queries";

export const metadata: Metadata = { title: "מלאי סלקום" };

/** מלאי סלקום: הצילום האחרון פחות המכירות מאז. */
export default async function CellcomStockPage() {
  const user = await requireModule("cellcom");
  const [stock, lookups] = await Promise.all([getStockOverview(), getLookups()]);

  return (
    <Page>
      <SectionNav current="stock" hrefs={cellcomHrefs(user.role)} />
      <StockScreen
        snapshot={stock.snapshot}
        summary={stock.summary}
        unmatched={stock.unmatched}
        modelLabels={stock.modelLabels}
        branches={lookups.branches}
        isOwner={user.role === "owner"}
        salesTruncated={stock.salesTruncated}
        loadError={stock.loadError}
      />
    </Page>
  );
}
