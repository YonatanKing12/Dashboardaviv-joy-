/**
 * רץ פעם אחת בעליית השרת. מאמת את כל משתני הסביבה, כולל הסודות,
 * כך שהגדרה חסרה מפילה את השרת מיד עם הודעה ברורה.
 */
export async function register() {
  const { getServerEnv } = await import("@/lib/env");
  getServerEnv();
}
