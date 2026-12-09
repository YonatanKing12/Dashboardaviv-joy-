import type { ReactNode } from "react";
import { cx } from "@/lib/cx";

export type DataListColumn<Row> = {
  key: string;
  header: string;
  cell: (row: Row) => ReactNode;
  /** העמודה שמזהה את השורה. בטלפון היא הופכת לכותרת הפריט. אחת בלבד. */
  primary?: boolean;
  /** מספר או סכום: גופן ברוחב קבוע, מיושר לסוף השורה. */
  numeric?: boolean;
};

type DataListProps<Row> = {
  /** תיאור קצר של הרשימה לקורא מסך. */
  caption: string;
  columns: Array<DataListColumn<Row>>;
  rows: Row[];
  rowKey: (row: Row) => string;
  /** מה מוצג כשאין שורות. בדרך כלל EmptyState. */
  empty?: ReactNode;
  className?: string;
};

/**
 * אותם נתונים, שתי תצוגות: טבלה במחשב, רשימה בטלפון. בלי גלילה אופקית.
 * ה-HTML הוא טבלה אחת; בטלפון ה-CSS (globals.css, ‎.ui-datalist) מציג כל שורה
 * כפריט: העמודה הראשית ככותרת, והשאר כזוגות של תווית וערך.
 * רשימה ארוכה מדופדפת במסד (ARCHITECTURE סעיף 10); הרכיב מציג את מה שקיבל.
 */
export function DataList<Row>({ caption, columns, rows, rowKey, empty, className }: DataListProps<Row>) {
  if (rows.length === 0 && empty) return <>{empty}</>;

  return (
    <table role="table" className={cx("ui-datalist", className)}>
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
            {columns.map((column) => (
              <td
                key={column.key}
                role="cell"
                data-label={column.header}
                data-primary={column.primary ? "" : undefined}
                data-align={column.numeric ? "end" : undefined}
              >
                <span className={cx(column.numeric && "num")}>{column.cell(row)}</span>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
