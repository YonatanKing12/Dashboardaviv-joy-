import { LinkTabs } from "@/ui";

export type ReceiptsView = "today" | "all" | "settings";

const VIEWS: Array<{ id: ReceiptsView; label: string; path: string }> = [
  { id: "today", label: "להחלטה", path: "" },
  { id: "all", label: "כל הקליטות", path: "/all" },
  { id: "settings", label: "הגדרות", path: "/settings" },
];

/** הניווט הפנימי של המודול. `base` מאפשר לתצוגה המקדימה להשתמש באותו רכיב. */
export function ReceiptsNav({ current, base = "/receipts" }: { current: ReceiptsView; base?: string }) {
  return (
    <LinkTabs
      label="מסכי הקליטות"
      items={VIEWS.map((view) => ({ href: `${base}${view.path}`, label: view.label, active: view.id === current }))}
    />
  );
}
