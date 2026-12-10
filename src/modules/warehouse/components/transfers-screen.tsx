import Link from "next/link";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { CLASSIFY_STORES_HREF, unclassifiedStoresTitle } from "@/lib/data-gaps";
import { ButtonLink, DownloadLink, EmptyState, Pager, Stat, StatGroup, UnclassifiedStoresNotice } from "@/ui";
import { WarehouseIcon } from "@/ui/icons";
import type { TransferView } from "../domain/view";
import type {
  DeleteReportAction,
  Option,
  ReportSummary,
  SaveReportAction,
  SetLineDoneAction,
  StoreInfo,
} from "../types";
import { DeleteReportButton } from "./delete-report-button";
import { transfersEmptyReason } from "./empty-reason";
import { FilterBar } from "./filter-bar";
import { hrefWith } from "./href";
import { SaveReportButton } from "./save-report-button";
import { TransferList } from "./transfer-list";

export type TransfersScreenProps = {
  /** שורש המודול: "/warehouse", או נתיב התצוגה המקדימה. */
  basePath: string;
  /** הכתובת של המסך הזה, לקישורי הסינון והדפדוף. */
  path: string;
  /** live: חישוב עכשיו, עוד לא נשמר. saved: דוח שמור, עם סימוני ביצוע. */
  mode: "live" | "saved";
  /** המסך הראשי (ולא עמוד של דוח מההיסטוריה). */
  isToday: boolean;
  canEdit: boolean;
  stockDate: string | null;
  report: ReportSummary | null;
  view: TransferView;
  /** כמה שורות יש לפני הסינון, כדי להבחין בין "אין כלום" ל"אין בסינון הזה". */
  totalBeforeFilter: number;
  stores: StoreInfo[];
  departments: Option[];
  storeId: number | null;
  departmentId: number | null;
  /** חישוב מחדש שהתבקש במפורש, למרות שיש דוח שמור על אותו מלאי. */
  fresh?: boolean;
  /** מנהל סניף: הסניף קבוע, ואין בורר. */
  lockedStore: boolean;
  /** פריטים שחסרים ואין מאיפה להשלים. רק בחישוב חי. */
  shortageCount: number | null;
  /** האם הוגדרו מינימום ומקסימום למחסן כלשהו, והאם סווג מחסן מרכזי. */
  hasDefaults: boolean;
  hasCentral: boolean;
  /** כמה מחסנים עוד לא סווגו (mart.data_status), כשידוע. המלאי שלהם לא נספר ולא משתתף. */
  unclassifiedStores?: number | null;
  /** הבעלים מסווג מחסנים בעצמו ומקבל קישור למסך; לשאר נאמר מי עושה את זה. */
  canClassify?: boolean;
  actions: { save: SaveReportAction; setDone: SetLineDoneAction; remove: DeleteReportAction };
};

function StockDateNote({ stockDate, report }: { stockDate: string | null; report: ReportSummary | null }) {
  if (report) {
    return (
      <p className="text-sm text-ink-muted">
        לפי המלאי של {formatDate(report.stockDate)}. נשמר ב-{formatDateTime(report.createdAt)}
        {report.createdByName ? `, על ידי ${report.createdByName}` : ""}.
      </p>
    );
  }
  return <p className="text-sm text-ink-muted">לפי המלאי של {formatDate(stockDate)}.</p>;
}

