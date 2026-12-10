import { cx } from "@/lib/cx";
import { formatShekel } from "@/lib/format";
import { isSoldReliable, soldBasisNote, type ReceiptLine } from "../domain/receipt-status";
import { formatQty } from "./qty";

type Props = {
  line: Pick<ReceiptLine, "qtyReceived" | "qtySold" | "qtyRemaining" | "openingStockBasis"> & Partial<Pick<ReceiptLine, "unitCost">>;
  /** strong: המספרים בצבע הטקסט הראשי והיתרה מודגשת (לוח ההחלטות). */
  emphasis?: "strong" | "plain";
};

/**
 * "נכנסו, נמכרו, נשארו" של שורת קליטה, עם הערה קטנה על מה המספר נשען.
 * כשאין בסיס למלאי הפתיחה לא מוצגים "נמכרו" ו"נשארו": המספרים שבמסד (0 והכמות כולה)
 * אינם מדידה, ובמקומם כתוב שאחוז המכירה אינו אמין.
 * עלות היחידה (מחיר הקנייה בתעודה, נטו) מוצגת בשורה משלה כשהיא ידועה.
 */
export function Quantities({ line, emphasis = "plain" }: Props) {
  const strong = emphasis === "strong";
  const num = cx("num", strong && "text-ink");
  const note = soldBasisNote(line.openingStockBasis);
  return (
    <span className="flex flex-col text-sm text-ink-muted">
      {isSoldReliable(line) ? (
        <span>
          נכנסו <span className={num}>{formatQty(line.qtyReceived)}</span>, נמכרו <span className={num}>{formatQty(line.qtySold)}</span>, נשארו{" "}
          <span className={cx(num, strong && "font-medium")}>{formatQty(line.qtyRemaining)}</span>
        </span>
      ) : (
        <span>
          נכנסו <span className={num}>{formatQty(line.qtyReceived)}</span>. כמה נמכרו: לא ידוע
        </span>
      )}
      {line.unitCost != null && line.unitCost > 0 ? (
        <span>
          עלות ליחידה <span className={num}>{formatShekel(line.unitCost)}</span>
        </span>
      ) : null}
      {note ? <span className="text-xs">{note}</span> : null}
    </span>
  );
}
