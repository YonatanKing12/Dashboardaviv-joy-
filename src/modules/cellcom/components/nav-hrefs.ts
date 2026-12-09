import type { Role } from "@/lib/auth/roles";
import type { CellcomView } from "./section-nav";

/** אילו מסכי סלקום כל תפקיד רואה. הגדרות ו"חייבים לנו" לבעלים בלבד. */
export function cellcomHrefs(role: Role): Partial<Record<CellcomView, string>> {
  const base: Partial<Record<CellcomView, string>> = { sales: "/cellcom", stock: "/cellcom/stock" };
  return role === "owner" ? { ...base, owed: "/cellcom/owed", settings: "/cellcom/settings" } : base;
}
