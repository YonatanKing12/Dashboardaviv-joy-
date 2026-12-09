import { LinkTabs } from "@/ui";

export type WarehouseTab = "today" | "reports" | "minmax";

const TABS: Array<{ id: WarehouseTab; label: string; path: string }> = [
  { id: "today", label: "להיום", path: "" },
  { id: "reports", label: "דוחות", path: "/reports" },
  { id: "minmax", label: "מינימום ומקסימום", path: "/minmax" },
];

/** הניווט בין שלושת מסכי המודול. `basePath` מאפשר לתצוגה המקדימה להשתמש באותו רכיב. */
export function WarehouseNav({ basePath, active }: { basePath: string; active: WarehouseTab }) {
  return (
    <LinkTabs
      label="מסכי המחסנים"
      items={TABS.map((tab) => ({ href: `${basePath}${tab.path}`, label: tab.label, active: tab.id === active }))}
    />
  );
}
