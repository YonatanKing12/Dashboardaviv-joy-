import { redirect } from "next/navigation";
import { requireModule } from "@/lib/auth";

/** הנהלת החשבונות הוקפאה (9.12.2026). כספים הוא שיקים ותזרים, והכניסה היא למסך השיקים. */
export default async function FinancePage() {
  await requireModule("finance");
  redirect("/finance/checks");
}
