import { formatDate, formatNumber, formatShekel } from "@/lib/format";
import { Badge, DataList, EmptyState, Section, Stat, StatGroup, type DataListColumn } from "@/ui";
import { CellcomIcon } from "@/ui/icons";
import type { StockModelRow, StockSummary } from "../domain/stock";
import type { Named } from "../types";
import { AliasAssign } from "./alias-assign";
import { StockUpload } from "./stock-upload";

type Props = {
  snapshot: { snapshot_date: string; source_file: string; ageDays: number } | null;
  summary: StockSummary | null;
  unmatched: Array<{ itemName: string; qty: number }>;
  modelLabels: Record<string, string>;
  /** הסניפים שמוצגים כעמודות. */
  branches: Named[];
  isOwner: boolean;
  salesTruncated: boolean;
  loadError: boolean;
};

/** מעל כמה ימים הצילום נחשב ישן. הדוח מועלה פעם בשבוע. */
const STALE_AFTER_DAYS = 7;

/** מלאי סלקום: הצילום האחרון פחות המכירות מאז, לפי דגם וסניף. */
export function StockScreen({ snapshot, summary, unmatched, modelLabels, branches, isOwner, salesTruncated, loadError }: Props) {
  if (loadError && !snapshot) {
    return (
      <EmptyState icon={<CellcomIcon />} title="המלאי לא נטען">
        <p>לא הצלחנו לקרוא את נתוני המלאי. כדאי לרענן את המסך.</p>
      </EmptyState>
    );
  }

  if (!snapshot || !summary) {
    return (
      <>
        <EmptyState icon={<CellcomIcon />} title="עוד לא הועלה קובץ מלאי">
          <p>מלאי סלקום לא מגיע אוטומטית. מעלים את דוח &quot;שווי מלאי&quot; של מחסני סלקום, כפי שהוא יורד מקומקס.</p>
          <p>אחרי ההעלאה המערכת מפחיתה מהמלאי כל מכירה שנרשמת, ומציגה כאן יתרה משוערת לפי דגם וסניף.</p>
          {isOwner ? null : <p>רק בעל המערכת מעלה את הקובץ.</p>}
        </EmptyState>
        {isOwner ? (
          <Section title="העלאת קובץ מלאי">
            <StockUpload />
          </Section>
        ) : null}
      </>
    );
  }

  const usedBranchIds = new Set(summary.rows.flatMap((row) => row.byStore.map((s) => s.storeId)));
  const branchColumns = branches.filter((b) => usedBranchIds.has(b.id));
  const knownIds = new Set(branchColumns.map((b) => b.id));
  const hasOther = [...usedBranchIds].some((id) => !knownIds.has(id));
  const stale = snapshot.ageDays > STALE_AFTER_DAYS;
  const branchName = (id: number) => branches.find((b) => b.id === id)?.name ?? "מחסן אחר";

  const estimatedCell = (value: number | undefined) =>
    value === undefined ? <span className="text-ink-faint">אין</span> : <bdi className={value < 0 ? "text-danger" : undefined}>{formatNumber(value)}</bdi>;

  const columns: Array<DataListColumn<StockModelRow>> = [
    {
      key: "model",
      header: "דגם",
      primary: true,
      cell: (row) => (
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="break-words">{(row.modelKey && modelLabels[row.modelKey]) || row.itemName}</span>
          {row.modelKey === null ? <Badge tone="warning">לא מזוהה</Badge> : null}
        </span>
      ),
    },
    ...branchColumns.map(
      (branch): DataListColumn<StockModelRow> => ({
        key: `b${branch.id}`,
        header: branch.name,
        numeric: true,
        cell: (row) => estimatedCell(row.byStore.find((s) => s.storeId === branch.id)?.estimated),
      }),
    ),
    ...(hasOther
      ? [
          {
            key: "other",
            header: "מחסן אחר",
            numeric: true,
            cell: (row: StockModelRow) => {
              const rest = row.byStore.filter((s) => !knownIds.has(s.storeId));
              return estimatedCell(rest.length ? rest.reduce((sum, s) => sum + s.estimated, 0) : undefined);
            },
          } satisfies DataListColumn<StockModelRow>,
        ]
      : []),
    {
      key: "total",
      header: "סה\"כ",
      numeric: true,
      cell: (row) => <bdi className={row.estimated < 0 ? "font-bold text-danger" : "font-bold"}>{formatNumber(row.estimated)}</bdi>,
    },
  ];

  return (
    <>
      <div className="flex flex-col gap-4">
        <StatGroup className="grid-cols-2 md:grid-cols-3">
          <Stat
            size="lead"
            className="col-span-2 md:col-span-1"
            label="מכשירים במלאי, לפי הערכה"
            value={formatNumber(summary.totalEstimated)}
            hint={
              <>
                לפי הדוח מ-<span className="num">{formatDate(snapshot.snapshot_date)}</span>, פחות מה שנמכר מאז
              </>
            }
          />
          <Stat label="שווי המלאי" value={formatShekel(summary.totalEstimatedValue)} hint="לפי מחיר היחידה בדוח" />
          <Stat
            label="נמכרו מאז הדוח"
            value={formatNumber(summary.totalSold)}
            hint={`מתוך ${formatNumber(summary.totalQty)} שהיו בדוח`}
          />
        </StatGroup>
        <ul className="flex flex-col gap-2 text-sm">
          {stale ? (
            <li className="rounded-md bg-warning-soft px-4 py-3 text-warning">
              הדוח בן <span className="num">{formatNumber(snapshot.ageDays)}</span> ימים. ככל שהוא ישן יותר, ההערכה פחות מדויקת.{" "}
              {isOwner ? "כדאי להעלות דוח חדש." : "כדאי לבקש מבעל המערכת להעלות דוח חדש."}
            </li>
          ) : null}
          {summary.hasNegative ? (
            <li className="rounded-md bg-danger-soft px-4 py-3 text-danger">
              יש דגמים שנמכרו מהם יותר ממה שהיה בדוח (מסומנים באדום). כנראה נכנסה סחורה אחרי הדוח, או שמכירה נרשמה על דגם לא נכון.
            </li>
          ) : null}
          {summary.salesWithoutModel + summary.salesNotInStock > 0 ? (
            <li className="text-ink-muted">
              <span className="num">{formatNumber(summary.salesWithoutModel + summary.salesNotInStock)}</span> מכירות מאז הדוח לא הופחתו
              מהמלאי: הדגם שלהן &quot;אחר&quot;, או שלא נמצא לו מלאי בסניף.
            </li>
          ) : null}
          {salesTruncated ? (
            <li className="text-ink-muted">נרשמו יותר מ-1,000 מכירות מאז הדוח, ולא כולן נספרו. צריך להעלות דוח חדש.</li>
          ) : null}
        </ul>
      </div>

      {isOwner && unmatched.length > 0 ? (
        <Section title="פריטים מהדוח שלא זוהו">
          <p className="max-w-prose text-sm text-ink-muted">
            השמות האלה בדוח לא תואמים לאף דגם ברשימה, ולכן מכירות לא מופחתות מהם. בוחרים פעם אחת לאיזה דגם כל שם שייך,
            והמערכת תזכור גם בדוחות הבאים.
          </p>
          {Object.keys(modelLabels).length === 0 ? (
            <p className="text-sm text-warning">עוד לא הוגדרו דגמים. מוסיפים אותם במסך &quot;דגמים ועמלה&quot;, ואז חוזרים לכאן.</p>
          ) : (
            <ul className="flex flex-col">
              {unmatched.map((item) => (
                <AliasAssign
                  key={item.itemName}
                  itemName={item.itemName}
                  qty={item.qty}
                  models={Object.entries(modelLabels).map(([key, label]) => ({ key, label }))}
                />
              ))}
            </ul>
          )}
        </Section>
      ) : null}

      <Section title="לפי דגם וסניף">
        {/* טלפון: שורה לדגם עם הסה"כ, ומתחתיה הסניפים שיש בהם מלאי */}
        <ul className="flex flex-col md:hidden" aria-label="מלאי סלקום לפי דגם וסניף">
          {summary.rows.map((row) => (
            <li key={row.id} className="flex flex-col gap-1 border-b border-line py-3 last:border-b-0">
              <div className="flex items-baseline justify-between gap-4">
                <span className="min-w-0 break-words font-medium text-ink">{(row.modelKey && modelLabels[row.modelKey]) || row.itemName}</span>
                <bdi className={row.estimated < 0 ? "num shrink-0 font-bold text-danger" : "num shrink-0 font-bold text-ink"}>
                  {formatNumber(row.estimated)}
                </bdi>
              </div>
              <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-muted">
                {row.byStore.map((cell) => (
                  <span key={cell.storeId}>
                    {branchName(cell.storeId)}{" "}
                    <bdi className={cell.estimated < 0 ? "num font-medium text-danger" : "num text-ink"}>{formatNumber(cell.estimated)}</bdi>
                  </span>
                ))}
                {row.modelKey === null ? <Badge tone="warning">לא מזוהה</Badge> : null}
              </p>
            </li>
          ))}
        </ul>
        <div className="hidden md:block">
          <DataList caption="מלאי סלקום לפי דגם וסניף" columns={columns} rows={summary.rows} rowKey={(row) => row.id} />
        </div>
      </Section>

      {isOwner ? (
        <Section title="העלאת דוח חדש">
          <p className="max-w-prose text-sm text-ink-muted">
            הדוח האחרון: <bdi>{snapshot.source_file}</bdi>. דוח חדש מחליף אותו כבסיס לחישוב; אותו קובץ לא נקלט פעמיים.
          </p>
          <StockUpload />
        </Section>
      ) : null}
    </>
  );
}
