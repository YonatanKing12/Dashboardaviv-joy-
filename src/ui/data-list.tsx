import { isValidElement, type ReactNode } from "react";
import { cx } from "@/lib/cx";

export type DataListColumn<Row> = {
  key: string;
  header: string;
  cell: (row: Row) => ReactNode;
  /** העמודה שמזהה את השורה. בטלפון היא הופכת לכותרת הפריט. אחת בלבד. */
  primary?: boolean;
  /** מספר או סכום: גופן ברוחב קבוע, מיושר לסוף השורה. */
  numeric?: boolean;
  /** הערך הראשי של השורה (סכום, סך הכול). במצב קומפקטי הוא מוצג ליד הכותרת. אחת בלבד. */
  lead?: boolean;
  /** במצב קומפקטי: בלי התווית, בקצה שורת המשנה. לתג מצב או לכפתור פעולה. */
  noLabel?: boolean;
  /** במצב קומפקטי: התא לא מוצג בשורה הזאת, כשאין בו מה לומר (למשל סניף בלי מלאי). */
  skipWhen?: (row: Row) => boolean;
};

type DataListProps<Row> = {
  /** תיאור קצר של הרשימה לקורא מסך. */
  caption: string;
  columns: Array<DataListColumn<Row>>;
  rows: Row[];
  rowKey: (row: Row) => string;
  /** מה מוצג כשאין שורות. בדרך כלל EmptyState. */
  empty?: ReactNode;
  /**
   * בטלפון: שתי שורות לפריט במקום שורה לכל עמודה. הכותרת והערך הראשי (`lead`)
   * בשורה אחת, ושאר העמודות ברצף בשורת משנה. לרשימות של ארבע עמודות ומעלה.
   * במחשב אין הבדל: אותה טבלה.
   */
  compact?: boolean;
  className?: string;
};

/** הטקסט שבתוך תא, כשאפשר לקרוא אותו בלי להריץ רכיבים. null כשיש בפנים רכיב. */
function plainText(node: ReactNode): string | null {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number" || typeof node === "bigint") return String(node);
  if (Array.isArray(node)) {
    let text = "";
    for (const child of node) {
      const part = plainText(child);
      if (part === null) return null;
      text += part;
    }
    return text;
  }
  if (isValidElement<{ children?: ReactNode }>(node) && typeof node.type === "string") return plainText(node.props.children);
  return null;
}

/**
 * תא בעמודה מספרית שיש בו רק מילים ("אין נתון", "אין מחיר"): לא מקבל את גופן
 * המספרים, שהריווח הצפוף שלו בולע את הרווחים בין מילים בעברית.
 */
function isWords(content: ReactNode): boolean {
  const text = plainText(content);
  return text !== null && /\p{L}/u.test(text) && !/\d/.test(text);
}

/**
 * אותם נתונים, שתי תצוגות: טבלה במחשב, רשימה בטלפון. בלי גלילה אופקית.
 * ה-HTML הוא טבלה אחת; בטלפון ה-CSS (globals.css, ‎.ui-datalist) מציג כל שורה
 * כפריט: העמודה הראשית ככותרת, והשאר כזוגות של תווית וערך, או במצב קומפקטי
 * כשורת משנה אחת.
 * רשימה ארוכה מדופדפת במסד (ARCHITECTURE סעיף 10); הרכיב מציג את מה שקיבל.
 */
export function DataList<Row>({ caption, columns, rows, rowKey, empty, compact = false, className }: DataListProps<Row>) {
  if (rows.length === 0 && empty) return <>{empty}</>;

  return (
    <table role="table" data-compact={compact ? "" : undefined} className={cx("ui-datalist", className)}>
      <caption className="sr-only">{caption}</caption>
      <thead role="rowgroup">
        <tr role="row">
          {columns.map((column) => (
            <th key={column.key} role="columnheader" scope="col" data-align={column.numeric ? "end" : undefined}>
              {column.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map((row) => (
          <tr key={rowKey(row)} role="row">
            {columns.map((column) => {
              const content = column.cell(row);
              return (
                <td
                  key={column.key}
                  role="cell"
                  data-label={column.header}
                  data-primary={column.primary ? "" : undefined}
                  data-lead={column.lead ? "" : undefined}
                  data-nolabel={column.noLabel ? "" : undefined}
                  data-skip={column.skipWhen?.(row) ? "" : undefined}
                  data-align={column.numeric ? "end" : undefined}
                >
                  <span className={cx(column.numeric && !isWords(content) && "num")}>{content}</span>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
