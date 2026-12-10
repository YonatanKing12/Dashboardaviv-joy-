/**
 * סוגי הקבצים ב-FTP של קומקס, ומה הצינור עושה עם כל אחד.
 *
 * הרשימה משקפת את raw.file_kinds (supabase/migrations/20261209000004_raw.sql, והגירה
 * 0025 שמוסיפה את קובצי הכותרת של 270 ו-470 ואת ההחזרות לספק): אותם מפתחות ואותן
 * תבניות שם. ingest.begin_file() דוחה סוג שאינו רשום שם, ולכן סוג חדש מתחיל בשורה
 * במרשם, ורק אחר כך כאן.
 *
 *   parse    נוחת ב-raw, מפוענח ונכתב ל-core.
 *   land     נוחת ב-raw כפי שהוא. אין מפענח, כי המבנה לא ידוע או לא מאומת.
 *   blocked  לא יורד מה-FTP בכלל (מידע אישי): Customers, Users ו-Htnu.
 *
 * שמות: לפי הזמנת העבודה מול קומקס (מאי 2026) חלק מהקבצים הוזמנו בסדר מילים אחר
 * ממה שנצפה בשרת (Header_KupaDoc מול KupaDoc_Header, Lines_270Doc מול Doc270_Lines,
 * Sochens מול Sochen). לכן לכל סוג יש כמה תבניות שם, וכולן מתקבלות.
 *
 * מה כל תעודה: 270 = תעודות כניסה, 470 = תעודות העברה. כך לפי ההזמנה, וכך אומת מול
 * הקבצים (9/12/2026): שורות ה-270 מתיישבות עם DailyBuy, וקובצי ה-470 עם DailyInventory.
 * המסמכים הישנים (COMAX_SFTP_FINDINGS) הניחו הפוך.
 *
 * registered: false = סוג שעוד לא רשום ב-raw.file_kinds, ו-ingest.begin_file() ידחה
 * אותו. קובץ כזה מזוהה ומדווח בכל ריצה, אבל לא נוחת עד שתתווסף לו שורה במרשם
 * (הגירה) והדגל כאן יוסר. כרגע כל הסוגים רשומים; הדגל נשאר לסוג הבא שיתווסף.
 */
import { fromComaxFileDate } from "./dates";

export type FileKind =
  | "store"
  | "snif"
  | "departments"
  | "prt_groups"
  | "prt"
  | "suppliers"
  | "prt_spk"
  | "sochen"
  | "price_lists_items"
  | "daily_sales"
  | "kupa_doc_header"
  | "kupa_doc_lines"
  | "daily_inventory"
  | "prt_itrot_store"
  | "daily_buy"
  | "doc470_lines"
  | "doc270_lines"
  | "htnu"
  | "customers"
  | "users"
  | "doc270_header"
  | "doc470_header"
  | "hechzer_spk_header"
  | "hechzer_spk_lines"
  | "hr_work"
  | "original_targets"
  | "reward_for_prt"
  | "kupa_doc_lk_header"
  | "kupa_doc_lk_lines"
  | "prt_itrot_store_yomi";

export type FileHandling = "parse" | "land" | "blocked";

export type FileKindDef = {
  kind: FileKind;
  /** שמות אפשריים לקובץ. `{date}` = DD.MM.YY (או DD.MM.YYYY). הראשון הוא זה שבמרשם. */
  patterns: readonly string[];
  /** dated = יש תאריך בשם (יומי או חודשי). master = קובץ אחד שמוחלף כל פעם. */
  cadence: "master" | "dated";
  handling: FileHandling;
  /** false = חסרה שורה ב-raw.file_kinds; הקובץ מדווח ולא נוחת. */
  registered: boolean;
};

const def = (
  kind: FileKind,
  cadence: FileKindDef["cadence"],
  handling: FileHandling,
  patterns: string[],
  registered = true,
): FileKindDef => ({ kind, cadence, handling, patterns, registered });

