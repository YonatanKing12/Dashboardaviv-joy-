import { LinkTabs } from "@/ui";

export type ProcurementTab = "order" | "orders" | "stuck" | "settings";

const TABS: Array<{ id: ProcurementTab; label: string; path: string }> = [
  { id: "order", label: "להזמין", path: "" },
  { id: "orders", label: "הזמנות שמורות", path: "/orders" },
  { id: "stuck", label: "עודפים", path: "/stuck" },
  { id: "settings", label: "הגדרות", path: "/settings" },
];

/** הניווט בתוך הרכש. קישורים ולא לשוניות: לכל מסך כתובת משלו. */
export function ProcurementNav({
  active,
  basePath = "/procurement",
  hrefFor,
}: {
  active: ProcurementTab;
  basePath?: string;
  /** לתצוגה המקדימה בלבד: כתובת אחרת לכל לשונית. */
  hrefFor?: (tab: ProcurementTab) => string;
}) {
  return (
    <LinkTabs
      label="מסכי הרכש"
      items={TABS.map((tab) => ({
        href: hrefFor ? hrefFor(tab.id) : `${basePath}${tab.path}`,
        label: tab.label,
        active: tab.id === active,
      }))}
    />
  );
}
