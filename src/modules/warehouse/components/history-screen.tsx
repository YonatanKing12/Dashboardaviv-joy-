import Link from "next/link";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { Badge, ButtonLink, DataList, EmptyState, Pager, type DataListColumn } from "@/ui";
import type { ReportSummary } from "../types";
import { hrefWith } from "./href";

export function HistoryScreen({
  basePath,
  reports,
  page,
  pageCount,
  canEdit,
}: {
  basePath: string;
  reports: ReportSummary[];
  page: number;
  pageCount: number;
  canEdit: boolean;
}) {
  const columns: Array<DataListColumn<ReportSummary>> = [
    {
      key: "title",
      header: "דוח",
      primary: true,
      cell: (r) => (
        <Link href={`${basePath}/reports/${r.id}`} className="inline-flex min-h-touch items-center underline decoration-line-strong underline-offset-4">
          {r.title ?? "דוח העברות"}
        </Link>
      ),
    },
    {
      key: "created",
      header: "נשמר",
      cell: (r) => (
        <>
          {formatDateTime(r.createdAt)}
          {r.createdByName ? `, ${r.createdByName}` : ""}
        </>
      ),
    },
    { key: "stock", header: "מלאי מיום", cell: (r) => formatDate(r.stockDate) },
    { key: "lines", header: "העברות", numeric: true, cell: (r) => formatNumber(r.lineCount) },
    {
      key: "done",
      header: "בוצעו",
      cell: (r) =>
        r.lineCount > 0 && r.doneCount >= r.lineCount ? (
          <Badge tone="positive">הכול בוצע</Badge>
        ) : (
          <span className="num">
            {formatNumber(r.doneCount)} מתוך {formatNumber(r.lineCount)}
          </span>
        ),
    },
  ];

  return (
    <>
      <DataList
        caption="דוחות העברה שנשמרו"
        columns={columns}
        rows={reports}
        rowKey={(r) => String(r.id)}
        empty={
          <EmptyState
            title="עוד לא נשמר דוח"
            action={
              canEdit ? (
                <ButtonLink href={basePath} variant="primary">
                  לרשימת ההעברות של היום
                </ButtonLink>
              ) : null
            }
          >
            <p>
              דוח הוא צילום של רשימת ההעברות ביום מסוים, עם סימון של מה שבוצע.{" "}
              {canEdit
                ? "שומרים אותו מהמסך של ההעברות להיום."
                : "הדוחות נשמרים על ידי הרכש, ויופיעו כאן כשיש בהם העברות לסניף שלך."}
            </p>
          </EmptyState>
        }
      />
      <Pager page={page} pageCount={pageCount} hrefFor={(p) => hrefWith(`${basePath}/reports`, { page: p > 1 ? p : null })} />
    </>
  );
}