export const FILE_KINDS: readonly FileKindDef[] = [
  // קובצי אב. הסדר הוא סדר הטעינה: מחלקות וקבוצות לפני פריטים (מפתחות זרים).
  def("departments", "master", "parse", ["Departments.txt"]),
  def("prt_groups", "master", "parse", ["PrtGroups.txt"]),
  def("prt", "master", "parse", ["Prt.txt"]),
  def("store", "master", "parse", ["Store.txt"]),
  def("sochen", "master", "parse", ["Sochen.txt", "Sochens.txt"]),
  def("snif", "master", "land", ["Snif.txt"]),
  // ספקים לפני הקישור פריט-ספק, ושניהם אחרי הפריטים (מפתחות זרים).
  def("suppliers", "master", "parse", ["Suppliers.txt"]),
  def("prt_spk", "master", "parse", ["Prt_Spk.txt"]),
  def("customers", "master", "blocked", ["Customers.txt"]),
  def("users", "master", "blocked", ["Users.txt"]),
  // קובצי תנועות.
  def("daily_sales", "dated", "parse", ["DailySales_{date}.txt"]),
  def("kupa_doc_header", "dated", "parse", ["KupaDoc_Header_{date}.txt", "Header_KupaDoc_{date}.txt"]),
  def("kupa_doc_lines", "dated", "parse", ["KupaDoc_Lines_{date}.txt", "Lines_KupaDoc_{date}.txt"]),
  // מחירונים: parsers/prices.ts. נקרא רק מחירון 5, "קנייה אחרונה" (העלות); השאר נוחתים בלבד.
  def("price_lists_items", "dated", "parse", ["PriceListsItems_{date}.txt"]),
  // תנועות בין מחסנים (העברות ותיקוני ספירה), לא תמונת מלאי. אומת מול קבצים; אין לו יעד ב-core.
  def("daily_inventory", "dated", "land", ["DailyInventory_{date}.txt"]),
  // יתרות לפי פריט ומחסן: תמונת המלאי. קובץ אחד לחודש, שקומקס כותב מחדש (ראו SNAPSHOT_KINDS).
  def("prt_itrot_store", "dated", "parse", ["Prt_ItrotStore_{date}.txt", "ItrotStore_Prt_{date}.txt"]),
  // קניות לפי מחסן, פריט וספק: סיכום יומי של תעודות הכניסה. ממנו נגזרים המחסן והספק של כל תעודה.
  def("daily_buy", "dated", "parse", ["DailyBuy_{date}.txt"]),
  // תעודות כניסה (270): parsers/receipts.ts. בשורות אין מחסן, ספק או תאריך.
  def("doc270_lines", "dated", "parse", ["Doc270_Lines_{date}.txt", "Lines_270Doc_{date}.txt"]),
  // קובץ הכותרות של 270 לא הגיע מעולם (נכון ל-9/12/2026), ולכן מבנהו לא ידוע. אם יגיע, ינחת בלבד.
  def("doc270_header", "dated", "land", ["Doc270_Header_{date}.txt", "Header_270Doc_{date}.txt"]),
  // תעודות העברה בין מחסנים (470): parsers/transfers.ts. כולל תיקוני ספירת מלאי, שאינם נכתבים.
  def("doc470_lines", "dated", "parse", ["Doc470_Lines_{date}.txt", "Lines_470Doc_{date}.txt"]),
  def("doc470_header", "dated", "parse", ["Doc470_Header_{date}.txt", "Header_470Doc_{date}.txt"]),
  // החזרות לספק: parsers/receipts.ts.
  def("hechzer_spk_header", "dated", "parse", ["HechzerSpk_Header_{date}.txt", "Header_HechzerSpk_{date}.txt"]),
  def("hechzer_spk_lines", "dated", "parse", ["HechzerSpk_Lines_{date}.txt", "Lines_HechzerSpk_{date}.txt"]),
  // חומר הגלם של מדדי השכר (שעות עבודה, יעדים, תגמול לפריט). נוחתים בלבד עד שהמבנה שלהם
  // יאומת מול קובץ אמיתי (הגירה 0041). אין בהם שמות של לקוחות.
  def("hr_work", "dated", "land", ["Hr_Work_{date}.txt"]),
  def("original_targets", "dated", "land", ["Original_Targets_{date}.txt"]),
  def("reward_for_prt", "master", "land", ["Reward_For_Prt.txt"]),
  // מכירות שלא עברו בקופה (חשבוניות והזמנות, מסמכי 600/670/671), עם קוד הסוכן. הממשק מופעל
  // בקומקס רק לפי בקשת הלקוח (נשלחה 10/12/2026). נוחת בלבד עד שיגיע קובץ אמיתי לאמת מולו.
  def("kupa_doc_lk_header", "dated", "land", ["KupaDocLk_Header_{date}.txt", "Header_KupaDocLk_{date}.txt"]),
  def("kupa_doc_lk_lines", "dated", "land", ["KupaDocLk_Lines_{date}.txt", "Lines_KupaDocLk_{date}.txt"]),
  // יתרות מלאי יומיות (לפי בקשה). נוחת בלבד; שמו דומה ל-Prt_ItrotStore אבל אינו נקרא כמותו.
  def("prt_itrot_store_yomi", "dated", "land", ["Prt_ItrotStore_Yomi_{date}.txt"]),
  // יומן הנהלת החשבונות (חובה וזכות). חסום כמו Customers ו-Users: בעמודת הפרטים שלו
  // יש שמות של לקוחות פרטיים, ואין לו שימוש. במרשם הוא מכובה (הגירה 0035).
  def("htnu", "dated", "blocked", ["Htnu_{date}.txt"]),
];

