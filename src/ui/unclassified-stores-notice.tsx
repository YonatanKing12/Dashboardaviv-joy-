import { cx } from "@/lib/cx";
import { CLASSIFY_STORES_HREF, unclassifiedStoresTitle } from "@/lib/data-gaps";
import { Notice } from "./notice";

type Props = {
  /** מספר המחסנים שעוד לא סווגו (mart.data_status). null או 0: לא מוצג כלום. */
  count: number | null | undefined;
  /** מה זה אומר במסך הזה, במשפט אחד: "ולכן ההמלצות כאן חלקיות." */
  effect: string;
  /** הבעלים מסווג בעצמו ומקבל קישור. לשאר נאמר מי עושה את זה. */
  canClassify: boolean;
  className?: string;
};

/**
 * "המספרים כאן חלקיים, כי מחסנים עוד לא סווגו": אותה הודעה בכל מסך שנשען על מלאי.
 * מחסן שהגיע מקומקס ועוד לא קיבל סוג לא נספר במלאי, ולכן בלי ההודעה המסך נראה ריק או
 * מציג אפסים בלי הסבר.
 */
export function UnclassifiedStoresNotice({ count, effect, canClassify, className }: Props) {
  const title = unclassifiedStoresTitle(count);
  if (!title) return null;
  return (
    <Notice
      title={title}
      action={canClassify ? { href: CLASSIFY_STORES_HREF, label: "לסיווג" } : undefined}
      className={cx("print:hidden", className)}
    >
      <p>
        עד שמסווגים אותם המלאי שלהם לא נספר, {effect}
        {canClassify ? "" : " את הסיווג עושה בעל המערכת, במסך ההגדרות."}
      </p>
    </Notice>
  );
}
