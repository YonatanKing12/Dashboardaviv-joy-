/**
 * מדיניות השורות: מה נכתב, מה מסונן, ומה נדחה כשגיאה.
 *
 * הכללים והמקור שלהם (docs/legacy-mapping/07_docs_knowledge.md סעיף 4.2):
 *   כלל 11  קובצי קומקס עלולים להכיל שורות סיכום. מזהים שורת פירוט לפי שדה החובה
 *           שלה (מזהה מספרי), לא לפי מיקום, ושורת סה"כ אינה תמיד האחרונה.
 *   כלל 13  פריט 777777777 ("טרייד אין") הוא טכניקה חשבונאית. כאן הוא לא נמחק אלא
 *           מסומן is_pseudo ב-core.products, ו-mart מסנן אותו מכל סיכום
 *           (DATA_MODEL הנחה 3: מתייגים ולא מוחקים).
 *   כלל 12  במכירות, שורה בלי עלות נכללת. העלות נשארת ריקה, לא אפס.
 *   כלל 22  קומקס משכתב קובצי יום בדיעבד. לכן יום נטען בהחלפה מלאה.
 *
 * כללים שנוספו כאן, כי המערכת הישנה נכשלה בהם (05_api_cron_integrations.md):
 *   4.20  שורה שהתאריך שלה שונה מתאריך הקובץ נדחית. הישן קבע את התאריך לפי המסמך
 *         הראשון וכתב הכול תחתיו.
 *   4.19  שורות שנעלמו מהקובץ נמחקות מ-core (ההחלפה בכותב), אבל רק כשהקובץ החדש
 *         באמת מכיל נתונים: קובץ ריק או קובץ שכל שורותיו נדחו לא מוחק יום קיים.
 *
 * מה שהיה ב-daily-row-policy.ts הישן (הגנה על שורה יומית שהועלתה ידנית עם רווח
 * אמיתי) לא נדרש כאן: דוח קומקס הידני יושב בטבלה נפרדת, core.sales_day_reported,
 * והצינור לא כותב אליה בכלל. mart נותן לה עדיפות כשהיא קיימת.
 */

/**
 * קודי פריט (item_code, עמודה 2 ב-Prt.txt) של פריטים חשבונאיים.
 * המסמכים מזכירים גם "פריט 3 פגום", בלי לומר אם 3 הוא קוד מוצג או מזהה פנימי;
 * הוא לא נכלל עד שבעל המערכת יאשר. אין כיום טבלת הגדרות לרשימה הזו.
 */
export const PSEUDO_ITEM_CODES: ReadonlySet<string> = new Set(["777777777"]);

export function isPseudoItemCode(itemCode: string | null): boolean {
  return itemCode !== null && PSEUDO_ITEM_CODES.has(itemCode.trim());
}

export type LineClass = "blank" | "summary" | "detail" | "malformed";

/**
 * מסווג שורה לפי שדה המפתח שלה (המזהה המספרי שחייב להופיע בשורת פירוט).
 *   blank      כל השדות ריקים.
 *   summary    שדה המפתח ריק או טקסט (למשל סה"כ): שורת סיכום או כותרת. מסוננת בשקט.
 *   malformed  שדה המפתח נראה כמו ניסיון למספר אבל אינו מזהה תקין. נדחית כשגיאה.
 *   detail     שדה המפתח הוא מספר שלם.
 */
export function classifyLine(fields: string[], keyIndex = 0): LineClass {
  if (fields.every((f) => f.trim() === "")) return "blank";
  const key = (fields[keyIndex] ?? "").trim();
  if (/^\d{1,15}$/.test(key)) return "detail";
  if (key === "" || !/\d/.test(key)) return "summary";
  return "malformed";
}

/**
 * האם מותר להחליף את היום הקיים ב-core בתוכן הקובץ הזה.
 * קובץ בלי אף שורה תקינה לא מוחק נתונים קיימים: עדיף יום ישן על יום ריק.
 */
export function canReplaceDay(validRows: number): boolean {
  return validRows > 0;
}

/** שורת תנועה שייכת לקובץ רק אם התאריך שלה הוא תאריך הקובץ. */
export function belongsToFileDate(rowDate: string, fileDate: string): boolean {
  return rowDate === fileDate;
}