/**
 * קבצים ששמם נושא את ה-1 בחודש ותוכנם מתעדכן במהלך החודש (יתרות המלאי). הם נבדקים
 * שוב בכל ריצה רגילה גם אחרי שנחתו, אחרת המלאי היה נשאר כפי שהיה בנחיתה הראשונה.
 */
export const SNAPSHOT_KINDS: readonly FileKind[] = ["prt_itrot_store"];

/**
 * קובצי התעודות (כניסה, החזרה לספק, העברה). קומקס מוחק אותם מהשרת אחרי כמה ימים, ולכן
 * קובץ כזה שנחת ב-raw ולא פוענח (נחת לפני שהיה לו מפענח, או שהפענוח נכשל) נמשך שוב
 * בכל ריצה כל עוד הוא בשרת, גם כשהוא מחוץ לימים האחרונים.
 */
export const DOCUMENT_KINDS: readonly FileKind[] = [
  "daily_buy",
  "doc270_lines",
  "hechzer_spk_header",
  "hechzer_spk_lines",
  "doc470_header",
  "doc470_lines",
];

/**
 * סוגים שקובץ שלהם שנחת ולא פוענח נמשך שוב כל עוד הוא בשרת: קובצי התעודות, והמחירונים
 * (שנחתו ימים אחדים לפני שהיה להם מפענח, ובלעדיהם לימים האלה אין עלות).
 */
export const REPULL_UNPARSED_KINDS: readonly FileKind[] = [...DOCUMENT_KINDS, "price_lists_items"];

/** קובצי התנועות שבלעדיהם יום נחשב חסר. */
export const REQUIRED_DAILY_KINDS: readonly FileKind[] = ["daily_sales", "kupa_doc_header", "kupa_doc_lines"];

const BY_KIND = new Map(FILE_KINDS.map((d) => [d.kind, d]));

export function fileKindDef(kind: FileKind): FileKindDef {
  const found = BY_KIND.get(kind);
  if (!found) throw new Error(`סוג קובץ לא מוכר: ${kind}`);
  return found;
}

export type IdentifiedFile = { kind: FileKind; def: FileKindDef; date: string | null };

/**
 * מזהה קובץ לפי שמו, בלי הבדל בין אותיות גדולות לקטנות ובכל אחת מהתבניות של הסוג.
 * קובץ שאינו ברשימה מוחזר כ-null ולא נוגעים בו.
 */
export function identifyFile(name: string): IdentifiedFile | null {
  const lower = name.trim().toLowerCase();
  for (const d of FILE_KINDS) {
    for (const pattern of d.patterns) {
      if (d.cadence === "master") {
        if (lower === pattern.toLowerCase()) return { kind: d.kind, def: d, date: null };
        continue;
      }
      const [prefix = "", suffix = ""] = pattern.toLowerCase().split("{date}");
      if (!lower.startsWith(prefix) || !lower.endsWith(suffix)) continue;
      const date = fromComaxFileDate(lower.slice(prefix.length, lower.length - suffix.length));
      if (date) return { kind: d.kind, def: d, date };
    }
  }
  return null;
}
