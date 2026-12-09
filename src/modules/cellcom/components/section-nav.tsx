import { LinkTabs } from "@/ui";

export type CellcomView = "sales" | "stock" | "owed" | "settings";

const LABELS: Record<CellcomView, string> = {
  sales: "מכירות",
  stock: "מלאי",
  owed: "חייבים לנו",
  settings: "דגמים ועמלה",
};

/** הניווט בין מסכי סלקום. מוצגים רק המסכים שהתפקיד רואה (nav-hrefs.ts). */
export function SectionNav({ current, hrefs }: { current: CellcomView; hrefs: Partial<Record<CellcomView, string>> }) {
  const items = (Object.keys(LABELS) as CellcomView[]).flatMap((view) => {
    const href = hrefs[view];
    return href ? [{ href, label: LABELS[view], active: view === current }] : [];
  });
  return <LinkTabs label="מסכי סלקום" items={items} />;
}