export function TransfersScreen(props: TransfersScreenProps) {
  const { view, mode, report, canEdit, basePath, path, storeId, departmentId } = props;
  const fresh = props.fresh ? 1 : null;
  const filtered = storeId !== null || departmentId !== null;
  const remaining = view.lineCount - view.doneCount;
  const hrefFor = (page: number) =>
    hrefWith(path, { store: props.lockedStore ? null : storeId, dept: departmentId, page: page > 1 ? page : null, fresh });

  const emptyReason =
    mode === "live" && (props.totalBeforeFilter === 0 || !props.stockDate)
      ? transfersEmptyReason({
          stockDate: props.stockDate,
          hasParticipating: props.stores.some((s) => s.role !== "excluded"),
          hasDefaults: props.hasDefaults,
          hasCentral: props.hasCentral,
        })
      : null;

  // ── אין מלאי בכלל ──
  if (emptyReason === "no-stock") {
    return (
      <EmptyState icon={<WarehouseIcon />} title="עוד לא נטען מלאי">
        <p>ההמלצות מחושבות מהמלאי שמגיע מקומקס בכל לילה. עד שהמלאי ייטען בפעם הראשונה אין ממה לחשב.</p>
        <p>אין צורך להעלות קובץ. אם זה נמשך יותר מיום, כדאי לבדוק עם מי שאחראי על טעינת הנתונים.</p>
      </EmptyState>
    );
  }

  // ── אף מחסן לא מסווג כסניף או כמחסן מרכזי ──
  if (emptyReason === "no-stores") {
    const waiting = unclassifiedStoresTitle(props.unclassifiedStores);
    return (
      <EmptyState
        icon={<WarehouseIcon />}
        title="עוד לא סווגו סניפים ומחסנים"
        action={
          props.canClassify ? (
            <ButtonLink href={CLASSIFY_STORES_HREF} variant="primary">
              סיווג המחסנים
            </ButtonLink>
          ) : null
        }
      >
        <p>
          העברות מחושבות רק בין מחסנים שסווגו כסניף, כמחסן של סניף או כמחסן מרכזי. כרגע אף מחסן לא מסווג כך
          {waiting ? `: ${waiting}` : ""}, ולכן אין המלצות. זה לא אומר שאין מה להעביר.
        </p>
        {props.canClassify ? null : <p>את הסיווג עושה בעל המערכת, במסך ההגדרות.</p>}
      </EmptyState>
    );
  }

  // ── אין הגדרות ──
  if (emptyReason === "no-defaults" || emptyReason === "no-central") {
    return (
      <EmptyState
        icon={<WarehouseIcon />}
        title={emptyReason === "no-central" ? "לא סומן מחסן מרכזי" : "עוד לא הוגדרו מינימום ומקסימום"}
        action={
          emptyReason === "no-central" ? null : (
            <ButtonLink href={`${basePath}/minmax`} variant="primary">
              הגדרת מינימום ומקסימום
            </ButtonLink>
          )
        }
      >
        {emptyReason === "no-central" ? (
          <p>
            ההשלמות יוצאות קודם מהמחסן המרכזי, ואף מחסן לא מסומן כזה. הבעלים מסמן אותו במסך ההגדרות, תחת מחסנים.
          </p>
        ) : (
          <p>כדי לדעת מה להעביר צריך לקבוע לכל סניף כמה יחידות לפחות וכמה לכל היותר. סניף בלי הגדרה לא מקבל המלצות.</p>
        )}
      </EmptyState>
    );
  }

  const storeOptions = props.lockedStore
    ? []
    : props.stores.filter((s) => s.role !== "excluded").map((s) => ({ id: s.id, name: s.name }));

  return (
    <>
      {mode === "live" ? (
        <UnclassifiedStoresNotice
          count={props.unclassifiedStores}
          canClassify={props.canClassify ?? false}
          effect="והם לא מקבלים המלצות העברה. הרשימה כאן מתייחסת רק למחסנים שכבר סווגו."
        />
      ) : null}
      <div className="flex flex-col gap-4">
        {report && !props.isToday ? <p className="text-lg font-bold text-ink">{report.title ?? "דוח העברות"}</p> : null}

        {mode === "live" && view.lineCount === 0 && !filtered ? null : (
        <StatGroup>
          {mode === "saved" ? (
            <Stat
              size="lead"
              label={remaining === 0 && view.lineCount > 0 ? "כל ההעברות בוצעו" : "העברות שנשארו לבצע"}
              value={formatNumber(remaining)}
              tone={remaining === 0 && view.lineCount > 0 ? "positive" : "default"}
              hint={
                <>
                  בוצעו <span className="num">{formatNumber(view.doneCount)}</span> מתוך{" "}
                  <span className="num">{formatNumber(view.lineCount)}</span>
                </>
              }
            />
          ) : (
            <Stat
              size="lead"
              label={filtered ? "העברות מומלצות, בסינון הזה" : "העברות מומלצות להיום"}
              value={formatNumber(view.lineCount)}
            />
          )}
        </StatGroup>
        )}

        {mode === "saved" && view.lineCount > 0 ? (
          <div
            role="progressbar"
            aria-label="כמה מההעברות בוצעו"
            aria-valuemin={0}
            aria-valuemax={view.lineCount}
            aria-valuenow={view.doneCount}
            className="h-1.5 max-w-prose overflow-hidden rounded-full bg-sunken"
          >
            <div className="h-full rounded-full bg-accent" style={{ width: `${(view.doneCount / view.lineCount) * 100}%` }} />
          </div>
        ) : null}

        {view.lineCount > 0 ? (
          <p className="max-w-prose text-ink-muted">
            <span className="num">{formatNumber(view.units)}</span> יחידות, אל{" "}
            <span className="num">{formatNumber(view.destinationCount)}</span>{" "}
            {view.destinationCount === 1 ? "יעד" : "יעדים"}.
            {view.urgentCount !== null && view.urgentCount > 0 ? (
              <>
                {" "}
                <span className="num">{formatNumber(view.urgentCount)}</span> מהן משלימות סניף שירד מתחת למינימום.
              </>
            ) : null}
          </p>
        ) : null}

        <StockDateNote stockDate={props.stockDate} report={report} />

        {mode === "live" && canEdit && props.totalBeforeFilter > 0 ? (
          <div className="flex flex-col gap-2 pt-1">
            <div>
              <SaveReportButton basePath={basePath} departmentId={departmentId} action={props.actions.save} />
            </div>
            <p className="max-w-prose text-xs text-ink-muted">
              השמירה מצלמת את הרשימה כפי שהיא עכשיו{storeId !== null ? ", לכל הסניפים" : ""}. בדוח השמור מסמנים כל העברה
              שבוצעה, והסימון נשמר.
            </p>
          </div>
        ) : null}

        {view.lineCount > 0 ? (
          <div>
            <DownloadLink
              size="sm"
              href={hrefWith(`${path}/export`, { store: props.lockedStore ? null : storeId, dept: departmentId, fresh })}
            >
              ייצוא לאקסל
            </DownloadLink>
          </div>
        ) : null}

        {mode === "saved" && !canEdit && view.lineCount > 0 ? (
          <p className="max-w-prose rounded-md bg-sunken px-3.5 py-2.5 text-sm text-ink-muted">
            הרשימה כאן לקריאה בלבד. מי שמסמן מה בוצע הם הבעלים והרכש, והסימון מופיע אצלך ברגע שסימנו.
          </p>
        ) : null}

        {mode === "saved" && props.isToday && canEdit ? (
          <p className="text-sm text-ink-muted">
            זו הרשימה שנשמרה על המלאי הזה.{" "}
            <Link href={hrefWith(path, { dept: departmentId, fresh: 1 })} className="font-medium text-ink underline underline-offset-4">
              חישוב מחדש מהמלאי
            </Link>
          </p>
        ) : null}
      </div>

      {props.totalBeforeFilter > 0 ? (
        <FilterBar
          path={path}
          stores={storeOptions}
          departments={props.departments}
          storeId={storeId}
          departmentId={departmentId}
          keep={{ fresh }}
        />
      ) : null}

      {view.lineCount === 0 ? (
        props.totalBeforeFilter > 0 ? (
          <EmptyState
            title="אין העברות בסינון הזה"
            action={<ButtonLink href={path}>הצגת כל ההעברות</ButtonLink>}
          >
            <p>לסניף או למחלקה שנבחרו אין העברות ברשימה.</p>
          </EmptyState>
        ) : (
          <EmptyState icon={<WarehouseIcon />} title="אין מה להעביר היום">
            <p>לפי המלאי העדכני, אף סניף לא ירד מתחת למינימום שלו, ואין במחסן המרכזי מלאי פנוי לחלוקה.</p>
            <p>
              אם זה לא נראה נכון, כדאי לבדוק את{" "}
              <Link href={`${basePath}/minmax`} className="font-medium text-ink underline underline-offset-4">
                המינימום והמקסימום
              </Link>
              .
            </p>
          </EmptyState>
        )
      ) : (
        <>
          <TransferList
            groups={view.groups}
            stores={props.stores}
            setDone={mode === "saved" && canEdit ? props.actions.setDone : undefined}
          />
          <Pager page={view.page} pageCount={view.pageCount} hrefFor={hrefFor} />
        </>
      )}

      {mode === "live" && props.shortageCount !== null && props.shortageCount > 0 && !filtered ? (
        <p className="max-w-prose border-t border-line pt-4 text-sm text-ink-muted">
          <span className="num font-medium text-ink">{formatNumber(props.shortageCount)}</span> פריטים חסרים בסניף כלשהו
          ואין מאיפה להשלים אותם, לא במחסן המרכזי ולא בסניף עם עודף. אלה מועמדים להזמנה מהספק.
        </p>
      ) : null}

      {mode === "saved" && report && canEdit && !props.isToday ? (
        <div className="border-t border-line pt-4">
          <DeleteReportButton reportId={report.id} basePath={basePath} action={props.actions.remove} />
        </div>
      ) : null}
    </>
  );
}
