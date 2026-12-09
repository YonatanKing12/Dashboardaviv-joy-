import { formatNumber } from "@/lib/format";
import { ButtonLink } from "@/ui";

type Props = {
  page: number;
  pageCount: number;
  total: number;
  /** בונה כתובת לעמוד נתון, עם הסינון הנוכחי. */
  hrefFor: (page: number) => string;
};

export function Pager({ page, pageCount, total, hrefFor }: Props) {
  if (pageCount <= 1) {
    return total > 0 ? (
      <p className="text-sm text-ink-muted">
        <span className="num">{formatNumber(total)}</span> {total === 1 ? "עסקה" : "עסקאות"}
      </p>
    ) : null;
  }
  return (
    <nav aria-label="דפדוף" className="flex items-center justify-between gap-3">
      {page > 1 ? (
        <ButtonLink size="sm" href={hrefFor(page - 1)} scroll={false}>
          הקודם
        </ButtonLink>
      ) : (
        <span />
      )}
      <p className="text-sm text-ink-muted">
        עמוד <span className="num">{formatNumber(page)}</span> מתוך <span className="num">{formatNumber(pageCount)}</span>,{" "}
        <span className="num">{formatNumber(total)}</span> עסקאות
      </p>
      {page < pageCount ? (
        <ButtonLink size="sm" href={hrefFor(page + 1)} scroll={false}>
          הבא
        </ButtonLink>
      ) : (
        <span />
      )}
    </nav>
  );
}
