/**
 * מפענח המחירונים: PriceListsItems_{date}.txt.
 *
 * המבנה נקבע מול הקבצים האמיתיים שנחתו ב-raw (4 עד 9/12/2026; כ-54,000 שורות ביום):
 *
 *   8 עמודות, שורה לכל פריט בכל מחירון. כמאה מחירונים בקובץ, מזוהים במספר בלבד:
 *   אין בקבצים שם למחירון.
 *     1  מספר המחירון.
 *     2  מזהה פנימי של הפריט (כמו עמודה 1 ב-Prt.txt). פריט מופיע פעם אחת בכל מחירון.
 *     3  תאריך, YYYY-MM-DD. בכל השורות הוא תאריך הקובץ.
 *     4  המחיר.
 *     5  אותו מחיר שוב (שונה מעמודה 4 בשורה אחת מתוך 54,000, ובמחירון אחר). לא ידוע
 *        מה ההבדל; שורה במחירון העלות ששתי העמודות בה שונות נדחית.
 *     6, 7  ריק או אפס. 8 קבוע. לא נקראות.
 *
 *   מחירון 5 הוא "קנייה אחרונה": העלות נטו (בלי מע"מ) בתעודת הכניסה האחרונה של הפריט.
 *   כך אומת:
 *     - המחיר שווה בדיוק לעלות היחידה בתעודת הכניסה (סכום השורה נטו חלקי הכמות) בכל
 *       67 הצירופים של פריט שנכנס והמחירון של היום שאחרי, וב-20 מתוך 20 כשהפריט
 *       נמצא במחירון של יום הכניסה עצמו.
 *     - מיום ליום המחיר של פריט שנשאר במחירון לא השתנה אף פעם (0 מתוך כ-9,050 בכל
 *       אחד מחמישה מעברים). פריט משתנה רק כך: ביום שנכנסת לו תעודה הוא חסר במחירון
 *       (64 מתוך 68 שנעלמו נכנסו באותו יום), ולמחרת הוא חוזר עם המחיר החדש.
 *     - מול המכר: עלות לכ-99% מהמחזור היומי, רווח גולמי משוקלל 12% עד 15%, ועלות
 *       גבוהה מהמכירה ב-2 עד 10 פריטים ביום מתוך כ-200.
 *   כ-9,070 פריטים מתוך כ-11,400. מחיר אפס (24 שורות) פירושו שאין מחיר, לא שהפריט חינם.
 *
 *   שאר המחירונים אינם נקראים. מחירון 4 כולל את כל הפריטים, והמכירה בפועל נמוכה ממנו
 *   ברוב הפריטים (חציון 0.8): נראה כמחירון המכירה, ולא אומת. מחירון 91 (כ-3,600
 *   פריטים) שווה למחירון 5 בכ-60% מהפריטים המשותפים ונמוך ממנו בכ-30%: ייתכן שהוא
 *   "ממוצע נע", ואין מול מה לאמת זאת, ולכן אינו מקור עלות.
 */
import { parseComaxDate, parseDecimal, parseId } from "../text";
import type { ParseResult, PriceListItemRow } from "../types";
import { rejectDuplicates, scanLines } from "./scan";

export const PRICE_LIST_COLUMNS = 8;

/** מספר המחירון "קנייה אחרונה". אין בקבצים שם למחירון; המספר אומת מול תעודות הכניסה. */
export const LAST_PURCHASE_LIST_ID = 5;

export type PriceListParse = ParseResult<PriceListItemRow> & {
  /** כמה מחירונים שונים היו בקובץ, וכמה שורות תקינות בסך הכול (בכל המחירונים). */
  lists: number;
  allRows: number;
};

/**
 * מחזיר רק את שורות המחירון המבוקש. שורות של מחירונים אחרים נספרות ואינן נבדקות מעבר
 * למספר המחירון: המשמעות שלהן לא ידועה, ובעיה בהן אינה מעכבת את העלות.
 */
export function parsePriceListItems(text: string, listId: number = LAST_PURCHASE_LIST_ID): PriceListParse {
  let widthChecked = false;
  const lists = new Set<number>();
  let allRows = 0;
  const result = scanLines<PriceListItemRow>(text, { minFields: 5 }, (line, reject, warn) => {
    const f = (i: number) => line.fields[i] ?? "";
    if (!widthChecked) {
      widthChecked = true;
      if (line.fields.length !== PRICE_LIST_COLUMNS) {
        warn(`בקובץ ${line.fields.length} עמודות והמבנה המתועד הוא ${PRICE_LIST_COLUMNS}. כדאי לבדוק שהעמודות לא זזו`);
      }
    }
    const list = parseId(f(0));
    if (list === null) return reject("מספר מחירון חסר");
    lists.add(list);
    allRows += 1;
    if (list !== listId) return null;

    const comaxItemId = parseId(f(1));
    if (comaxItemId === null || comaxItemId <= 0) return reject("מזהה פריט חסר או אפס");
    const priceDate = parseComaxDate(f(2));
    if (priceDate === null) return reject(`תאריך לא תקין: "${f(2).trim().slice(0, 30)}"`);
    const price = parseDecimal(f(3));
    if (price === null || price < 0) return reject(`מחיר אינו מספר חיובי: "${f(3).trim().slice(0, 30)}"`);
    const second = parseDecimal(f(4));
    if (second === null || second !== price) {
      return reject(`שתי עמודות המחיר שונות ("${f(3).trim().slice(0, 20)}" מול "${f(4).trim().slice(0, 20)}"), ולא ידוע איזו מהן העלות`);
    }
    return { lineNo: line.lineNo, listId: list, comaxItemId, priceDate, price };
  });
  const unique = rejectDuplicates(result, (row) => row.comaxItemId, `במחירון ${listId}, פריט`);
  return { ...unique, lists: lists.size, allRows };
}
