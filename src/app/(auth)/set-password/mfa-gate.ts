import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * האם צריך לעבור אימות דו-שלבי לפני שמחליפים סיסמה.
 *
 * מי שכבר הפעיל אפליקציית אימות מחליף סיסמה רק מ-session ברמת aal2. כך מי שהשיג
 * גישה לתיבת האימייל בלבד לא יכול להחליף את הסיסמה. Supabase אוכף את זה בעצמו
 * (insufficient_aal); הבדיקה כאן היא שכבה נוספת, והיא גם מה שמוביל למסך הקוד.
 *
 * "unknown": לא הצלחנו לקרוא את רשימת הגורמים. הפעולה לא ממשיכה במצב הזה.
 */
export type MfaGate = "clear" | "required" | "unknown";

export async function mfaGate(supabase: SupabaseClient, assuranceLevel: "aal1" | "aal2"): Promise<MfaGate> {
  if (assuranceLevel === "aal2") return "clear";
  try {
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error || !data) return "unknown";
    return data.all.some((factor) => factor.status === "verified") ? "required" : "clear";
  } catch {
    return "unknown";
  }
}
