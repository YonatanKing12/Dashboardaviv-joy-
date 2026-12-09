/**
 * קריאות מהמסד של מודול מחסנים. שרת בלבד.
 *
 * כל פונקציה מתחילה בשומר, קוראת מ-mart או מ-app דרך הלקוח של המשתמש (כפוף ל-RLS),
 * ומחזירה נתונים מוכנים לתצוגה:
 *
 *   export async function getSomething() {
 *     const user = await requireModule("warehouse");
 *     const supabase = await createServerSupabase();
 *     ...
 *   }
 */
import "server-only";

export {};
