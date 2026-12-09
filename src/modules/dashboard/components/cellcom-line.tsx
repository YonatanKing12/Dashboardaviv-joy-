import { formatNumber, formatShekel } from "@/lib/format";
import type { CellcomSummary } from "../domain/compass";
import { Num } from "./num";

/**
 * מכירות סלקום. הן לא עוברות בקופה ולכן לא נמצאות במספר הראשי ולא בצפי;
 * מוצגות כאן בנפרד, עם אמירה מפורשת שהן לא כלולות.
 */
export function CellcomLine({ cellcom }: { cellcom: CellcomSummary }) {
  return (
    <section aria-label="מכירות סלקום" className="flex flex-col gap-1 border-t border-line pt-5">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="font-medium text-ink">סלקום החודש</h2>
        <p className="text-ink">
          <Num className="font-medium">{formatShekel(cellcom.amount)}</Num>
          <span className="text-sm text-ink-muted">
            {" "}
            ב-<Num>{formatNumber(cellcom.units)}</Num> מכירות
          </span>
        </p>
      </div>
      <p className="text-xs text-ink-muted">נרשמות בטופס ולא בקופה, ולכן לא כלולות במכירות ובצפי שלמעלה.</p>
    </section>
  );
}
