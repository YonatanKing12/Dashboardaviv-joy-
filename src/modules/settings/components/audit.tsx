import Link from "next/link";
import { formatDateTime, formatNumber } from "@/lib/format";
import { BackLink, Button, ButtonLink, DataList, EmptyState, Page, Pager, Section, Select, type DataListColumn } from "@/ui";
import { InfoIcon } from "@/ui/icons";
import {
  ACTION_FILTERS,
  auditHref,
  auditWhat,
  auditWho,
  hideEchoRows,
  hidesEchoes,
  SYSTEM_ACTOR,
  type AuditFilters,
} from "../domain/audit";
import type { AuditRow, DirectoryRow, Paged } from "../types";

type AuditScreenProps = {
  basePath: string;
  result: Paged<AuditRow>;
  directory: DirectoryRow[];
  filters: AuditFilters;
};

export function AuditScreen({ basePath, result, directory, filters }: AuditScreenProps) {
  const listHref = `${basePath}/audit`;
  const names = new Map(directory.map((d) => [d.user_id, d.display_name]));
  const filtered = filters.actor !== null || filters.action !== "all";
  // כל שינוי נרשם פעמיים: כפעולה עם משפט, וכ"שינוי של רשומה" מהטריגר. מציגים את הראשונה.
  const shown = hidesEchoes(filters) ? hideEchoRows(result.rows) : { rows: result.rows, hidden: 0 };
  const linkClass = "font-medium text-ink underline underline-offset-4";

  const columns: Array<DataListColumn<AuditRow>> = [
    { key: "what", header: "מה נעשה", primary: true, cell: (row) => auditWhat(row) },
    { key: "who", header: "מי", cell: (row) => auditWho(row, names) },
    { key: "when", header: "מתי", cell: (row) => <span className="num whitespace-nowrap">{formatDateTime(row.occurred_at)}</span> },
  ];

  return (
    <Page>
      <BackLink href={basePath}>הגדרות</BackLink>

      <Section title="יומן פעולות">
        <p className="max-w-prose text-ink-muted">
          מי עשה מה ומתי, בכל מה שנוגע לכסף, שכר והרשאות. היומן לקריאה בלבד: אי אפשר לשנות או למחוק ממנו.
        </p>

        <form action={listHref} method="get" className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="sm:w-56">
            <Select name="who" defaultValue={filters.actor ?? ""} aria-label="סינון לפי אדם">
              <option value="">כל האנשים</option>
              {directory.map((d) => (
                <option key={d.user_id} value={d.user_id}>
                  {d.display_name}
                </option>
              ))}
              <option value={SYSTEM_ACTOR}>המערכת, אוטומטית</option>
            </Select>
          </div>
          <div className="sm:w-48">
            <Select name="kind" defaultValue={filters.action} aria-label="סינון לפי סוג פעולה">
              {ACTION_FILTERS.map((f) => (
                <option key={f.value} value={f.value}>
                  {f.label}
                </option>
              ))}
            </Select>
          </div>
          {filters.showAll ? <input type="hidden" name="all" value="1" /> : null}
          <Button type="submit" size="sm">
            סינון
          </Button>
        </form>
        {shown.hidden > 0 ? (
          <p className="max-w-prose text-sm text-ink-muted">
            {shown.hidden === 1 ? "שורה אחת מוסתרת" : <><span className="num">{formatNumber(shown.hidden)}</span> שורות מוסתרות</>} בעמוד הזה: רישום אוטומטי של אותם שינויים שכבר מופיעים כאן במשפט.{" "}
            <Link href={auditHref(listHref, { ...filters, showAll: true }, filters.page)} className={linkClass}>
              הצגת הכול
            </Link>
          </p>
        ) : null}
        {filters.showAll ? (
          <p className="max-w-prose text-sm text-ink-muted">
            מוצגות כל השורות, כולל הרישום האוטומטי של כל שינוי, ולכן חלק מהשינויים מופיעים פעמיים.{" "}
            <Link href={auditHref(listHref, { ...filters, showAll: false }, filters.page)} className={linkClass}>
              הסתרת הכפילויות
            </Link>
          </p>
        ) : null}

        <DataList
          caption="יומן פעולות"
          columns={columns}
          rows={shown.rows}
          rowKey={(row) => String(row.id)}
          empty={
            <EmptyState
              icon={<InfoIcon />}
              title={filtered ? "אין פעולות שמתאימות לסינון" : "היומן ריק"}
              action={filtered ? <ButtonLink href={listHref}>ניקוי הסינון</ButtonLink> : undefined}
            >
              {filtered ? (
                <p>נסה אדם אחר או סוג פעולה אחר.</p>
              ) : (
                <p>עוד לא נרשמה אף פעולה. כל שינוי בכסף, בשכר או בהרשאות יופיע כאן מעצמו.</p>
              )}
            </EmptyState>
          }
        />

        <Pager page={result.page} hasNext={result.hasNext} hrefFor={(page) => auditHref(listHref, filters, page)} />
      </Section>
    </Page>
  );
}
