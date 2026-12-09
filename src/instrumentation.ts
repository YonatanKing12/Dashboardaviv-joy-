/**
 * רץ פעם אחת בעליית השרת. מאמת את כל משתני הסביבה, כולל הסודות,
 * כך שהגדרה חסרה מפילה את השרת מיד עם הודעה ברורה.
 */
export async function register() {
  const { getServerEnv, getFtpEnv } = await import("@/lib/env");
  getServerEnv();
  // פרטי ה-SFTP של קומקס נדרשים רק לצינור הלילי. בפרודקשן בודקים אותם כבר בעלייה,
  // כדי שפריסה בלי המשתנים תיכשל מיד ולא רק בריצה הראשונה בלילה.
  if (process.env.NODE_ENV === "production") getFtpEnv();
}
