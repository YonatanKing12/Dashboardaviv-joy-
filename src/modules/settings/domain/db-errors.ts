/**
 * תרגום שגיאות של המסד להודעה בעברית שבעל המערכת מבין.
 *
 * הכללים שמאחורי ההודעות, ומאיפה הם באים:
 * - אסור להישאר בלי בעלים פעיל (טריגר app.guard_last_owner, הגירה 0003).
 * - מנהל חייב סניף; סוכן חייב סניף ועובד (אילוצי CHECK על app.app_users, הגירה 0003).
 * - עובד מקושר למשתמש אחד לכל היותר (UNIQUE על app_users.employee_id).
 * - משתמש חייב להיות קיים במערכת הכניסה לפני שנותנים לו גישה (מפתח זר ל-auth.users).
 * - הגדרה מספרית חייבת להיות בטווח שנקבע לה (אילוץ settings_number_in_range, הגירה 0007).
 * - רק בעלים משנה מחסנים ועובדים (app.set_store_config, app.save_employee, הגירה 0016).
 *
 * שגיאה לא מוכרת מקבלת הודעה כללית. הטקסט הגולמי של המסד לא מגיע לדפדפן.
 */
export type DbError = { code?: string | null; message?: string | null };

export const GENERIC_DB_ERROR = "השמירה לא הצליחה. נסה שוב, ואם זה חוזר פנה למי שמתחזק את המערכת.";

export function explainDbError(error: DbError): string {
  const code = error.code ?? "";
  const message = (error.message ?? "").toLowerCase();

  if (message.includes("last active owner")) {
    return "חייב להישאר לפחות בעלים פעיל אחד. קודם תן תפקיד בעלים למישהו אחר, ואז שנה את המשתמש הזה.";
  }
  if (message.includes("app_users_manager_has_store")) return "מנהל סניף חייב להיות משויך לסניף.";
  if (message.includes("app_users_agent_has_store")) return "סוכן מכירות חייב להיות משויך לסניף.";
  if (message.includes("app_users_agent_has_employee")) return "סוכן מכירות חייב להיות מקושר לרשומת עובד.";
  if (message.includes("settings_number_in_range")) return "הערך מחוץ לטווח המותר להגדרה הזאת.";
  if (message.includes("stores_parent_not_self")) return "מחסן לא יכול להיות שייך לעצמו.";

  if (code === "23505") {
    if (message.includes("employee_id")) return "העובד הזה כבר מקושר למשתמש אחר. בטל שם את הקישור קודם.";
    if (message.includes("app_users_pkey")) return "לחשבון הזה כבר יש גישה למערכת. חפש אותו ברשימת המשתמשים.";
    return "כבר קיימת רשומה כזאת.";
  }
  if (code === "23503") {
    if (message.includes("user_id")) {
      return "לא נמצא חשבון כניסה עם המזהה הזה. בדוק שהעתקת את המזהה המלא, ושהאדם כבר נרשם.";
    }
    if (message.includes("store")) return "הסניף שנבחר לא קיים יותר. רענן את העמוד ובחר שוב.";
    if (message.includes("employee")) return "העובד שנבחר לא קיים יותר. רענן את העמוד ובחר שוב.";
    return "אחד הפרטים שנבחרו לא קיים יותר. רענן את העמוד ונסה שוב.";
  }
  if (code === "23514") return "אחד הערכים לא תקין. בדוק את הפרטים ונסה שוב.";
  if (code === "42501" || message.includes("only the owner") || message.includes("no active role")) {
    return "רק בעלים יכול לבצע את הפעולה הזאת. אם אתה בעלים, צא והיכנס מחדש עם אימות דו-שלבי.";
  }
  if (message.includes("not found")) return "הרשומה לא נמצאה. ייתכן שהיא נמחקה; רענן את העמוד.";

  return GENERIC_DB_ERROR;
}
