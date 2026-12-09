"use server";

/**
 * פעולות השרת של מודול מחסנים.
 *
 * כל פונקציה מיוצאת מתחילה בשומר (requireModule / requireRole / requireUser),
 * אחר כך מאמתת קלט ב-zod, כותבת, ורושמת ב-audit_log אם נגעה בכסף, שכר או הרשאות:
 *
 *   export async function saveSomething(input: unknown) {
 *     const user = await requireModule("warehouse");
 *     const data = schema.parse(input);
 *     ...
 *   }
 *
 * `npm run lint` נכשל על פעולה שלא מתחילה בשומר (scripts/check-actions.mjs).
 */
