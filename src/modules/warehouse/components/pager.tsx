import { formatNumber } from "@/lib/format";
import { ButtonLink } from "@/ui";

/** דפדוף פשוט: הקודם, איפה אנחנו, הבא. לא מוצג כשיש עמוד אחד. */
export function Pager({
  page,
  pageCount,
  hrefFor,
}: {
  page: number;
  pageCount: number;
  hrefFor: (page: number) => string;
}) {
  if (pageCount <= 1) return null;
  return (
    <nav aria-label="דפדוף" className="flex items-center justify-between gap-3 pt-2">
      {page > 1 ? (
        <ButtonLink href={hrefFor(page - 1)} size="sm">
          הקודם
        </ButtonLink>
      ) : (
        <span />
      )}
      <span className="text-sm text-ink-muted">
        עמוד <span className="num">{formatNumber(page)}</span> מתוך <span className="num">{formatNumber(pageCount)}</span>
      </span>
      {page < pageCount ? (
        <ButtonLink href={hrefFor(page + 1)} size="sm">
          הבא
        </ButtonLink>
      ) : (
        <span />
      )}
    </nav>
  );
}
